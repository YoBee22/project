# Desalination plant map (static)

A plain HTML/CSS/JS page (no React, no Vite, no build step) plus a Node script that builds the data.

## Update the data
```bash
cd desal
node pull-desal.mjs        # needs Node 18+, no packages to install
```
This writes `data/desal-plants.csv`. The script prints plants per source, the merged total, and how it compares with desalmap.com. A source that fails is logged and skipped. If the new file would be less than half the size of the old one, the old file is kept (set `DESAL_FORCE=1` to override).

## View the page locally
```bash
cd desal
python3 -m http.server 8000
```
Open http://localhost:8000 (opening index.html as a file will not work, because browsers block loading the CSV that way).

## Files
- `index.html`, `style.css`, `desal-lib.js`, `app.js` - the page (Leaflet and its marker-cluster plugin load from unpkg)
- `pull-desal.mjs` - the data pull and merge
- `data/desal-plants.csv` - output of the pull
- `data/plant-layouts.csv` - links to site plans, maps and documents. `match` is a word that must appear in the plant name. Add rows to add layout links to other plants.
- `../.github/workflows/desal-daily.yml` - daily run that commits the CSV (belongs at the repo root)
