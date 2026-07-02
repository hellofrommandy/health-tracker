/* My Tracker — personal food/macro tracker
   Data sources: USDA FoodData Central (free API), Open Food Facts (free, no key).
   All personal data stored locally in this browser only (localStorage). */

(function () {
  "use strict";

  /* ---------- storage keys ---------- */
  const K = { settings: "mt_settings", myFoods: "mt_myfoods", log: "mt_log", activity: "mt_activity" };

  const DEFAULT_SETTINGS = {
    weightVal: null,
    weightUnit: "lb",
    calTarget: 2000,
    proteinTarget: 100,
    carbTarget: 0,
    fatTarget: 0,
    apiKey: "DEMO_KEY",
  };

  /* ---------- tiny utils ---------- */
  const qs = (s, el) => (el || document).querySelector(s);
  const qsa = (s, el) => Array.from((el || document).querySelectorAll(s));
  const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
  const round = (n) => Math.round((n || 0) * 10) / 10;

  function todayISO() {
    const d = new Date();
    return isoOf(d);
  }
  function isoOf(d) {
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }
  function shiftISO(iso, days) {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    dt.setDate(dt.getDate() + days);
    return isoOf(dt);
  }
  function labelForDate(iso) {
    const t = todayISO();
    if (iso === t) return "Today";
    if (iso === shiftISO(t, -1)) return "Yesterday";
    if (iso === shiftISO(t, 1)) return "Tomorrow";
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  function guessMeal() {
    const h = new Date().getHours();
    if (h < 11) return "breakfast";
    if (h < 15) return "lunch";
    if (h < 21) return "dinner";
    return "snack";
  }
  function toast(msg, ms) {
    const el = qs("#toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), ms || 1800);
  }

  /* ---------- persistence ---------- */
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function saveJSON(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  let settings = Object.assign({}, DEFAULT_SETTINGS, loadJSON(K.settings, {}));
  let myFoods = loadJSON(K.myFoods, []);
  let log = loadJSON(K.log, {}); // { "YYYY-MM-DD": [entry,...] }
  let activityLog = loadJSON(K.activity, {}); // { "YYYY-MM-DD": [entry,...] }

  function saveSettings() { saveJSON(K.settings, settings); }
  function saveMyFoods() { saveJSON(K.myFoods, myFoods); }
  function saveLog() { saveJSON(K.log, log); }
  function saveActivityLog() { saveJSON(K.activity, activityLog); }

  function dayEntries(iso) { return log[iso] || []; }
  function addEntryToLog(iso, entry) {
    if (!log[iso]) log[iso] = [];
    log[iso].push(entry);
    saveLog();
  }
  function removeEntryFromLog(iso, id) {
    if (!log[iso]) return;
    log[iso] = log[iso].filter((e) => e.id !== id);
    saveLog();
  }

  function dayActivities(iso) { return activityLog[iso] || []; }
  function addActivityEntry(iso, entry) {
    if (!activityLog[iso]) activityLog[iso] = [];
    activityLog[iso].push(entry);
    saveActivityLog();
  }
  function removeActivityEntry(iso, id) {
    if (!activityLog[iso]) return;
    activityLog[iso] = activityLog[iso].filter((e) => e.id !== id);
    saveActivityLog();
  }
  function activityCaloriesFor(iso) {
    return dayActivities(iso).reduce((s, e) => s + (e.cal || 0), 0);
  }

  /* ---------- nutrition targets ---------- */
  function computeSuggested(weightVal, unit) {
    if (!weightVal || weightVal <= 0) return null;
    const lb = unit === "kg" ? weightVal * 2.20462 : weightVal;
    return { cal: Math.round(lb * 17.5), protein: Math.round(lb * 1) };
  }
  function weightInKg() {
    if (!settings.weightVal) return 70; // ~154lb fallback so estimates still work pre-setup
    return settings.weightUnit === "kg" ? settings.weightVal : settings.weightVal * 0.453592;
  }

  /* =========================================================
     ACTIVITY / CALORIE-BURN LIBRARY
     MET values sourced from the 2024 Adult Compendium of Physical
     Activities (pacompendium.com) and ACSM reference tables. A few
     items without a direct compendium entry (marked "approx") are
     reasonable estimates from comparable activities.
     Formula (ACSM): kcal = MET x 3.5 x bodyKg x minutes / 200
     ========================================================= */
  const EFFORT_MULT_GENERIC = { light: 3.0, moderate: 5.0, vigorous: 8.0 };

  const ACTIVITY_LIBRARY = [
    { id: "running", name: "Running", kind: "pace" },
    { id: "walking", name: "Walking", kind: "effort", met: { light: 2.5, moderate: 3.8, vigorous: 5.0 } },
    { id: "hiking", name: "Hiking", kind: "effort", met: { light: 4.5, moderate: 6.0, vigorous: 7.5 } },
    { id: "cycling_outdoor", name: "Cycling (outdoor)", kind: "effort", met: { light: 4.0, moderate: 8.0, vigorous: 12.0 } },
    { id: "cycling_stationary", name: "Cycling (stationary bike)", kind: "effort", met: { light: 3.0, moderate: 5.5, vigorous: 8.5 } },
    { id: "swimming", name: "Swimming", kind: "effort", met: { light: 4.5, moderate: 7.0, vigorous: 10.0 } },
    { id: "basketball", name: "Basketball", kind: "effort", met: { light: 4.5, moderate: 6.0, vigorous: 8.0 } },
    { id: "soccer", name: "Soccer", kind: "effort", met: { light: 5.0, moderate: 7.0, vigorous: 9.5 } },
    { id: "tennis", name: "Tennis", kind: "effort", met: { light: 4.5, moderate: 6.8, vigorous: 8.0 } },
    { id: "pickleball", name: "Pickleball (approx.)", kind: "effort", met: { light: 4.0, moderate: 6.0, vigorous: 7.5 } },
    { id: "volleyball", name: "Volleyball", kind: "effort", met: { light: 3.0, moderate: 4.0, vigorous: 8.0 } },
    { id: "yoga", name: "Yoga / stretching", kind: "fixed", met: 2.5 },
    { id: "pilates", name: "Pilates (approx.)", kind: "fixed", met: 3.5 },
    { id: "strength", name: "Weight / strength training", kind: "effort", met: { light: 3.5, moderate: 5.0, vigorous: 6.0 } },
    { id: "elliptical", name: "Elliptical (approx.)", kind: "effort", met: { light: 4.5, moderate: 5.5, vigorous: 7.0 } },
    { id: "rowing", name: "Rowing machine (approx.)", kind: "effort", met: { light: 4.5, moderate: 7.0, vigorous: 8.5 } },
    { id: "stairs", name: "Stair climbing", kind: "fixed", met: 8.0 },
    { id: "jump_rope", name: "Jump rope", kind: "effort", met: { light: 8.0, moderate: 10.0, vigorous: 12.3 } },
    { id: "dancing", name: "Dancing", kind: "effort", met: { light: 3.0, moderate: 4.8, vigorous: 6.5 } },
    { id: "golf", name: "Golf (walking, carrying clubs)", kind: "fixed", met: 4.3 },
    { id: "rock_climbing", name: "Rock climbing", kind: "effort", met: { light: 3.0, moderate: 5.8, vigorous: 8.8 } },
    { id: "skiing_downhill", name: "Downhill skiing / snowboarding", kind: "effort", met: { light: 3.0, moderate: 6.0, vigorous: 8.0 } },
    { id: "skiing_xc", name: "Cross-country skiing", kind: "effort", met: { light: 7.0, moderate: 8.0, vigorous: 9.0 } },
    { id: "kayaking", name: "Kayaking / paddleboarding", kind: "fixed", met: 5.0 },
    { id: "martial_arts", name: "Martial arts", kind: "effort", met: { light: 5.3, moderate: 10.3, vigorous: 12.0 } },
    { id: "other", name: "Other activity…", kind: "custom" },
  ];

  // Running pace (mph) -> MET, from the 2024 Compendium running table.
  const RUN_PACE_TABLE = [
    [0, 5.0], [4.0, 6.5], [4.3, 7.8], [4.9, 8.5], [5.3, 9.0], [5.9, 9.3],
    [6.4, 10.5], [6.8, 11.0], [7.1, 11.8], [7.6, 12.0], [8.1, 12.5], [8.7, 13.0],
    [9.1, 14.8], [10.1, 16.8], [11.1, 18.5], [12.1, 19.8], [13.1, 23.0],
  ];
  function metForPace(mph) {
    let met = RUN_PACE_TABLE[0][1];
    for (const [minMph, m] of RUN_PACE_TABLE) {
      if (mph >= minMph) met = m; else break;
    }
    return met;
  }
  function caloriesFromMET(met, minutes) {
    return (met * 3.5 * weightInKg() * minutes) / 200;
  }

  /* ---------- state ---------- */
  let state = {
    currentDate: todayISO(),
    activeView: "today",
    pendingAdd: null, // {foodBase, meal}
    scanner: null,
  };

  /* =========================================================
     RENDER: TODAY
     ========================================================= */
  function totalsFor(iso) {
    const entries = dayEntries(iso);
    return entries.reduce(
      (t, e) => {
        t.cal += e.cal || 0; t.protein += e.protein || 0;
        t.carbs += e.carbs || 0; t.fat += e.fat || 0;
        return t;
      },
      { cal: 0, protein: 0, carbs: 0, fat: 0 }
    );
  }

  function renderRing(totals, burned) {
    const base = settings.calTarget || 0;
    const target = base + (burned || 0);
    const pct = target > 0 ? Math.min(100, (totals.cal / target) * 100) : 0;
    const r = 62, c = 2 * Math.PI * r;
    const offset = c * (1 - pct / 100);
    const remaining = target > 0 ? Math.max(0, target - totals.cal) : null;
    qs("#ringRow").innerHTML = `
      <div class="cal-ring-wrap">
        <svg width="150" height="150" viewBox="0 0 150 150">
          <circle cx="75" cy="75" r="${r}" fill="none" stroke="#eef0ec" stroke-width="12"/>
          <circle cx="75" cy="75" r="${r}" fill="none" stroke="var(--cal)" stroke-width="12"
            stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${offset}"/>
        </svg>
        <div class="cal-ring-text">
          <span class="big">${Math.round(totals.cal)}</span>
          <span class="small">${target > 0 ? `of ${Math.round(target)} kcal` : "kcal logged"}</span>
          ${remaining !== null ? `<span class="small">${Math.round(remaining)} left</span>` : ""}
        </div>
      </div>
      ${burned > 0 ? `<div class="target-breakdown">Base target ${base} + ${Math.round(burned)} from activity = <b>${Math.round(target)} kcal</b></div>` : ""}`;
  }

  function renderActivitySummaryCard(iso) {
    const items = dayActivities(iso);
    const total = activityCaloriesFor(iso);
    const el = qs("#activitySummaryCard");
    if (!items.length) {
      el.innerHTML = `<div class="activity-summary-row">
        <div><div class="activity-summary-title">🏃 No activity logged today</div>
        <div class="muted small-note">Log a run or workout to see your calorie target adjust for it.</div></div>
        <button class="btn secondary small" id="goLogActivity">Log activity</button>
      </div>`;
    } else {
      el.innerHTML = `<div class="activity-summary-row">
        <div><div class="activity-summary-title">🏃 ${Math.round(total)} kcal burned</div>
        <div class="muted small-note">${items.length} ${items.length === 1 ? "activity" : "activities"} today</div></div>
        <button class="btn secondary small" id="goLogActivity">+ Add</button>
      </div>`;
    }
    qs("#goLogActivity").addEventListener("click", () => { setActiveTab("activity"); switchView("activity"); });
  }

  function macroBarRow(label, val, target, color) {
    const pct = target > 0 ? Math.min(100, (val / target) * 100) : 0;
    return `<div class="macro-bar-row">
      <div class="macro-bar-label"><span>${label}</span><span>${round(val)}g${target > 0 ? ` / ${target}g` : ""}</span></div>
      <div class="macro-bar-track"><div class="macro-bar-fill" style="width:${pct}%;background:${color}"></div></div>
    </div>`;
  }

  function renderMacroBars(totals) {
    qs("#macroBars").innerHTML =
      macroBarRow("Protein", totals.protein, settings.proteinTarget, "var(--protein)") +
      macroBarRow("Carbs", totals.carbs, settings.carbTarget, "var(--carb)") +
      macroBarRow("Fat", totals.fat, settings.fatTarget, "var(--fat)");
  }

  const MEALS = [
    { key: "breakfast", label: "Breakfast" },
    { key: "lunch", label: "Lunch" },
    { key: "dinner", label: "Dinner" },
    { key: "snack", label: "Snack" },
  ];

  function renderMealSections() {
    const entries = dayEntries(state.currentDate);
    let html = "";
    MEALS.forEach((m) => {
      const items = entries.filter((e) => e.meal === m.key);
      const kcal = items.reduce((s, e) => s + (e.cal || 0), 0);
      html += `<div class="meal-block">
        <h3>${m.label} ${items.length ? `<span class="meal-kcal">${Math.round(kcal)} kcal</span>` : ""}</h3>
        ${items.length ? items.map((e) => entryRowHTML(e)).join("") : `<div class="empty-note">Nothing logged yet</div>`}
      </div>`;
    });
    qs("#mealSections").innerHTML = html;
    qsa(".del-btn", qs("#mealSections")).forEach((btn) => {
      btn.addEventListener("click", () => {
        removeEntryFromLog(state.currentDate, btn.dataset.id);
        renderToday();
      });
    });
  }

  function entryRowHTML(e) {
    return `<div class="entry-row">
      <div class="entry-info">
        <div class="entry-name">${escapeHTML(e.name)}</div>
        <div class="entry-sub">${escapeHTML(e.servingLabel || "")}${e.qty ? ` × ${e.qty}` : ""}</div>
      </div>
      <div class="entry-actions">
        <span class="entry-kcal">${Math.round(e.cal)} kcal</span>
        <button class="del-btn" data-id="${e.id}" aria-label="Delete">✕</button>
      </div>
    </div>`;
  }

  function escapeHTML(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function renderToday() {
    qs("#dateLabel").textContent = labelForDate(state.currentDate);
    const totals = totalsFor(state.currentDate);
    const burned = activityCaloriesFor(state.currentDate);
    renderRing(totals, burned);
    renderMacroBars(totals);
    renderActivitySummaryCard(state.currentDate);
    renderMealSections();
  }

  /* =========================================================
     FOOD SOURCES: USDA FDC + Open Food Facts + My Foods
     ========================================================= */

  // Normalize any source into { name, source, units:[{label,cal,protein,carbs,fat,defaultQty}] }
  function fdcToFoodBase(food) {
    const get = (names) => {
      const hit = (food.foodNutrients || []).find((n) => names.includes(n.nutrientName));
      return hit ? hit.value : 0;
    };
    const cal100 = get(["Energy"]);
    const protein100 = get(["Protein"]);
    const carbs100 = get(["Carbohydrate, by difference"]);
    const fat100 = get(["Total lipid (fat)"]);
    const units = [{
      label: "g", defaultQty: 100,
      cal: cal100 / 100, protein: protein100 / 100, carbs: carbs100 / 100, fat: fat100 / 100,
    }];
    if (food.servingSize && food.servingSizeUnit && /g|ml/i.test(food.servingSizeUnit)) {
      const grams = food.servingSize;
      units.push({
        label: `serving (${grams}${food.servingSizeUnit})`, defaultQty: 1,
        cal: (cal100 / 100) * grams, protein: (protein100 / 100) * grams,
        carbs: (carbs100 / 100) * grams, fat: (fat100 / 100) * grams,
      });
    }
    return { name: food.description, source: "usda", units };
  }

  function offToFoodBase(p) {
    const n = p.nutriments || {};
    const cal100 = n["energy-kcal_100g"] || 0;
    const protein100 = n["proteins_100g"] || 0;
    const carbs100 = n["carbohydrates_100g"] || 0;
    const fat100 = n["fat_100g"] || 0;
    const units = [{
      label: "100 g", defaultQty: 100,
      cal: cal100 / 100, protein: protein100 / 100, carbs: carbs100 / 100, fat: fat100 / 100,
    }];
    if (n["energy-kcal_serving"] != null) {
      units.push({
        label: p.serving_size ? `serving (${p.serving_size})` : "1 serving", defaultQty: 1,
        cal: n["energy-kcal_serving"] || 0, protein: n["proteins_serving"] || 0,
        carbs: n["carbohydrates_serving"] || 0, fat: n["fat_serving"] || 0,
      });
    }
    const name = p.product_name || p.generic_name || "Unnamed product";
    const brand = p.brands ? ` (${p.brands})` : "";
    return { name: name + brand, source: "off", units };
  }

  function myFoodToFoodBase(f) {
    return {
      name: f.name, source: "my", myFoodId: f.id,
      units: [{ label: f.servingLabel || "serving", defaultQty: 1, cal: f.cal, protein: f.protein, carbs: f.carbs, fat: f.fat }],
    };
  }

  async function searchUSDA(query) {
    const key = settings.apiKey || "DEMO_KEY";
    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?query=${encodeURIComponent(query)}&pageSize=12&api_key=${encodeURIComponent(key)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("USDA error " + res.status);
    const data = await res.json();
    return (data.foods || []).map(fdcToFoodBase);
  }

  async function searchOFF(query) {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&json=1&page_size=12`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("OFF error " + res.status);
    const data = await res.json();
    return (data.products || []).filter((p) => p.product_name).map(offToFoodBase);
  }

  function searchMyFoods(query) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return myFoods.filter((f) => f.name.toLowerCase().includes(q)).map(myFoodToFoodBase);
  }

  /* ---------- search view wiring ---------- */
  let searchDebounce = null;

  function renderSearchResults(items, statusText) {
    qs("#searchStatus").textContent = statusText || "";
    qs("#searchResults").innerHTML = items.map((f, i) => {
      const u = f.units[0];
      const src = f.source === "usda" ? "USDA" : f.source === "off" ? "Open Food Facts" : "My Foods";
      return `<div class="result-row" data-idx="${i}">
        <div>
          <div class="result-name">${escapeHTML(f.name)} <span class="source-tag">${src}</span></div>
          <div class="result-sub">${Math.round(u.cal)} kcal / ${u.label}</div>
        </div>
      </div>`;
    }).join("") || (statusText ? "" : `<div class="empty-note">No results. Try a simpler term, or save it in My Foods.</div>`);
    qsa(".result-row", qs("#searchResults")).forEach((row) => {
      row.addEventListener("click", () => {
        const f = items[Number(row.dataset.idx)];
        openServingModal(f, qs("#mealTargetSelect").value);
      });
    });
    renderSearchResults._current = items;
  }

  async function runSearch(query) {
    if (!query || query.trim().length < 2) {
      renderSearchResults([], "");
      return;
    }
    const mine = searchMyFoods(query);
    renderSearchResults(mine, "Searching…");
    const results = mine.slice();
    const [usdaR, offR] = await Promise.allSettled([searchUSDA(query), searchOFF(query)]);
    if (usdaR.status === "fulfilled") results.push(...usdaR.value);
    if (offR.status === "fulfilled") results.push(...offR.value);
    let status = "";
    if (usdaR.status === "rejected" && offR.status === "rejected") {
      status = "Couldn't reach food databases right now — check your connection, or use My Foods.";
    } else if (usdaR.status === "rejected" || offR.status === "rejected") {
      status = "One food database is unavailable right now — showing partial results.";
    }
    renderSearchResults(results, status);
  }

  function openSearchView() {
    qs("#mealTargetSelect").value = guessMeal();
    qs("#searchInput").value = "";
    renderSearchResults([], "");
    switchView("search");
    setTimeout(() => qs("#searchInput").focus(), 50);
  }

  /* =========================================================
     SERVING MODAL
     ========================================================= */
  function openServingModal(foodBase, meal) {
    state.pendingAdd = { foodBase, meal };
    qs("#servingFoodName").textContent = foodBase.name;
    const src = foodBase.source === "usda" ? "USDA FoodData Central" : foodBase.source === "off" ? "Open Food Facts" : "My Foods";
    qs("#servingFoodBase").textContent = src;
    const unitSel = qs("#servingUnit");
    unitSel.innerHTML = foodBase.units.map((u, i) => `<option value="${i}">${escapeHTML(u.label)}</option>`).join("");
    qs("#servingQty").value = foodBase.units[0].defaultQty;
    updateServingPreview();
    qs("#servingModal").classList.remove("hidden");
  }
  function currentServingUnit() {
    const foodBase = state.pendingAdd.foodBase;
    return foodBase.units[Number(qs("#servingUnit").value) || 0];
  }
  function updateServingPreview() {
    const u = currentServingUnit();
    const qty = Number(qs("#servingQty").value) || 0;
    const cal = u.cal * qty, protein = u.protein * qty, carbs = u.carbs * qty, fat = u.fat * qty;
    qs("#servingPreview").innerHTML =
      `<span><b>${Math.round(cal)}</b> kcal</span><span><b>${round(protein)}g</b> protein</span>` +
      `<span><b>${round(carbs)}g</b> carbs</span><span><b>${round(fat)}g</b> fat</span>`;
  }
  function confirmServing() {
    const { foodBase, meal } = state.pendingAdd;
    const u = currentServingUnit();
    const qty = Number(qs("#servingQty").value) || 0;
    const entry = {
      id: uid(), meal, name: foodBase.name, servingLabel: u.label, qty,
      cal: round(u.cal * qty), protein: round(u.protein * qty), carbs: round(u.carbs * qty), fat: round(u.fat * qty),
      source: foodBase.source,
    };
    addEntryToLog(state.currentDate, entry);
    qs("#servingModal").classList.add("hidden");
    switchView("today");
    renderToday();
    toast("Added to " + meal);
  }

  /* =========================================================
     ACTIVITY LOG (search/pick, log, view)
     ========================================================= */
  let activityPicker = { filtered: ACTIVITY_LIBRARY.slice(), pending: null };

  function renderActivityPicker(query) {
    const q = (query || "").trim().toLowerCase();
    const items = q ? ACTIVITY_LIBRARY.filter((a) => a.name.toLowerCase().includes(q)) : ACTIVITY_LIBRARY;
    activityPicker.filtered = items;
    qs("#activityPickerResults").innerHTML = items.map((a, i) => `
      <div class="result-row" data-idx="${i}">
        <div><div class="result-name">${escapeHTML(a.name)}</div></div>
      </div>`).join("") || `<div class="empty-note">No matches.</div>`;
    qsa(".result-row", qs("#activityPickerResults")).forEach((row) => {
      row.addEventListener("click", () => openActivityModal(activityPicker.filtered[Number(row.dataset.idx)]));
    });
  }

  function renderActivityLoggedList() {
    const items = dayActivities(state.currentDate);
    qs("#activityLoggedList").innerHTML = items.map((e) => `
      <div class="entry-row">
        <div class="entry-info">
          <div class="entry-name">${escapeHTML(e.name)}</div>
          <div class="entry-sub">${escapeHTML(e.detail || "")}</div>
        </div>
        <div class="entry-actions">
          <span class="entry-kcal">${Math.round(e.cal)} kcal</span>
          <button class="del-btn" data-id="${e.id}" aria-label="Delete">✕</button>
        </div>
      </div>`).join("") || `<div class="empty-note">Nothing logged yet today.</div>`;
    qsa(".del-btn", qs("#activityLoggedList")).forEach((btn) => {
      btn.addEventListener("click", () => {
        removeActivityEntry(state.currentDate, btn.dataset.id);
        renderActivityLoggedList();
      });
    });
  }

  function renderActivityView() {
    qs("#activitySearchInput").value = "";
    renderActivityPicker("");
    renderActivityLoggedList();
  }

  function openActivityModal(activity) {
    activityPicker.pending = activity;
    qs("#actModalName").textContent = activity.name;
    qs("#actCustomNameLabel").style.display = activity.kind === "custom" ? "block" : "none";
    qs("#actCustomName").value = "";
    qs("#actDistanceLabel").style.display = activity.kind === "pace" ? "block" : "none";
    qs("#actDistance").value = "";
    qs("#actEffortLabel").style.display = (activity.kind === "effort" || activity.kind === "custom") ? "block" : "none";
    qs("#actEffort").value = "moderate";
    qs("#actDuration").value = "";
    qs("#actOverrideCal").value = "";
    updateActivityPreview();
    qs("#activityDetailModal").classList.remove("hidden");
    setTimeout(() => qs("#actDuration").focus(), 50);
  }

  function computeActivityCalories() {
    const a = activityPicker.pending;
    const minutes = Number(qs("#actDuration").value) || 0;
    const override = qs("#actOverrideCal").value;
    if (override !== "" && Number(override) >= 0) {
      return { cal: Number(override), met: null, detail: `${minutes || "?"} min (calories entered manually)` };
    }
    if (a.kind === "pace") {
      const dist = Number(qs("#actDistance").value) || 0;
      const unit = qs("#actDistanceUnit").value;
      const distMiles = unit === "km" ? dist * 0.621371 : dist;
      const mph = minutes > 0 ? distMiles / (minutes / 60) : 0;
      const met = distMiles > 0 && minutes > 0 ? metForPace(mph) : 0;
      const cal = caloriesFromMET(met, minutes);
      const detail = dist > 0 ? `${dist} ${unit} in ${minutes} min (${mph.toFixed(1)} mph)` : `${minutes} min`;
      return { cal, met, detail };
    }
    if (a.kind === "fixed") {
      const cal = caloriesFromMET(a.met, minutes);
      return { cal, met: a.met, detail: `${minutes} min` };
    }
    // effort or custom
    const effort = qs("#actEffort").value;
    const met = a.kind === "custom" ? EFFORT_MULT_GENERIC[effort] : a.met[effort];
    const cal = caloriesFromMET(met, minutes);
    return { cal, met, detail: `${minutes} min · ${effort} effort` };
  }

  function updateActivityPreview() {
    const { cal } = computeActivityCalories();
    qs("#actPreview").innerHTML = `<span><b>${Math.round(cal)}</b> kcal estimated</span>`;
  }

  function confirmActivity() {
    const a = activityPicker.pending;
    const minutes = Number(qs("#actDuration").value) || 0;
    if (minutes <= 0 && qs("#actOverrideCal").value === "") { toast("Enter a duration"); return; }
    const { cal, detail } = computeActivityCalories();
    const name = a.kind === "custom" ? (qs("#actCustomName").value.trim() || "Activity") : a.name;
    const entry = { id: uid(), name, detail, cal: round(cal) };
    addActivityEntry(state.currentDate, entry);
    qs("#activityDetailModal").classList.add("hidden");
    renderActivityLoggedList();
    if (state.activeView === "today") renderToday();
    toast("Activity logged");
  }

  /* =========================================================
     BARCODE SCANNER
     ========================================================= */
  function openScannerView() {
    switchView("scanner");
    qs("#scannerStatus").textContent = "Point your camera at a barcode…";
    if (typeof Html5Qrcode === "undefined") {
      qs("#scannerStatus").textContent = "Scanner failed to load. Check your internet connection.";
      return;
    }
    const formats = window.Html5QrcodeSupportedFormats ? [
      Html5QrcodeSupportedFormats.EAN_13, Html5QrcodeSupportedFormats.EAN_8,
      Html5QrcodeSupportedFormats.UPC_A, Html5QrcodeSupportedFormats.UPC_E,
      Html5QrcodeSupportedFormats.CODE_128, Html5QrcodeSupportedFormats.QR_CODE,
    ] : undefined;
    const scanner = new Html5Qrcode("scannerContainer", formats ? { formatsToSupport: formats } : undefined);
    state.scanner = scanner;
    scanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 150 } },
      onBarcodeScanned,
      () => {}
    ).catch((err) => {
      qs("#scannerStatus").textContent = "Couldn't access camera (permission denied or unavailable).";
    });
  }
  function stopScanner() {
    if (state.scanner) {
      state.scanner.stop().then(() => state.scanner.clear()).catch(() => {});
      state.scanner = null;
    }
  }
  async function onBarcodeScanned(code) {
    if (onBarcodeScanned._busy) return;
    onBarcodeScanned._busy = true;
    qs("#scannerStatus").textContent = "Found code " + code + " — looking it up…";
    try {
      const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`);
      const data = await res.json();
      stopScanner();
      if (data.status === 1 && data.product) {
        const fb = offToFoodBase(data.product);
        switchView("search");
        openServingModal(fb, qs("#mealTargetSelect").value || guessMeal());
      } else {
        toast("Not found in Open Food Facts. Try search, or save it in My Foods.");
        switchView("search");
      }
    } catch (e) {
      toast("Lookup failed — check your connection.");
    } finally {
      onBarcodeScanned._busy = false;
    }
  }

  /* =========================================================
     MY FOODS
     ========================================================= */
  function renderMyFoods() {
    qs("#myFoodsList").innerHTML = myFoods.map((f) => `
      <div class="result-row" data-id="${f.id}">
        <div>
          <div class="result-name">${escapeHTML(f.name)} ${f.tag ? `<span class="source-tag">${f.tag}</span>` : ""}</div>
          <div class="result-sub">${Math.round(f.cal)} kcal · ${f.protein}p / ${f.carbs}c / ${f.fat}f — per ${escapeHTML(f.servingLabel || "serving")}</div>
        </div>
      </div>`).join("") || `<div class="empty-note">No saved foods yet. Save your go-to proteins, carbs, and sauces here so mix-and-match meals are one tap.</div>`;
    qsa(".result-row", qs("#myFoodsList")).forEach((row) => {
      row.addEventListener("click", () => openMyFoodEditor(row.dataset.id));
    });
  }
  function openMyFoodEditor(id) {
    const f = id ? myFoods.find((x) => x.id === id) : null;
    qs("#myFoodModalTitle").textContent = f ? "Edit food" : "New food";
    qs("#mfName").value = f ? f.name : "";
    qs("#mfServingLabel").value = f ? f.servingLabel : "";
    qs("#mfCal").value = f ? f.cal : "";
    qs("#mfProtein").value = f ? f.protein : "";
    qs("#mfCarbs").value = f ? f.carbs : "";
    qs("#mfFat").value = f ? f.fat : "";
    qs("#mfTag").value = f ? f.tag || "" : "";
    qs("#myFoodModal").dataset.editId = f ? f.id : "";
    qs("#mfDelete").style.display = f ? "block" : "none";
    qs("#myFoodModal").classList.remove("hidden");
  }
  function saveMyFoodFromModal() {
    const id = qs("#myFoodModal").dataset.editId;
    const name = qs("#mfName").value.trim();
    if (!name) { toast("Give it a name"); return; }
    const rec = {
      id: id || uid(),
      name,
      servingLabel: qs("#mfServingLabel").value.trim() || "serving",
      cal: Number(qs("#mfCal").value) || 0,
      protein: Number(qs("#mfProtein").value) || 0,
      carbs: Number(qs("#mfCarbs").value) || 0,
      fat: Number(qs("#mfFat").value) || 0,
      tag: qs("#mfTag").value || "",
    };
    if (id) {
      myFoods = myFoods.map((f) => (f.id === id ? rec : f));
    } else {
      myFoods.push(rec);
    }
    saveMyFoods();
    qs("#myFoodModal").classList.add("hidden");
    renderMyFoods();
    toast("Saved");
  }
  function deleteMyFoodFromModal() {
    const id = qs("#myFoodModal").dataset.editId;
    if (!id) return;
    myFoods = myFoods.filter((f) => f.id !== id);
    saveMyFoods();
    qs("#myFoodModal").classList.add("hidden");
    renderMyFoods();
    toast("Deleted");
  }

  /* =========================================================
     HISTORY
     ========================================================= */
  function renderHistory() {
    const dates = Array.from(new Set([...Object.keys(log), ...Object.keys(activityLog)])).sort().reverse();
    qs("#historyList").innerHTML = dates.map((iso) => {
      const t = totalsFor(iso);
      const burned = activityCaloriesFor(iso);
      return `<div class="history-day" data-date="${iso}">
        <div>
          <div class="hd-date">${labelForDate(iso)} <span class="muted" style="font-weight:400">(${iso})</span></div>
          <div class="hd-macros">${Math.round(t.cal)} kcal in${burned > 0 ? ` · ${Math.round(burned)} kcal burned` : ""} · ${round(t.protein)}g protein · ${round(t.carbs)}g carbs · ${round(t.fat)}g fat</div>
        </div>
      </div>`;
    }).join("") || `<div class="empty-note">No history yet.</div>`;
    qsa(".history-day", qs("#historyList")).forEach((row) => {
      row.addEventListener("click", () => {
        state.currentDate = row.dataset.date;
        setActiveTab("today");
        switchView("today");
        renderToday();
      });
    });
  }

  /* =========================================================
     SETTINGS
     ========================================================= */
  function renderSettings() {
    qs("#setWeight").value = settings.weightVal || "";
    qs("#setWeightUnit").value = settings.weightUnit || "lb";
    qs("#setCalTarget").value = settings.calTarget || "";
    qs("#setProteinTarget").value = settings.proteinTarget || "";
    qs("#setCarbTarget").value = settings.carbTarget || "";
    qs("#setFatTarget").value = settings.fatTarget || "";
    qs("#setApiKey").value = settings.apiKey === "DEMO_KEY" ? "" : settings.apiKey;
  }
  function applySuggestedTargets() {
    const w = Number(qs("#setWeight").value);
    const unit = qs("#setWeightUnit").value;
    const sug = computeSuggested(w, unit);
    if (!sug) { toast("Enter your weight first"); return; }
    qs("#setCalTarget").value = sug.cal;
    qs("#setProteinTarget").value = sug.protein;
    toast("Suggested targets filled in — review, then Save");
  }
  function saveSettingsFromForm() {
    settings.weightVal = Number(qs("#setWeight").value) || null;
    settings.weightUnit = qs("#setWeightUnit").value;
    settings.calTarget = Number(qs("#setCalTarget").value) || 0;
    settings.proteinTarget = Number(qs("#setProteinTarget").value) || 0;
    settings.carbTarget = Number(qs("#setCarbTarget").value) || 0;
    settings.fatTarget = Number(qs("#setFatTarget").value) || 0;
    saveSettings();
    renderToday();
    toast("Settings saved");
  }
  function saveApiKeyFromForm() {
    const v = qs("#setApiKey").value.trim();
    settings.apiKey = v || "DEMO_KEY";
    saveSettings();
    toast("API key saved");
  }
  function exportData() {
    const blob = new Blob([JSON.stringify({ settings, myFoods, log, activityLog }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `my-tracker-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function importData(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data.settings) { settings = Object.assign({}, DEFAULT_SETTINGS, data.settings); saveSettings(); }
        if (data.myFoods) { myFoods = data.myFoods; saveMyFoods(); }
        if (data.log) { log = data.log; saveLog(); }
        if (data.activityLog) { activityLog = data.activityLog; saveActivityLog(); }
        renderSettings(); renderToday(); renderMyFoods(); renderHistory();
        toast("Backup imported");
      } catch (e) {
        toast("That file couldn't be read");
      }
    };
    reader.readAsText(file);
  }
  function wipeAllData() {
    if (!confirm("Erase all tracked data on this device? This can't be undone (export a backup first if unsure).")) return;
    localStorage.removeItem(K.settings);
    localStorage.removeItem(K.myFoods);
    localStorage.removeItem(K.log);
    localStorage.removeItem(K.activity);
    location.reload();
  }

  /* =========================================================
     VIEW / TAB SWITCHING
     ========================================================= */
  function switchView(name) {
    qsa(".view").forEach((v) => v.classList.add("hidden"));
    qs("#view-" + name).classList.remove("hidden");
    state.activeView = name;
    if (name !== "scanner") stopScanner();
    if (name === "today") renderToday();
    if (name === "activity") renderActivityView();
    if (name === "myfoods") renderMyFoods();
    if (name === "history") renderHistory();
    if (name === "settings") renderSettings();
  }
  function setActiveTab(name) {
    qsa(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  }

  /* =========================================================
     WIRE UP EVENTS
     ========================================================= */
  function init() {
    qsa(".tab").forEach((t) => t.addEventListener("click", () => {
      setActiveTab(t.dataset.view);
      switchView(t.dataset.view);
    }));

    qs("#datePrev").addEventListener("click", () => { state.currentDate = shiftISO(state.currentDate, -1); renderToday(); });
    qs("#dateNext").addEventListener("click", () => { state.currentDate = shiftISO(state.currentDate, 1); renderToday(); });

    qs("#openAddFood").addEventListener("click", openSearchView);
    qs("#closeSearch").addEventListener("click", () => { setActiveTab("today"); switchView("today"); });
    qs("#searchInput").addEventListener("input", (e) => {
      clearTimeout(searchDebounce);
      const val = e.target.value;
      searchDebounce = setTimeout(() => runSearch(val), 400);
    });
    qs("#openScanner").addEventListener("click", openScannerView);
    qs("#closeScanner").addEventListener("click", () => { stopScanner(); switchView("search"); });

    qs("#servingQty").addEventListener("input", updateServingPreview);
    qs("#servingUnit").addEventListener("change", updateServingPreview);
    qs("#servingCancel").addEventListener("click", () => qs("#servingModal").classList.add("hidden"));
    qs("#servingConfirm").addEventListener("click", confirmServing);

    qs("#activitySearchInput").addEventListener("input", (e) => renderActivityPicker(e.target.value));
    ["actDuration", "actDistance", "actDistanceUnit", "actEffort", "actOverrideCal"].forEach((id) => {
      qs("#" + id).addEventListener("input", updateActivityPreview);
      qs("#" + id).addEventListener("change", updateActivityPreview);
    });
    qs("#actCancel").addEventListener("click", () => qs("#activityDetailModal").classList.add("hidden"));
    qs("#actConfirm").addEventListener("click", confirmActivity);

    qs("#newMyFood").addEventListener("click", () => openMyFoodEditor(null));
    qs("#mfCancel").addEventListener("click", () => qs("#myFoodModal").classList.add("hidden"));
    qs("#mfSave").addEventListener("click", saveMyFoodFromModal);
    qs("#mfDelete").addEventListener("click", deleteMyFoodFromModal);

    qs("#applySuggested").addEventListener("click", applySuggestedTargets);
    qs("#saveSettings").addEventListener("click", saveSettingsFromForm);
    qs("#saveApiKey").addEventListener("click", saveApiKeyFromForm);
    qs("#exportData").addEventListener("click", exportData);
    qs("#importData").addEventListener("change", (e) => { if (e.target.files[0]) importData(e.target.files[0]); });
    qs("#wipeData").addEventListener("click", wipeAllData);

    switchView("today");

    if (!settings.weightVal) {
      setTimeout(() => toast("Tip: set your body weight in Settings for suggested calorie & protein targets", 3500), 600);
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
