# Macros — offline calorie & macro tracker

A tiny web app for tracking calories, protein, carbs and fat that works **completely offline** after the first load.
No account, no server, no internet needed to log food. Everything is stored on your phone.

- 8,422 foods built in (USDA National Nutrient Database, SR28, public domain; baby foods left out), with household servings (1 large egg, 1 cup…)
- 49 omakase & sushi foods (uni, amaebi, unagi, toro, nori/gim, ikura, hamachi, sushi rice…) from Japan's official
  food composition tables (MEXT 2020, CC BY 4.0), with typical piece sizes
- Smart search: everyday staples first with short names, typo fixes ("chiken"), synonyms (oatmeal, baked → roasted, pb…),
  and drill-down buttons for broad searches (chicken → breast → roasted)
- Custom foods from a nutrition label: tap the label box, use iOS **Scan Text**, and the numbers fill in (offline),
  with a check that flags likely misread digits
- Saved meals (log a whole meal in one tap)
- Breakfast / Lunch / Dinner / Snacks, daily goals, quick add, copy a meal from yesterday
- Settings → **Back up** saves one file with everything (log, custom foods, saved meals, goals) via the share sheet
  (Save to Files → iCloud Drive); **Restore from backup** reads it back; **Export food log (CSV)** for spreadsheets

## Host it free on GitHub Pages
1. Put these files in a GitHub repository (public).
2. Repository → **Settings → Pages** → *Build and deployment*: Source **Deploy from a branch**, Branch **main**, folder **/ (root)** → Save.
3. After a minute your app is at `https://<your-username>.github.io/<repo-name>/`.

## Install on iPhone
1. Open that URL in **Safari** (must be Safari).
2. Wait for the page to load fully (this downloads the food database for offline use).
3. Tap **Share** → **Add to Home Screen** → **Add**.
4. Open it from the Home Screen icon once. From then on it works in Airplane Mode.

Your log lives in the Home Screen app's own storage. Use **Settings → Back up** now and then and save the file to Files/iCloud Drive.

## Updating the app
Change files, then bump `CACHE` in `sw.js` (e.g. `macros-v1.0.1`). Phones pick up the new version the next time the app is opened with internet (it applies on the following launch). Your data is not affected.

## Rebuilding the food database
`python3 tools/build_foods.py <SR28 ascii dir> foods.json` converts the USDA SR28 text files. `tools/staples.txt` lists everyday staples (`Short name | exact USDA name`) that rank first in search and show their short name.

`tools/omakase.txt` lists the sushi/omakase foods (display name | MEXT food number | servings). To rebuild them:
`python3 tools/extract_mext.py <MEXT 2020 xlsx> mext.json` then `python3 tools/build_japanese.py mext.json foods.json`
(run after `build_foods.py`). Source: Standard Tables of Food Composition in Japan 2020 (8th ed.), MEXT, CC BY 4.0.
