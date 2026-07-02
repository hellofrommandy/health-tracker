# My Tracker — setup instructions

This folder is a complete, working personal calorie/macro tracker app. It runs entirely in
your browser — there's no backend, no account, and no subscription. All your data (foods,
logs, settings) is stored only on your phone, in the browser's local storage.

To get a real home-screen app icon on your phone (not just a bookmark), the files need to be
hosted at a web address. Below are two free ways to do that. **GitHub Pages** is recommended
since you already said you're fine making a free account — it's permanent, free, and gives
you a private repo you fully control.

## Option A: GitHub Pages (recommended)

1. Go to [github.com/signup](https://github.com/signup) and create a free account if you don't have one.
2. Click the **+** in the top right → **New repository**. Name it something like `my-tracker`. Set it to **Public** (GitHub Pages on free accounts needs a public repo, but no one will find it unless you share the link). Click **Create repository**.
3. On the new repo page, click **uploading an existing file** (or drag files in).
4. Drag in *all* the files and folders from this `foodtracker` folder — `index.html`, `style.css`, `app.js`, `manifest.json`, `sw.js`, and the `icons` folder (with both PNGs inside it). Commit the upload.
5. Go to the repo's **Settings** tab → **Pages** (left sidebar) → under "Build and deployment", set **Source** to "Deploy from a branch", branch `main`, folder `/ (root)`. Save.
6. Wait about a minute, then refresh — GitHub will show your live URL, something like `https://yourusername.github.io/my-tracker/`.
7. Open that URL on your iPhone/Android in Safari or Chrome.

### Add it to your home screen
- **iPhone (Safari):** tap the Share icon → **Add to Home Screen** → Add.
- **Android (Chrome):** tap the ⋮ menu → **Add to Home screen** (or you may see an automatic "Install app" prompt).

It'll now open full-screen with its own icon, like a real app.

## Option B: Netlify Drop (no account, quicker, less permanent)

1. Go to [app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag the whole `foodtracker` folder onto the page.
3. Netlify gives you an instant HTTPS link. Open it on your phone and "Add to Home Screen" as above.
4. This link can be claimed later with a free account if you want to keep it long-term; otherwise treat it as temporary.

## One-time setup inside the app

- Go to **Settings**, enter your body weight, tap **Use suggested targets** (based on general
  post-surgical recovery guidance: ~15–20 cal/lb and ~1g protein/lb — not medical advice,
  confirm with your care team), review the numbers, then **Save settings**.
- Optional but recommended: get your own free USDA FoodData Central key at
  [api.data.gov/signup](https://api.data.gov/signup/) (instant, no cost) and paste it into
  Settings → API key. The app ships with a shared demo key that has a low rate limit and may
  occasionally return errors if overused.
- Use **My Foods** to save your own recipes and "building blocks" (a protein, a carb, a sauce)
  so mix-and-match home-cooked meals — especially ones not well covered by food databases —
  are one tap to log next time.

## Backing up your data

Since data lives only in this browser on this device, go to **Settings → Export backup**
occasionally (e.g. before switching phones or clearing browser data) and save the `.json`
file somewhere safe. **Settings → Import backup** restores it.

## Activity tracking (new)

The **Activity** tab lets you log runs, gym sessions, and recreational activities (tennis,
hiking, swimming, pickup basketball, etc.) and estimates calories burned using standard
exercise-science formulas (MET values from the 2024 Compendium of Physical Activities). For
running specifically, enter distance + duration and it calculates your pace and picks an
accurate calorie estimate from it; other activities use a light/moderate/vigorous effort
picker. You can also type in a known calorie number directly (e.g. from a fitness watch) to
override the estimate.

Your **Today** screen now shows an adjusted calorie target: your base recovery target plus
whatever you burned that day, so you can see whether you're actually eating enough to cover
both healing and your activity load — not just the static baseline. History rows show
calories burned alongside calories eaten for each past day.

## Updating the app later

Since this is a static site, updating it is just re-uploading whichever files changed to the
same GitHub repo (Settings → your repo → "Add file" → "Upload files", overwrite the old
ones) — GitHub Pages rebuilds automatically within a minute or two. No need to redo the whole
setup.

## What's under the hood

- Food search: [USDA FoodData Central](https://fdc.nal.usda.gov/) (free, generous database)
  and [Open Food Facts](https://world.openfoodfacts.org/) (free, strong international/branded
  food coverage) — both queried directly from your browser, no server in between.
- Barcode scanning: your phone camera + the open-source `html5-qrcode` library, looked up
  against Open Food Facts by barcode.
- Everything else (targets, logs, My Foods, history) is plain JavaScript + local storage.
