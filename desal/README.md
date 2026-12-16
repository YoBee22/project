# Desalination plant map (static)

A plain HTML/CSS/JS page (no React, no Vite, no build step) plus a Node script that builds the data.

## Update the data
```bash
cd desal
node pull-desal.mjs        # needs Node 18+, no packages to install
```
This writes `data/desal-plants.csv`. The script prints plants per source, the merged total, and how it compares with desalmap.com. A source that fails is logged and skipped. If the new file would be less than half the size of the old one, the old file is kept (set `DESAL_FORCE=1` to override).

### What the script does with the data
- **One row per plant** (with `DESAL_ALL_EMODNET=1`). EMODnet lists the units or phases of a plant as separate rows (for example Yenikapi WWTP appears 5 times). Rows with the same name, city and country become one plant. Capacity: if every unit gives the same number, it is kept once; if the numbers differ, they are added up.
- **Technology and Feedwater wording matches desalmap.com:** Reverse osmosis, ED (Electrodialysis), EDI (Electrodeionization), EDR (Electrodialysis Reversal), MED, MSF, NF (Nanofiltration), NF / Sulfate Removal, Other / Unknown, VC (Vapour Compression); and Brackish water, Brine or concentrated seawater (TDS >50000ppm), Pure water or tap water (TDS <500ppm), River water, Seawater, Wastewater.
- **Status wording matches desalmap.com:** Operational, Presumed Online, Presumed Offline, Offline (Mothballed), Offline (Decommissioned). Wikipedia plants that are being built or planned keep "Under construction" or "Planned", because desalmap.com has no label for those.

### How our count compares with desalmap.com
desalmap.com shows 1,091 plants. We downloaded its data file (plants.json, pulled 2025-12-17) and compared:
- **EMODnet (943 on desalmap.com):** EMODnet puts every plant on its town's centre point, and desalmap.com keeps only the first plant listed at each point. Our script does the same by default, which gives exactly 943. To keep every EMODnet plant instead (about 2,000), run `DESAL_ALL_EMODNET=1 node pull-desal.mjs`.
- **Wikipedia (111 on desalmap.com):** desalmap.com reads the page's main table plus three smaller tables and the text under each country, and looked up the locations itself. Our script uses that same list, saved in `data/wikipedia-snapshot.csv` (from desalmap.com's plants.json, pulled 2025-12-17). desalmap.com labels all of them "Reverse osmosis / Seawater / Operational", which the page does not say for most plants. To read today's page instead (main table only, about 69 plants), run `DESAL_WIKI_LIVE=1 node pull-desal.mjs`.
- **OpenStreetMap (31 on desalmap.com):** desalmap.com used different queries; ours finds more (about 130).
- **Geoscience Australia:** 6 on both.

## View the page locally
```bash
cd desal
python3 -m http.server 8000
```
Open http://localhost:8000 (opening index.html as a file will not work, because browsers block loading the CSV that way).

## Files
- `index.html`, `style.css`, `desal-lib.js`, `app.js` - the page (Leaflet and Supercluster load from unpkg; clustering and start view match desalmap.com)
- `pull-desal.mjs` - the data pull and merge
- `data/desal-plants.csv` - output of the pull
- `data/wikipedia-snapshot.csv` - desalmap.com's list of 111 Wikipedia plants, used as the Wikipedia source
- `data/plant-layouts.csv` - links to site plans, maps and documents. `match` is a word that must appear in the plant name. Add rows to add layout links to other plants.
- `../.github/workflows/desal-daily.yml` - daily run that commits the CSV (belongs at the repo root)
