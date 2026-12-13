# Desal Map – Open-data reproduction

Self-contained reproduction of [desalmap.com](https://desalmap.com/):

- **Interactive map + sidebar list + detail panel** (`index.html`)
- **Daily data pipeline** that aggregates the same public sources (`fetch_desal_data.py`)

## Sources (same as desalmap.com)

| Source | Access |
|--------|--------|
| EMODnet Human Activities – Desalination | WFS / GeoJSON |
| Geoscience Australia – National Desalination Plants | WFS / ArcGIS REST |
| Wikipedia – Desalination by country | HTML table scrape |
| OpenStreetMap | Overpass API (optional) |

## Quick start

```bash
# 1. Install dependencies
pip install requests beautifulsoup4

# 2. Fetch / refresh data (run daily via cron if desired)
python fetch_desal_data.py
# optional flags:
#   --no-osm          skip OpenStreetMap (faster)
#   --output-dir ./out

# 3. Serve the folder (required so the browser can load the GeoJSON)
python -m http.server 8000
# then open http://localhost:8000/
```

Outputs written next to the script (or in `--output-dir`):

- `desal_plants.csv` – flat table for analysis
- `desal_plants.geojson` – loaded by `index.html`

## Cron example (daily at 06:00)

```cron
0 6 * * * cd /path/to/desalmap_repro && /usr/bin/python3 fetch_desal_data.py --no-osm >> fetch.log 2>&1
```

## Notes

- Coordinates are not always present (especially Wikipedia rows). Plants without coordinates appear in the list but not on the map.
- EMODnet points are often placed at municipality centroids rather than exact plant locations.
- The pipeline prefers richer records when merging near-duplicates (same rounded coordinate + similar name).
- This is an independent open-data reimplementation; it is not affiliated with desalmap.com.
