#!/usr/bin/env node
/** Aggregates public desalination records into public/data/plants.json */
import { writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const UA = "DesalAtlas/1.0 (open-data research map)";

async function getJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

function cleanCapacity(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "number") return raw > 0 ? Math.round(raw) : null;
  const m = String(raw).replace(/,/g, "").replace(/\s/g, "").match(/[\d.]+/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function normalizeTech(raw) {
  const t = String(raw || "").toLowerCase();
  if (!t) return "Other";
  if (t.includes("reverse osmosis") || t.includes("ro (")) return "Reverse osmosis";
  if (t.includes("msf") || t.includes("multi-stage flash") || t.includes("multistage flash")) return "MSF";
  if (t.includes("med") || t.includes("multi-effect") || t.includes("multi effect")) return "MED";
  if (t.includes("electrodialysis reversal") || t.includes("edr")) return "EDR";
  if (t.includes("electrodialysis") || t.startsWith("ed ")) return "ED";
  if (t.includes("nanofiltration") || t.includes("nf (")) return "Nanofiltration";
  if (t.includes("vapour") || t.includes("vapor compression") || t.includes("mvc") || t.includes("tvc"))
    return "VC";
  if (t.includes("hybrid")) return "Hybrid";
  return "Other";
}

function normalizeFeed(raw) {
  const t = String(raw || "").toLowerCase();
  if (t.includes("sea water") || t.includes("seawater") || t.includes("tds >20000") || t.includes("tds>20000"))
    return "Seawater";
  if (t.includes("brackish") || t.includes("inland")) return "Brackish";
  if (t.includes("waste") || t.includes("effluent") || t.includes("reuse")) return "Wastewater";
  if (t.includes("river") || t.includes("surface")) return "River";
  if (t.includes("brine") || t.includes("concentrate")) return "Brine";
  if (t.includes("pure") || t.includes("tap") || t.includes("tds <500") || t.includes("potable")) return "Fresh";
  return "Other";
}

function normalizeStatus(raw) {
  const t = String(raw || "").toLowerCase();
  if (t.includes("mothball")) return "Mothballed";
  if (t.includes("decommission") || t.includes("cancelled") || t.includes("canceled")) return "Decommissioned";
  if (t.includes("offline") || t.includes("presumed offline")) return "Offline";
  if (t.includes("construction") || t.includes("planned") || t.includes("proposed")) return "Planned";
  if (t.includes("online") || t.includes("operational") || t.includes("operating")) return "Operational";
  return "Unknown";
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function fetchEmodnet() {
  const url =
    "https://ows.emodnet-humanactivities.eu/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=emodnet:desalination&outputFormat=application/json&srsName=EPSG:4326";
  const data = await getJson(url);
  const plants = [];
  for (const feat of data.features || []) {
    const p = feat.properties || {};
    const coords = feat.geometry?.coordinates || [];
    const lon = num(coords[0] ?? p.lon);
    const lat = num(coords[1] ?? p.lat);
    const project = String(p.project || "").trim();
    const place = String(p.locationname || p.location || p.comm_name || "").trim();
    const name = project && project.toLowerCase() !== place.toLowerCase() ? project : project || place || "Unnamed plant";
    const owner = String(p.holding_company || p.plant_owner || p.developer || "").trim();
    plants.push({
      id: String(p.objectid || p.id || `${lat}-${lon}-${name}`),
      name,
      country: String(p.country || p.countryname || "").trim(),
      city: place,
      lat,
      lon,
      capacity: cleanCapacity(p.capacity_m3d),
      technology: normalizeTech(p.technology),
      feedwater: normalizeFeed(p.feedwater),
      status: normalizeStatus(p.plant_status),
      owner,
      year: String(p.online_date || "").slice(0, 4),
      source: "EMODnet",
    });
  }
  return plants;
}

async function fetchGA() {
  const url =
    "https://services.ga.gov.au/gis/rest/services/Desalination_Plants/MapServer/0/query?where=1%3D1&outFields=*&f=geojson&returnGeometry=true&outSR=4326";
  try {
    const data = await getJson(url);
    return (data.features || []).map((feat, i) => {
      const p = feat.properties || {};
      const coords = feat.geometry?.type === "Point" ? feat.geometry.coordinates : [null, null];
      let capacity = cleanCapacity(p.CAPACITY ?? p.capacity ?? p.CAPACITY_ML_DAY);
      if (capacity != null && capacity < 2000) capacity *= 1000;
      const name = String(p.NAME || p.name || p.PLANT_NAME || "Australian plant").trim();
      return {
        id: `ga-${p.OBJECTID || i}`,
        name,
        country: "Australia",
        city: String(p.LOCALITY || p.STATE || "").trim(),
        lat: num(coords[1]),
        lon: num(coords[0]),
        capacity,
        technology: normalizeTech(p.TECHNOLOGY || "RO"),
        feedwater: "Seawater",
        status: normalizeStatus(p.STATUS || "Operational"),
        owner: String(p.OPERATOR || p.OWNER || "").trim(),
        year: "",
        source: "Geoscience Australia",
      };
    });
  } catch (e) {
    console.warn("GA skipped:", e.message);
    return [];
  }
}

function merge(lists) {
  const seen = new Map();
  for (const list of lists) {
    for (const p of list) {
      const key = `${(p.name || "").toLowerCase()}|${p.country}|${p.lat?.toFixed?.(3) ?? ""}|${p.lon?.toFixed?.(3) ?? ""}`;
      if (!seen.has(key)) seen.set(key, p);
    }
  }
  return [...seen.values()]
    .filter((p) => p.lat != null && p.lon != null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
    .sort((a, b) => (b.capacity || 0) - (a.capacity || 0));
}

const [emodnet, ga] = await Promise.all([
  fetchEmodnet().catch((e) => {
    console.warn("EMODnet failed", e.message);
    return [];
  }),
  fetchGA(),
]);
console.log({ emodnet: emodnet.length, ga: ga.length });
const plants = merge([emodnet, ga]);
const out = "public/data/plants.json";
await mkdir(dirname(out), { recursive: true });
await writeFile(
  out,
  JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    count: plants.length,
    note: "Harmonised from EMODnet Human Activities (GWI DesalData-derived, EU & neighbours) and Geoscience Australia. Positions are often municipality centroids.",
    plants,
  }),
);
console.log("wrote", plants.length);
