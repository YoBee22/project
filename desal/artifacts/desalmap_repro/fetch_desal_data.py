#!/usr/bin/env python3
"""
Daily desalination plant data aggregator.

Pulls from the same public sources used by desalmap.com:
  - EMODnet Human Activities (WFS)
  - Geoscience Australia National Desalination Plants (WFS)
  - Wikipedia "Desalination by country" (table scrape)
  - Optional: OpenStreetMap Overpass (tagged desalination plants)

Outputs:
  - desal_plants.csv
  - desal_plants.geojson   (for the companion index.html)

Usage:
  python fetch_desal_data.py
  python fetch_desal_data.py --no-osm          # skip OSM (faster)
  python fetch_desal_data.py --output-dir ./out
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

try:
    import requests
except ImportError:
    print("Please install requests:  pip install requests", file=sys.stderr)
    sys.exit(1)

try:
    from bs4 import BeautifulSoup
except ImportError:
    print("Please install beautifulsoup4:  pip install beautifulsoup4", file=sys.stderr)
    sys.exit(1)

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

EMODNET_WFS = "https://ows.emodnet-humanactivities.eu/wfs"
GA_WFS = "http://services.ga.gov.au/gis/services/Desalination_Plants/MapServer/WFSServer"
WIKI_URL = "https://en.wikipedia.org/wiki/Desalination_by_country"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"

USER_AGENT = "DesalMapRepro/1.0 (research; daily aggregator; contact: local-use)"
TIMEOUT = 60
MAX_RETRIES = 3


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def get(url: str, params: dict | None = None, stream: bool = False) -> requests.Response:
    headers = {"User-Agent": USER_AGENT}
    last_err = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            r = requests.get(url, params=params, headers=headers, timeout=TIMEOUT, stream=stream)
            r.raise_for_status()
            return r
        except Exception as e:
            last_err = e
            print(f"  [retry {attempt}/{MAX_RETRIES}] {e}", file=sys.stderr)
            time.sleep(2 * attempt)
    raise RuntimeError(f"Failed after {MAX_RETRIES} attempts: {last_err}")


def clean_capacity(raw: Any) -> float | None:
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        return float(raw) if raw > 0 else None
    s = str(raw).replace(",", "").replace(" ", "")
    # extract first number
    m = re.search(r"([\d.]+)", s)
    if not m:
        return None
    try:
        val = float(m.group(1))
        return val if val > 0 else None
    except ValueError:
        return None


def normalize_tech(raw: str | None) -> str:
    if not raw:
        return "Other / Unknown"
    t = raw.strip().lower()
    if "reverse osmosis" in t or t in ("ro", "swro", "bwro"):
        return "Reverse osmosis"
    if "msf" in t or "multi-stage flash" in t or "multistage flash" in t:
        return "MSF"
    if "med" in t or "multi-effect" in t or "multi effect" in t:
        return "MED"
    if "electrodialysis" in t and "reversal" in t:
        return "EDR (Electrodialysis Reversal)"
    if "electrodialysis" in t:
        return "ED (Electrodialysis)"
    if "nanofiltration" in t or t == "nf":
        return "NF (Nanofiltration)"
    if "vapour compression" in t or "vapor compression" in t or t == "vc":
        return "VC (Vapour Compression)"
    if "electrodeionization" in t or t == "edi":
        return "EDI (Electrodeionization)"
    return raw.strip()[:80] or "Other / Unknown"


def normalize_feedwater(raw: str | None) -> str:
    if not raw:
        return "Unknown"
    t = raw.strip().lower()
    if "sea" in t:
        return "Seawater"
    if "brackish" in t:
        return "Brackish water"
    if "waste" in t or "reclaimed" in t or "reuse" in t:
        return "Wastewater"
    if "river" in t or "surface" in t:
        return "River water"
    if "brine" in t or "concentrated" in t:
        return "Brine or concentrated seawater (TDS >50000ppm)"
    if "pure" in t or "tap" in t or "fresh" in t:
        return "Pure water or tap water (TDS <500ppm)"
    return raw.strip()[:60] or "Unknown"


def normalize_status(raw: str | None) -> str:
    if not raw:
        return "Unknown"
    t = raw.strip().lower()
    if any(x in t for x in ("operational", "online", "operating", "active", "in operation")):
        return "Operational"
    if "mothball" in t:
        return "Offline (Mothballed)"
    if any(x in t for x in ("decommission", "closed", "retired", "offline")):
        return "Offline (Decommissioned)"
    if "presumed" in t and "online" in t:
        return "Presumed Online"
    if "presumed" in t:
        return "Presumed Offline"
    return raw.strip()[:40] or "Unknown"


def make_id(name: str, lat: float | None, lon: float | None, source: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (name or "unnamed").lower()).strip("-")[:50]
    coord = ""
    if lat is not None and lon is not None:
        coord = f"-{lat:.3f}-{lon:.3f}"
    return f"{source[:3]}-{base}{coord}"


# ---------------------------------------------------------------------------
# Source fetchers
# ---------------------------------------------------------------------------

def fetch_emodnet() -> list[dict]:
    print("Fetching EMODnet Human Activities desalination plants...")
    params = {
        "service": "WFS",
        "version": "2.0.0",
        "request": "GetFeature",
        "typeNames": "emodnet:desalination",
        "outputFormat": "application/json",
        "srsName": "EPSG:4326",
    }
    try:
        r = get(EMODNET_WFS, params=params)
        data = r.json()
    except Exception as e:
        print(f"  EMODnet failed: {e}", file=sys.stderr)
        return []

    plants = []
    for feat in data.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry") or {}
        coords = geom.get("coordinates") or [None, None]
        lon, lat = (coords[0], coords[1]) if len(coords) >= 2 else (None, None)

        name = (
            props.get("LocationName")
            or props.get("name")
            or props.get("Project")
            or props.get("location_name")
            or "Unnamed plant"
        )
        capacity = clean_capacity(
            props.get("Capacity") or props.get("capacity") or props.get("UnitSize")
        )
        tech = normalize_tech(props.get("Technology") or props.get("technology"))
        feed = normalize_feedwater(props.get("Feedwater") or props.get("feedwater"))
        status = normalize_status(props.get("PlantStatus") or props.get("status") or props.get("Plant_Status"))
        country = props.get("Country") or props.get("country") or ""
        city = props.get("CommuneName") or props.get("commune") or props.get("Location") or ""

        plants.append({
            "id": make_id(str(name), lat, lon, "emodnet"),
            "name": str(name).strip(),
            "country": str(country).strip(),
            "city": str(city).strip(),
            "lat": lat,
            "lon": lon,
            "capacity_m3_day": capacity,
            "technology": tech,
            "feedwater": feed,
            "status": status,
            "source": "EMODnet Human Activities",
            "source_url": "https://emodnet.ec.europa.eu/en/human-activities",
        })
    print(f"  → {len(plants)} records from EMODnet")
    return plants


def fetch_geoscience_australia() -> list[dict]:
    print("Fetching Geoscience Australia National Desalination Plants...")
    params = {
        "service": "WFS",
        "version": "1.1.0",
        "request": "GetFeature",
        "typeName": "Desalination_Plants:Desalination_Plants",
        "outputFormat": "GEOJSON",
        "srsName": "EPSG:4326",
    }
    # Some GA endpoints prefer different typeNames; try a couple
    type_names = [
        "Desalination_Plants:Desalination_Plants",
        "Desalination_Plants",
        "0",  # MapServer layer index sometimes works
    ]
    data = None
    for tn in type_names:
        params["typeName"] = tn
        try:
            r = get(GA_WFS, params=params)
            # Some responses are XML; try JSON first
            try:
                data = r.json()
                break
            except Exception:
                # Fall back: not JSON
                continue
        except Exception:
            continue

    if not data or "features" not in data:
        # Alternative ArcGIS REST endpoint that is often more reliable
        rest_url = (
            "https://services.ga.gov.au/gis/rest/services/Desalination_Plants/MapServer/0/query"
        )
        rest_params = {
            "where": "1=1",
            "outFields": "*",
            "f": "geojson",
            "returnGeometry": "true",
            "outSR": "4326",
        }
        try:
            r = get(rest_url, params=rest_params)
            data = r.json()
        except Exception as e:
            print(f"  Geoscience Australia failed: {e}", file=sys.stderr)
            return []

    plants = []
    for feat in data.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry") or {}
        # GeoJSON Point or ArcGIS-style
        if geom.get("type") == "Point":
            coords = geom.get("coordinates") or [None, None]
            lon, lat = coords[0], coords[1]
        else:
            lon = props.get("LON") or props.get("longitude") or props.get("x")
            lat = props.get("LAT") or props.get("latitude") or props.get("y")
            try:
                lon = float(lon) if lon is not None else None
                lat = float(lat) if lat is not None else None
            except (TypeError, ValueError):
                lon = lat = None

        name = (
            props.get("NAME")
            or props.get("name")
            or props.get("PLANT_NAME")
            or props.get("Plant_Name")
            or "Australian desalination plant"
        )
        capacity = clean_capacity(
            props.get("CAPACITY")
            or props.get("capacity")
            or props.get("CAPACITY_ML_DAY")
            or props.get("Capacity_ML_per_day")
        )
        # Convert ML/day → m³/day if the number looks like ML
        if capacity is not None and capacity < 5000:  # heuristic
            capacity = capacity * 1000.0

        tech = normalize_tech(props.get("TECHNOLOGY") or props.get("technology") or props.get("TECH"))
        status = normalize_status(props.get("STATUS") or props.get("status") or props.get("OPERATIONAL_STATUS"))
        feed = normalize_feedwater(props.get("FEEDWATER") or props.get("feedwater") or props.get("WATER_SOURCE") or "Seawater")
        state = props.get("STATE") or props.get("state") or props.get("STATE_NAME") or ""
        city = props.get("LOCALITY") or props.get("locality") or props.get("TOWN") or state

        plants.append({
            "id": make_id(str(name), lat, lon, "ga"),
            "name": str(name).strip(),
            "country": "Australia",
            "city": str(city).strip(),
            "lat": lat,
            "lon": lon,
            "capacity_m3_day": capacity,
            "technology": tech,
            "feedwater": feed,
            "status": status or "Operational",
            "source": "Geoscience Australia",
            "source_url": "https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/2bc566d4-a3c3-b77e-e053-12a3070a8226",
        })
    print(f"  → {len(plants)} records from Geoscience Australia")
    return plants


def fetch_wikipedia() -> list[dict]:
    print("Fetching Wikipedia 'Desalination by country' table...")
    try:
        r = get(WIKI_URL)
        soup = BeautifulSoup(r.text, "html.parser")
    except Exception as e:
        print(f"  Wikipedia failed: {e}", file=sys.stderr)
        return []

    plants = []
    # Main tables with plant lists
    for table in soup.select("table.wikitable"):
        headers = [th.get_text(strip=True).lower() for th in table.select("th")]
        if not any("capacity" in h for h in headers):
            continue
        # Map column indices
        col = {h: i for i, h in enumerate(headers)}
        name_idx = next((col[h] for h in col if "name" in h or "plant" in h), None)
        country_idx = next((col[h] for h in col if "country" in h), 0)
        city_idx = next((col[h] for h in col if "city" in h or "location" in h or "territory" in h), None)
        cap_idx = next((col[h] for h in col if "capacity" in h), None)
        coord_idx = next((col[h] for h in col if "coord" in h), None)
        tech_idx = next((col[h] for h in col if "tech" in h or "type" in h), None)

        for row in table.select("tr")[1:]:
            cells = row.select("td")
            if len(cells) < 3:
                continue
            def cell(i):
                if i is None or i >= len(cells):
                    return ""
                return cells[i].get_text(" ", strip=True)

            name = cell(name_idx) if name_idx is not None else cell(2)
            if not name or len(name) < 3:
                continue
            country = cell(country_idx)
            city = cell(city_idx) if city_idx is not None else ""
            capacity = clean_capacity(cell(cap_idx) if cap_idx is not None else "")
            tech = normalize_tech(cell(tech_idx) if tech_idx is not None else "Reverse osmosis")

            # Try to extract coordinates from the coordinate cell or links
            lat = lon = None
            coord_cell = cells[coord_idx] if coord_idx is not None and coord_idx < len(cells) else None
            if coord_cell:
                # Look for geo microformat or plain numbers
                geo = coord_cell.select_one(".geo")
                if geo:
                    parts = geo.get_text(strip=True).replace(";", " ").split()
                    if len(parts) >= 2:
                        try:
                            lat, lon = float(parts[0]), float(parts[1])
                        except ValueError:
                            pass
                if lat is None:
                    # decimal degrees in text
                    nums = re.findall(r"[-+]?\d+\.\d+", coord_cell.get_text())
                    if len(nums) >= 2:
                        try:
                            lat, lon = float(nums[0]), float(nums[1])
                        except ValueError:
                            pass

            plants.append({
                "id": make_id(name, lat, lon, "wiki"),
                "name": name,
                "country": country,
                "city": city,
                "lat": lat,
                "lon": lon,
                "capacity_m3_day": capacity,
                "technology": tech,
                "feedwater": "Seawater",  # most large plants in the wiki list
                "status": "Operational",
                "source": "Wikipedia (Desalination by country)",
                "source_url": WIKI_URL,
            })
    print(f"  → {len(plants)} records from Wikipedia")
    return plants


def fetch_osm() -> list[dict]:
    print("Fetching OpenStreetMap desalination plants (Overpass)...")
    query = """
    [out:json][timeout:90];
    (
      nwr["man_made"="desalination_plant"];
      nwr["water_works"="desalination"];
      nwr["man_made"="water_works"]["name"~"[Dd]esal",i];
    );
    out center tags;
    """
    try:
        r = requests.post(
            OVERPASS_URL,
            data={"data": query},
            headers={"User-Agent": USER_AGENT},
            timeout=120,
        )
        r.raise_for_status()
        data = r.json()
    except Exception as e:
        print(f"  OSM Overpass failed: {e}", file=sys.stderr)
        return []

    plants = []
    for el in data.get("elements", []):
        tags = el.get("tags") or {}
        name = tags.get("name") or tags.get("name:en") or "OSM desalination plant"
        # geometry
        if "center" in el:
            lat, lon = el["center"].get("lat"), el["center"].get("lon")
        elif el.get("type") == "node":
            lat, lon = el.get("lat"), el.get("lon")
        else:
            lat = lon = None

        capacity = clean_capacity(tags.get("capacity") or tags.get("plant:output:electricity"))
        tech = normalize_tech(tags.get("plant:method") or tags.get("technology") or "Reverse osmosis")
        feed = normalize_feedwater(tags.get("water_source") or tags.get("feedwater") or "Seawater")
        country = tags.get("addr:country") or ""
        city = tags.get("addr:city") or tags.get("addr:place") or ""

        plants.append({
            "id": make_id(name, lat, lon, "osm"),
            "name": name,
            "country": country,
            "city": city,
            "lat": lat,
            "lon": lon,
            "capacity_m3_day": capacity,
            "technology": tech,
            "feedwater": feed,
            "status": "Operational",
            "source": "OpenStreetMap (Global)",
            "source_url": f"https://www.openstreetmap.org/{el.get('type', 'node')}/{el.get('id', '')}",
        })
    print(f"  → {len(plants)} records from OpenStreetMap")
    return plants


# ---------------------------------------------------------------------------
# Merge & export
# ---------------------------------------------------------------------------

def merge_plants(*lists: list[dict]) -> list[dict]:
    """Simple merge: keep all, but drop exact coordinate+name duplicates preferring richer records."""
    seen = {}
    for plants in lists:
        for p in plants:
            lat, lon = p.get("lat"), p.get("lon")
            key = None
            if lat is not None and lon is not None:
                key = (round(float(lat), 3), round(float(lon), 3), (p.get("name") or "").lower()[:40])
            else:
                key = (None, None, (p.get("name") or "").lower()[:40], p.get("country"))
            existing = seen.get(key)
            if existing is None:
                seen[key] = p
            else:
                # Prefer record with capacity / more complete fields
                score_new = sum(1 for k in ("capacity_m3_day", "technology", "feedwater", "status") if p.get(k))
                score_old = sum(1 for k in ("capacity_m3_day", "technology", "feedwater", "status") if existing.get(k))
                if score_new > score_old:
                    seen[key] = p
    result = list(seen.values())
    # Sort by capacity descending (None last)
    result.sort(key=lambda x: (x.get("capacity_m3_day") is None, -(x.get("capacity_m3_day") or 0)))
    return result


def write_csv(plants: list[dict], path: Path) -> None:
    fields = [
        "id", "name", "country", "city", "lat", "lon",
        "capacity_m3_day", "technology", "feedwater", "status",
        "source", "source_url",
    ]
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        for p in plants:
            w.writerow(p)
    print(f"Wrote {len(plants)} rows → {path}")


def write_geojson(plants: list[dict], path: Path) -> None:
    features = []
    for p in plants:
        lat, lon = p.get("lat"), p.get("lon")
        if lat is None or lon is None:
            continue
        try:
            lat_f, lon_f = float(lat), float(lon)
        except (TypeError, ValueError):
            continue
        props = {k: v for k, v in p.items() if k not in ("lat", "lon")}
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lon_f, lat_f]},
            "properties": props,
        })
    fc = {
        "type": "FeatureCollection",
        "generated": datetime.now(timezone.utc).isoformat(),
        "features": features,
    }
    path.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(features)} features → {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Aggregate public desalination plant datasets")
    parser.add_argument("--output-dir", type=Path, default=Path("."), help="Directory for CSV/GeoJSON")
    parser.add_argument("--no-osm", action="store_true", help="Skip OpenStreetMap Overpass query")
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)

    print(f"Desalination plant aggregator – {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}")
    print("-" * 60)

    emodnet = fetch_emodnet()
    ga = fetch_geoscience_australia()
    wiki = fetch_wikipedia()
    osm = [] if args.no_osm else fetch_osm()

    plants = merge_plants(emodnet, ga, wiki, osm)
    print("-" * 60)
    print(f"Total unique plants after merge: {len(plants)}")

    csv_path = args.output_dir / "desal_plants.csv"
    geo_path = args.output_dir / "desal_plants.geojson"
    write_csv(plants, csv_path)
    write_geojson(plants, geo_path)
    print("Done.")


if __name__ == "__main__":
    main()
