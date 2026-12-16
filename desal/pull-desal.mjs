#!/usr/bin/env node
/**
 * pull-desal.mjs  -  builds desal/data/desal-plants.csv
 *
 * Run:   node pull-desal.mjs        (Node 18 or newer, no npm packages needed)
 *
 * Sources:
 *   1. Wikipedia "Desalination by country" (operating plants tables)
 *   2. OpenStreetMap via the Overpass API
 *   3. EMODnet Human Activities WFS, layer emodnet:desalination (Europe)
 *   4. Geoscience Australia desalination plants (WFS, with the REST service as a fallback)
 *
 * Rules:
 *   - Values are never invented: a field the sources do not give stays blank.
 *   - One failing source never stops the run; it is logged and the others continue.
 *   - If the new file would be far smaller than the existing one (a source outage),
 *     the old file is kept and the script exits with an error. Set DESAL_FORCE=1 to override.
 *
 * Environment variables (all optional):
 *   DESAL_DATA_DIR   output folder (default: ./data next to this script)
 *   DESAL_FORCE=1    write the CSV even if it shrank a lot
 *   DESAL_WIKI_LIVE=1    read today's Wikipedia page instead of data/wikipedia-snapshot.csv
 *   DESAL_ALL_EMODNET=1  keep every EMODnet plant (default: one per location, like desalmap.com)
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DESAL_DATA_DIR || path.join(HERE, 'data');
const OUT_FILE = path.join(DATA_DIR, 'desal-plants.csv');
const TODAY = new Date().toISOString().slice(0, 10);
const UA = 'ModelEarth-desal-pipeline/1.0 (https://github.com/ModelEarth/project)';
const DESALMAP_TOTAL = 1091; // what desalmap.com showed when we looked; used only for the comparison printout
// EMODnet: by default keep one plant per location, like desalmap.com. DESAL_ALL_EMODNET=1 keeps every plant
// (units of one plant are still shown once).
const ALL_EMODNET = /^(1|true|yes)$/i.test(process.env.DESAL_ALL_EMODNET || '');
const RETRY_MS = Number(process.env.DESAL_RETRY_MS ?? 1500); // base wait between retries

const COLUMNS = [
  'id', 'name', 'city', 'country', 'lat', 'lon', 'capacity_m3_day', 'technology', 'feedwater',
  'status', 'operator', 'source', 'source_url', 'location_accuracy', 'updated',
];

const SOURCE_LABEL = {
  wikipedia: 'Wikipedia (Desalination by country)',
  osm: 'OpenStreetMap',
  emodnet: 'EMODnet Human Activities',
  ga: 'Geoscience Australia',
};
const DISPLAY_ORDER = ['wikipedia', 'osm', 'emodnet', 'ga']; // order of the source / source_url columns
const MERGE_ORDER = ['wikipedia', 'ga', 'osm', 'emodnet'];   // exact locations first, municipality centroids last

const log = (...a) => console.log(...a);
const warn = (msg) => {
  console.warn('WARNING: ' + msg);
  if (process.env.GITHUB_ACTIONS) console.log('::warning::' + msg.replace(/\n/g, ' '));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- fetching

async function fetchText(url, { method = 'GET', headers = {}, body, timeoutMs = 60000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { method, headers: { 'User-Agent': UA, ...headers }, body, signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(RETRY_MS * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`${url.slice(0, 140)} -> ${lastErr?.message || lastErr}`);
}

function parseJson(text, what) {
  const t = text.trim();
  if (!t.startsWith('{') && !t.startsWith('[')) {
    // error pages (for example Overpass "Query timed out" pages) are HTML: show their text, not their markup
    throw new Error(`${what}: response is not JSON (${htmlToText(t).slice(0, 200)})`);
  }
  return JSON.parse(t);
}

// ---------------------------------------------------------------- text helpers

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return m; }
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<sup\b[^>]*class="[^"]*reference[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ''),
  ).replace(/\[\d+\]|\[[a-z]\]|\[citation needed\]/gi, '').replace(/\s+/g, ' ').trim();
}
const clean = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());

function parseNumber(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[\s ]/g, '');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ''));
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  return null;
}

// "200,000 m3 (260,000 cu yd)" -> 200000.   Only numbers followed by a cubic-metre unit are accepted.
function parseCapacityText(text) {
  const m = /(\d[\d,.\s]*?)\s*(?:m3|m³|m\^3|cubic met)/i.exec(text);
  return m ? parseNumber(m[1]) : null;
}

const validLatLon = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
  && !(lat === 0 && lon === 0);
function fixAxis(lat, lon) {
  if (Math.abs(lat) > 90 && Math.abs(lon) <= 90) return [lon, lat];
  return [lat, lon];
}

// ---------------------------------------------------------------- value normalisers

// Technology and feedwater labels use desalmap.com's wording (which is also EMODnet's).
const TECH_LABELS = ['Reverse osmosis', 'ED (Electrodialysis)', 'EDI (Electrodeionization)', 'EDR (Electrodialysis Reversal)',
  'MED', 'MSF', 'NF (Nanofiltration)', 'NF / Sulfate Removal', 'Other / Unknown', 'VC (Vapour Compression)'];
const FEED_LABELS = ['Brackish water', 'Brine or concentrated seawater (TDS >50000ppm)', 'Pure water or tap water (TDS <500ppm)',
  'River water', 'Seawater', 'Wastewater'];
const exactLabel = (s, labels) => labels.find((l) => l.toLowerCase() === s);

function normTech(t, strict = false) {
  const s = clean(t).toLowerCase();
  if (!s) return '';
  const exact = exactLabel(s, TECH_LABELS);
  if (exact) return exact;
  if (/sul(f|ph)ate/.test(s)) return 'NF / Sulfate Removal';
  if (/reverse|\bswro\b|\bbwro\b|\bro\b/.test(s)) return 'Reverse osmosis';
  if (/multi[- ]?stage flash|\bmsf\b/.test(s)) return 'MSF';
  if (/multi[- ]?effect|\bmed\b/.test(s)) return 'MED';
  if (/vapou?r compression|\bmvc\b|\btvc\b|\bvc\b/.test(s)) return 'VC (Vapour Compression)';
  if (/electrodeioni|\bedi\b/.test(s)) return 'EDI (Electrodeionization)';
  if (/reversal|\bedr\b/.test(s)) return 'EDR (Electrodialysis Reversal)';
  if (/electrodialysis|\bed\b/.test(s)) return 'ED (Electrodialysis)';
  if (/nanofiltration|\bnf\b/.test(s)) return 'NF (Nanofiltration)';
  return strict ? '' : 'Other / Unknown';
}
function normFeed(t, strict = false) {
  const s = clean(t).toLowerCase();
  if (!s) return '';
  const exact = exactLabel(s, FEED_LABELS);
  if (exact) return exact;
  if (/brine|concentrat|tds\s*>/.test(s)) return 'Brine or concentrated seawater (TDS >50000ppm)';
  if (/pure|tap ?water|drinking|tds\s*</.test(s)) return 'Pure water or tap water (TDS <500ppm)';
  if (/brackish/.test(s)) return 'Brackish water';
  if (/waste|effluent|reclaimed|sewage|reuse/.test(s)) return 'Wastewater';
  if (/river|surface|fresh/.test(s)) return 'River water';
  if (/sea|ocean|marine|salt ?water|saline/.test(s)) return 'Seawater';
  return strict ? '' : 'Other';
}
// Status labels use desalmap.com's wording (which is also EMODnet's): Operational, Presumed Online,
// Presumed Offline, Offline (Mothballed), Offline (Decommissioned). Wikipedia also lists plants that are
// being built or planned; desalmap.com has no label for those, so they keep "Under construction" / "Planned".
function normStatus(t, strict = false) {
  const s = clean(t).toLowerCase();
  if (!s) return '';
  if (/decommission|closed|abandon|dismantl|demolish|retired|shut/.test(s)) return 'Offline (Decommissioned)';
  if (/presumed\s*off/.test(s)) return 'Presumed Offline';
  if (/presumed\s*on/.test(s)) return 'Presumed Online';
  if (/non[- ]?operat|not operat|inoperat|off-?line|mothball|idle|standby|suspended|inactive|disused/.test(s)) return 'Offline (Mothballed)';
  if (/commissioning|construct|building/.test(s)) return 'Under construction';
  if (/\bplan(ned|ning)?\b|propos|announc|in development|tender|contracted|pre-?contract|\bbid\b|pre-?bid/.test(s)) return 'Planned';
  if (/operat|active|in service|in use|working|online/.test(s)) return 'Operational';
  return strict ? '' : 'Other';
}
const COUNTRY_ALIAS = {
  usa: 'United States', us: 'United States', 'u.s.': 'United States', 'united states of america': 'United States',
  uk: 'United Kingdom', 'u.k.': 'United Kingdom', 'great britain': 'United Kingdom',
  uae: 'United Arab Emirates', 'russian federation': 'Russia', 'republic of korea': 'South Korea',
  'korea, republic of': 'South Korea', 'czechia': 'Czech Republic', 'türkiye': 'Turkey', turkiye: 'Turkey',
};
function normCountry(c) {
  const s = clean(c).replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (!s) return '';
  return COUNTRY_ALIAS[s.toLowerCase()] || s;
}
let regionNames = null;
function countryFromCode(code) {
  const c = clean(code).toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return '';
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    const n = regionNames.of(c);
    return n && n !== c ? normCountry(n) : '';
  } catch { return ''; }
}

// first non-blank value among candidate property names (case/punctuation-insensitive)
function pickProp(props, names) {
  const flat = {};
  for (const [k, v] of Object.entries(props || {})) flat[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = v;
  for (const n of names) {
    const v = flat[n];
    if (v != null && String(v).trim() !== '') return v;
  }
  return '';
}

// ---------------------------------------------------------------- record builder

function makeRecord(source, f) {
  const lat = isNum(f.lat) ? f.lat : null;
  const lon = isNum(f.lon) ? f.lon : null;
  const ok = lat != null && lon != null && validLatLon(lat, lon);
  return {
    source,
    sourceId: String(f.sourceId ?? ''),
    sourceUrl: f.sourceUrl || '',
    name: clean(f.name),
    city: clean(f.city),
    country: normCountry(f.country),
    lat: ok ? lat : null,
    lon: ok ? lon : null,
    capacity: isNum(f.capacity) && f.capacity > 0 ? f.capacity : null,
    technology: f.technology || '',
    feedwater: f.feedwater || '',
    status: f.status || '',
    operator: clean(f.operator),
    accuracy: ok ? f.accuracy || '' : '',
  };
}
function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }

// ---------------------------------------------------------------- source 1: Wikipedia

function parseCoordsHtml(html) {
  let m = /class="geo"[^>]*>\s*(-?\d+(?:\.\d+)?)\s*;\s*(-?\d+(?:\.\d+)?)/i.exec(html);
  if (m) return [Number(m[1]), Number(m[2])];
  const text = htmlToText(html);
  m = /(\d+(?:\.\d+)?)\s*°\s*([NS])[\s,]+(\d+(?:\.\d+)?)\s*°\s*([EW])/.exec(text);
  if (m) return [(m[2] === 'S' ? -1 : 1) * Number(m[1]), (m[4] === 'W' ? -1 : 1) * Number(m[3])];
  m = /(\d+)°\s*(?:(\d+)[′']\s*)?(?:(\d+(?:\.\d+)?)[″"]\s*)?([NS])[\s,]+(\d+)°\s*(?:(\d+)[′']\s*)?(?:(\d+(?:\.\d+)?)[″"]\s*)?([EW])/.exec(text);
  if (m) {
    const lat = Number(m[1]) + Number(m[2] || 0) / 60 + Number(m[3] || 0) / 3600;
    const lon = Number(m[5]) + Number(m[6] || 0) / 60 + Number(m[7] || 0) / 3600;
    return [(m[4] === 'S' ? -1 : 1) * lat, (m[8] === 'W' ? -1 : 1) * lon];
  }
  return null;
}

// Parses an HTML table into rows of cells, honouring rowspan / colspan.
function parseHtmlTable(tableHtml) {
  const rows = [];
  const pending = [];
  for (const rm of tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = [];
    let col = 0;
    const takePending = () => {
      while (pending[col] && pending[col].left > 0) {
        row[col] = pending[col].cell;
        pending[col].left--;
        col++;
      }
    };
    for (const c of rm[1].matchAll(/<(t[hd])\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)) {
      takePending();
      const rs = Math.max(1, parseInt(/rowspan="?(\d+)/i.exec(c[2])?.[1] || '1', 10));
      const cs = Math.max(1, parseInt(/colspan="?(\d+)/i.exec(c[2])?.[1] || '1', 10));
      const cell = { html: c[3], header: c[1].toLowerCase() === 'th' };
      for (let k = 0; k < cs; k++) {
        row[col] = cell;
        if (rs > 1) pending[col] = { cell, left: rs - 1 };
        col++;
      }
    }
    takePending();
    rows.push(row);
  }
  return rows;
}

function wikiColumns(headerCells) {
  const heads = headerCells.map((c) => htmlToText(c?.html || '').toLowerCase());
  const find = (re) => heads.findIndex((h) => re.test(h));
  return {
    country: find(/country/),
    city: find(/^city|town|location|place/),
    name: find(/^name|plant|facility/),
    capacity: find(/capacity/),
    coords: find(/coord/),
    tech: find(/technolog|process/),
    feed: find(/feed|source water/),
    status: find(/status/),
    operator: find(/operator|owner/),
  };
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Wikipedia coordinates are typed by hand. If a plant is thousands of km from the other plants of its
// country, but flipping the sign of its latitude and/or longitude puts it right next to them, the sign is
// almost certainly wrong. We do not "fix" it (that would be inventing a value): we leave the location blank.
function blankSuspectCoords(records) {
  const byCountry = new Map();
  for (const r of records) {
    if (r.lat == null || !r.country) continue;
    if (!byCountry.has(r.country)) byCountry.set(r.country, []);
    byCountry.get(r.country).push(r);
  }
  for (const [country, list] of byCountry) {
    if (list.length < 4) continue;
    for (const r of list) {
      const others = list.filter((x) => x !== r);
      const med = { lat: median(others.map((o) => o.lat)), lon: median(others.map((o) => o.lon)) };
      if (haversineKm(r, med) < 2500) continue;
      const flips = [[-r.lat, r.lon], [r.lat, -r.lon], [-r.lat, -r.lon]];
      if (flips.some(([la, lo]) => haversineKm({ lat: la, lon: lo }, med) < 800)) {
        warn(`Wikipedia coordinates for "${r.name}" (${country}) look wrong (${r.lat}, ${r.lon}; probably a sign error). Location left blank.`);
        r.lat = null; r.lon = null; r.accuracy = '';
      }
    }
  }
}

async function pullWikipediaLive() {
  const apiUrl = 'https://en.wikipedia.org/w/api.php?action=parse&page=Desalination_by_country&prop=text&format=json&formatversion=2&redirects=1';
  const json = parseJson(await fetchText(apiUrl), 'Wikipedia API');
  const html = json?.parse?.text;
  if (!html) throw new Error('Wikipedia API response has no page text');
  const pageUrl = 'https://en.wikipedia.org/wiki/Desalination_by_country';

  const records = [];
  let tablesUsed = 0;
  const tableRe = /<table\b[^>]*\bclass="[^"]*\bwikitable\b[^"]*"[^>]*>([\s\S]*?)<\/table>/gi;
  for (const tm of html.matchAll(tableRe)) {
    const rows = parseHtmlTable(tm[1]);
    const headerIdx = rows.findIndex((r) => r.length && r.every((c) => c?.header));
    if (headerIdx < 0) continue;
    const cols = wikiColumns(rows[headerIdx]);
    if (cols.name < 0 || (cols.capacity < 0 && cols.coords < 0)) continue;
    tablesUsed++;

    // the heading just above the table tells us whether these are operating plants
    const before = html.slice(0, tm.index);
    const heads = [...before.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)];
    const heading = heads.length ? htmlToText(heads[heads.length - 1][1]) : '';
    const status = normStatus(heading, true);

    for (const row of rows.slice(headerIdx + 1)) {
      if (row.length < 3 || row.every((c) => c?.header)) continue;
      const cell = (i) => (i >= 0 && row[i] ? row[i].html : '');
      const name = htmlToText(cell(cols.name));
      if (!name) continue;
      const coords = cols.coords >= 0 ? parseCoordsHtml(cell(cols.coords)) : null;
      const link = /<a\b(?![^>]*\bclass="new")[^>]*href="(\/wiki\/[^"#?]+)"/i.exec(cell(cols.name));
      const country = htmlToText(cell(cols.country));
      records.push(makeRecord('wikipedia', {
        sourceId: `${country}|${name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        sourceUrl: link ? 'https://en.wikipedia.org' + link[1] : pageUrl,
        name,
        city: htmlToText(cell(cols.city)),
        country,
        lat: coords ? coords[0] : null,
        lon: coords ? coords[1] : null,
        capacity: parseCapacityText(htmlToText(cell(cols.capacity))),
        technology: cols.tech >= 0 ? normTech(htmlToText(cell(cols.tech))) : '',
        feedwater: cols.feed >= 0 ? normFeed(htmlToText(cell(cols.feed))) : '',
        status: cols.status >= 0 ? normStatus(htmlToText(cell(cols.status))) : status,
        operator: cols.operator >= 0 ? htmlToText(cell(cols.operator)) : '',
        accuracy: 'approximate',
      }));
    }
  }
  if (!tablesUsed) throw new Error('no plant tables found on the Wikipedia page (page layout may have changed)');
  log(`  Wikipedia: ${tablesUsed} plant table(s) used`);
  blankSuspectCoords(records);
  return records;
}

// desalmap.com's Wikipedia list (111 plants) is not only the page's main table: it also takes plants from
// three smaller tables and from the text under each country, with locations it looked up itself. To show the
// same plants we use a copy of that list (data/wikipedia-snapshot.csv, from desalmap.com's plants.json,
// pulled by desalmap.com on 2025-12-17). Note: desalmap.com labels every one of these plants
// "Reverse osmosis / Seawater / Operational"; the Wikipedia page does not say that for most of them.
// Set DESAL_WIKI_LIVE=1 to read today's Wikipedia page instead (main table only, about 69 plants).
async function pullWikipedia() {
  if (/^(1|true|yes)$/i.test(process.env.DESAL_WIKI_LIVE || '')) return pullWikipediaLive();
  const file = path.join(HERE, 'data', 'wikipedia-snapshot.csv');
  const rows = parseCsv(await readFile(file, 'utf8'));
  const head = rows[0];
  const pageUrl = 'https://en.wikipedia.org/wiki/Desalination_by_country';
  log('  Wikipedia: using data/wikipedia-snapshot.csv (desalmap.com\'s list; set DESAL_WIKI_LIVE=1 for the live page)');
  return rows.slice(1).map((r) => {
    const o = {};
    head.forEach((h, i) => { o[h] = r[i] ?? ''; });
    return makeRecord('wikipedia', {
      sourceId: `${o.country}|${o.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      sourceUrl: pageUrl,
      name: o.name,
      city: o.city,
      country: o.country,
      lat: o.lat === '' ? null : Number(o.lat),
      lon: o.lon === '' ? null : Number(o.lon),
      capacity: parseNumber(o.capacity_m3_day),
      technology: o.technology,
      feedwater: o.feedwater,
      status: o.status,
      operator: o.operator,
      accuracy: 'approximate',
    });
  });
}

// ---------------------------------------------------------------- source 2: OpenStreetMap (Overpass)

// The public Overpass servers are often overloaded (502 / HTML error pages), so we try several of them, twice.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function osmQuery(bbox) {
  const b = bbox ? `(${bbox.join(',')})` : '';
  return `[out:json][timeout:120];(nwr["man_made"="desalination_plant"]${b};nwr["man_made"="water_works"]["water_works"="desalination"]${b};);out tags center;`;
}

// Runs one Overpass query, trying each server in turn. Returns the parsed JSON or throws.
async function overpassRun(query, rounds) {
  const errors = [];
  for (let round = 1; round <= rounds; round++) {
    if (round > 1) await sleep(RETRY_MS * 20);
    for (const ep of OVERPASS_ENDPOINTS) {
      try {
        const text = await fetchText(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: 'data=' + encodeURIComponent(query),
          timeoutMs: 240000,
          retries: 0,
        });
        const json = parseJson(text, 'Overpass');
        if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error('Overpass remark: ' + json.remark);
        return { json, host: new URL(ep).host };
      } catch (e) {
        errors.push(e.message.slice(0, 260));
      }
    }
  }
  throw new Error(errors.join(' | '));
}

// six world tiles [south, west, north, east], used only if the single worldwide query fails
const OSM_TILES = [
  [0, -180, 90, -30], [-90, -180, 0, -30], [0, -30, 90, 60], [-90, -30, 0, 60], [0, 60, 90, 180], [-90, 60, 0, 180],
];

async function pullOsm() {
  let json;
  try {
    const r = await overpassRun(osmQuery(null), 2);
    json = r.json;
    log(`  Overpass server used: ${r.host} (one worldwide query)`);
  } catch (e) {
    log('  worldwide Overpass query failed (' + e.message.slice(0, 300) + ')');
    log('  trying again in six smaller regions ...');
    const byKey = new Map();
    for (const [i, tile] of OSM_TILES.entries()) {
      const r = await overpassRun(osmQuery(tile), 1).catch((err) => {
        throw new Error(`region ${i + 1}/6 failed: ${err.message}`);
      });
      for (const el of r.json.elements || []) byKey.set(`${el.type}/${el.id}`, el);
      log(`  region ${i + 1}/6 ok (${(r.json.elements || []).length} objects, via ${r.host})`);
      await sleep(RETRY_MS * 2);
    }
    json = { elements: [...byKey.values()] };
  }

  const records = [];
  for (const el of json.elements || []) {
    const tags = el.tags || {};
    const lat = el.type === 'node' ? el.lat : el.center?.lat;
    const lon = el.type === 'node' ? el.lon : el.center?.lon;
    const capTag = /^\s*([\d.,]+)\s*(?:m3\/d|m³\/d|m3\/day|m³\/day|m3 per day)\s*$/i.exec(tags.capacity || '');
    records.push(makeRecord('osm', {
      sourceId: `${el.type}-${el.id}`,
      sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      name: tags.name || tags['name:en'] || tags.official_name || tags.alt_name || '',
      city: tags['addr:city'] || tags['addr:place'] || '',
      country: countryFromCode(tags['addr:country']) || countryFromCode(tags['ISO3166-1:alpha2']) || tags['is_in:country'] || '',
      lat, lon,
      capacity: capTag ? parseNumber(capTag[1]) : null,
      technology: normTech(tags.desalination || tags['water_works:process'] || tags.process || tags.technology || '', true),
      feedwater: normFeed(tags['water_works:source'] || tags['source:water'] || '', true),
      status: '',
      operator: tags.operator || '',
      accuracy: 'exact',
    }));
  }
  return records;
}

// ---------------------------------------------------------------- source 3: EMODnet WFS

async function pullEmodnet() {
  const base = 'https://ows.emodnet-humanactivities.eu/wfs?service=WFS';
  const attempts = [
    `${base}&version=2.0.0&request=GetFeature&typeNames=emodnet:desalination&outputFormat=application/json&srsName=EPSG:4326`,
    `${base}&version=1.1.0&request=GetFeature&typeName=emodnet:desalination&outputFormat=application/json&srsName=EPSG:4326`,
  ];
  let gj;
  const errors = [];
  for (const url of attempts) {
    try {
      gj = parseJson(await fetchText(url, { timeoutMs: 120000 }), 'EMODnet WFS');
      if (!Array.isArray(gj.features)) throw new Error('response has no features array');
      break;
    } catch (e) {
      errors.push(e.message);
      gj = null;
    }
  }
  if (!gj) throw new Error(errors.join(' | '));

  const feats = gj.features;
  const tally = (field) => {
    const t = new Map();
    for (const f of feats) { const v = clean(f.properties?.[field]); t.set(v, (t.get(v) || 0) + 1); }
    return [...t.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([v, n]) => `${v || '(blank)'}: ${n}`).join(' | ');
  };
  if (feats.length) {
    log(`  EMODnet: ${Object.keys(feats[0].properties || {}).length} properties per plant`);
    log('  EMODnet plant_status values -> ' + tally('plant_status'));
    log('  EMODnet technology values   -> ' + tally('technology'));
  }

  const records = [];
  for (const f of feats) {
    const p = f.properties || {};
    let g = f.geometry;
    if (g?.type === 'MultiPoint') g = { type: 'Point', coordinates: g.coordinates[0] };
    const [x, y] = g?.type === 'Point' ? g.coordinates : [null, null];
    const [lat, lon] = x == null ? [null, null] : fixAxis(y, x);
    records.push(makeRecord('emodnet', {
      sourceId: f.id || pickProp(p, ['id', 'gid', 'objectid', 'fid']) || `${records.length}`,
      sourceUrl: 'https://emodnet.ec.europa.eu/geonetwork/srv/api/records/18d9daa1-eee4-4380-a2d0-fd20e4b47081',
      // in this dataset the plant / project name is in the "project" field
      name: pickProp(p, ['project', 'plantname', 'name', 'plant', 'facilityname', 'desalname']),
      city: pickProp(p, ['municipality', 'city', 'town', 'locality', 'location', 'muni']),
      country: pickProp(p, ['country', 'countryname', 'cntry', 'cntryname']),
      lat, lon,
      // assumed to be m3/day (the unit used by the GWI DesalData source); check the property list printed above
      capacity: parseNumber(pickProp(p, ['capacity', 'capacitym3d', 'capacitym3day', 'dailycapacity', 'plantcapacity', 'capm3d', 'capm3day'])),
      technology: normTech(pickProp(p, ['technology', 'tech', 'process', 'processtype', 'desaltechnology'])),
      feedwater: normFeed(pickProp(p, ['feedwater', 'feedwatertype', 'feed', 'sourcewater', 'source'])),
      status: normStatus(pickProp(p, ['status', 'plantstatus', 'operationalstatus'])),
      operator: pickProp(p, ['operator', 'plantowner', 'owner', 'operatorname', 'holdingcompany']),
      accuracy: 'municipality', // EMODnet gives the centroid of the municipality, not the plant itself
    }));
  }
  if (ALL_EMODNET) {
    const plants = collapseUnits(records);
    log(`  EMODnet: ${records.length} rows collapsed into ${plants.length} plants (units / phases of one plant listed separately)`);
    return plants;
  }
  const plants = onePerLocation(records);
  log(`  EMODnet: ${records.length} rows -> ${plants.length} plants, one per location like desalmap.com (set DESAL_ALL_EMODNET=1 to keep every plant)`);
  return plants;
}

// desalmap.com keeps one EMODnet plant per location: EMODnet puts every plant on its municipality's centre
// point, and desalmap.com shows only the first plant listed at each point (943 points when we checked).
// We do the same by default so the counts match. Rows without a location are kept.
function onePerLocation(records) {
  const seen = new Set();
  return records.filter((r) => {
    if (r.lat == null) return true;
    const k = `${r.lat.toFixed(4)},${r.lon.toFixed(4)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// EMODnet lists the units or phases of one plant as separate rows (for example Yenikapi WWTP appears 5 times).
// Rows with the same name, city and country become one plant:
//   - capacity: if every unit gives the same number it is kept once (a repeated row, not extra capacity);
//     if the numbers differ, they are added up (separate units of one plant).
//   - status: the most active status among the units (one running unit means the plant is running).
//   - other fields: from the biggest unit, or the first unit that has a value.
// Rows without a name are never collapsed.
const STATUS_RANK = ['Operational', 'Presumed Online', 'Under construction', 'Planned', 'Presumed Offline',
  'Offline (Mothballed)', 'Offline (Decommissioned)', 'Other', ''];
const unitKey = (r) => [r.name, r.city, r.country]
  .map((v) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
  .join('|');

function combineUnits(units) {
  if (units.length === 1) return units[0];
  // stable id: the unit with the smallest source id, so daily runs keep the same row id
  const sorted = [...units].sort((a, b) => a.sourceId.localeCompare(b.sourceId, 'en', { numeric: true }));
  const caps = units.map((u) => u.capacity).filter((c) => c != null);
  let capacity = null;
  if (caps.length) capacity = caps.every((c) => c === caps[0]) ? caps[0] : caps.reduce((a, b) => a + b, 0);
  const bySize = [...sorted].sort((a, b) => (b.capacity ?? -1) - (a.capacity ?? -1));
  const pick = (field) => (bySize.find((u) => u[field] !== '' && u[field] != null) || {})[field] ?? '';
  const status = [...units].map((u) => u.status)
    .sort((a, b) => rankOf(a) - rankOf(b))[0] || '';
  const located = bySize.find((u) => u.lat != null);
  return {
    ...sorted[0],
    capacity,
    technology: pick('technology'),
    feedwater: pick('feedwater'),
    operator: pick('operator'),
    status,
    lat: located ? located.lat : null,
    lon: located ? located.lon : null,
    accuracy: located ? located.accuracy : '',
  };
}
function rankOf(status) {
  const i = STATUS_RANK.indexOf(status);
  return i < 0 ? STATUS_RANK.length : i;
}

function collapseUnits(records) {
  const groups = new Map();
  const out = [];
  for (const r of records) {
    if (!r.name) { out.push(r); continue; }
    const k = unitKey(r);
    if (!groups.has(k)) { groups.set(k, []); out.push(k); }
    groups.get(k).push(r);
  }
  return out.map((x) => (typeof x === 'string' ? combineUnits(groups.get(x)) : x));
}

// ---------------------------------------------------------------- source 4: Geoscience Australia

const GA_BASES = [
  'https://services.ga.gov.au/gis/services/Desalination_Plants/MapServer/WFSServer',
  'http://services.ga.gov.au/gis/services/Desalination_Plants/MapServer/WFSServer',
];
const GA_REST = [
  'https://services.ga.gov.au/gis/rest/services/Desalination_Plants/MapServer',
  'http://services.ga.gov.au/gis/rest/services/Desalination_Plants/MapServer',
];

function gaRecords(features, label) {
  const out = [];
  for (const f of features) {
    const p = f.properties || {};
    let g = f.geometry;
    if (g?.type === 'MultiPoint') g = { type: 'Point', coordinates: g.coordinates[0] };
    if (g?.type !== 'Point') continue;
    const [lat, lon] = fixAxis(g.coordinates[1], g.coordinates[0]);
    const capKey = Object.keys(p).find((k) => /m3|cubic/i.test(k) && parseNumber(p[k]) != null);
    out.push(makeRecord('ga', {
      sourceId: `${label}-${f.id ?? pickProp(p, ['objectid', 'fid', 'id']) ?? out.length}`,
      sourceUrl: 'https://ecat.ga.gov.au/geonetwork/srv/api/records/2bc566d4-a3c3-b77e-e053-12a3070a8226',
      name: pickProp(p, ['name', 'plantname', 'desalinationplant', 'featurename', 'facilityname', 'title', 'label']),
      city: pickProp(p, ['suburb', 'city', 'locality', 'town', 'place']),
      country: 'Australia',
      lat, lon,
      capacity: capKey ? parseNumber(p[capKey]) : null,
      technology: normTech(pickProp(p, ['technology', 'process', 'type'])),
      feedwater: normFeed(pickProp(p, ['feedwater', 'feed', 'sourcewater'])),
      status: normStatus(pickProp(p, ['status'])),
      operator: pickProp(p, ['operator', 'owner']),
      accuracy: 'exact',
    }));
  }
  return out;
}

async function gaViaWfs() {
  const errors = [];
  for (const base of GA_BASES) {
    try {
      const caps = await fetchText(`${base}?service=WFS&request=GetCapabilities`, { timeoutMs: 60000 });
      const names = [...caps.matchAll(/<(?:\w+:)?FeatureType\b[\s\S]*?<(?:\w+:)?Name>([^<]+)</gi)].map((m) => m[1].trim());
      if (!names.length) throw new Error('GetCapabilities lists no feature types');
      const records = [];
      for (const tn of names) {
        const url = `${base}?service=WFS&version=2.0.0&request=GetFeature&typeNames=${encodeURIComponent(tn)}&outputFormat=GEOJSON&srsName=EPSG:4326`;
        const gj = parseJson(await fetchText(url, { timeoutMs: 60000 }), 'GA WFS');
        records.push(...gaRecords(gj.features || [], tn));
      }
      return records;
    } catch (e) {
      errors.push(e.message);
    }
  }
  throw new Error(errors.join(' | '));
}

async function gaViaRest() {
  const errors = [];
  for (const base of GA_REST) {
    try {
      const info = parseJson(await fetchText(`${base}?f=json`, { timeoutMs: 60000 }), 'GA REST');
      const layers = (info.layers || []).map((l) => l.id);
      if (!layers.length) throw new Error('REST service lists no layers');
      const records = [];
      for (const id of layers) {
        const url = `${base}/${id}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`;
        const gj = parseJson(await fetchText(url, { timeoutMs: 60000 }), 'GA REST query');
        records.push(...gaRecords(gj.features || [], `layer${id}`));
      }
      return records;
    } catch (e) {
      errors.push(e.message);
    }
  }
  throw new Error(errors.join(' | '));
}

async function pullGa() {
  try {
    const r = await gaViaWfs();
    log('  Geoscience Australia: used the WFS');
    return r;
  } catch (e) {
    log('  Geoscience Australia WFS failed (' + e.message.slice(0, 200) + '); trying the REST service');
    const r = await gaViaRest();
    log('  Geoscience Australia: used the REST service');
    return r;
  }
}

// ---------------------------------------------------------------- merging / de-duplication

const STOP = new Set([
  'desalination', 'desalinisation', 'desalinization', 'desalting', 'desal', 'plant', 'plants', 'station', 'facility',
  'works', 'water', 'treatment', 'seawater', 'swro', 'ro', 'reverse', 'osmosis', 'power', 'and', 'the', 'of', 'de',
  'la', 'el', 'al', 'project', 'complex', 'phase', 'sea', 'for', 'unit', 'units',
]);
function nameTokens(name) {
  const t = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter((w) => w && !STOP.has(w));
  return new Set(t);
}
const tokenKey = (set) => [...set].sort().join(' ');
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}
function haversineKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function sameFacility(a, b) {
  const hasA = a._key !== '', hasB = b._key !== '';
  const haveCoords = a.lat != null && b.lat != null;
  const d = haveCoords ? haversineKm(a, b) : null;
  const muni = a.accuracy === 'municipality' || b.accuracy === 'municipality';

  if (a.source === b.source) {
    // only OpenStreetMap maps one facility as several objects; every other source lists each plant once
    return a.source === 'osm' && hasA && a._key === b._key && d != null && d <= 2;
  }
  if (hasA && hasB && a._key === b._key) {
    if (d == null) return !a.country || !b.country || a.country === b.country;
    return d <= (muni ? 60 : 30);
  }
  if (d == null) return false;
  if (!hasA || !hasB) {
    // an unnamed OpenStreetMap object right next to a named plant
    return d <= 1 && (a.source === 'osm' || b.source === 'osm') && (hasA || hasB);
  }
  const similar = jaccard(a._tokens, b._tokens) >= 0.6 || isSubset(a._tokens, b._tokens);
  return similar && d <= (muni ? 25 : 3);
}

// "Carlsbad" vs "Claude Bud Lewis Carlsbad": every word of the shorter name appears in the longer one
function isSubset(a, b) {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  if (!small.size) return false;
  for (const t of small) if (!big.has(t)) return false;
  return [...small].some((t) => t.length >= 4);
}

function mergeRecords(allRecords) {
  const recs = [...allRecords].sort((x, y) => MERGE_ORDER.indexOf(x.source) - MERGE_ORDER.indexOf(y.source));
  for (const r of recs) {
    r._tokens = nameTokens(r.name);
    r._key = tokenKey(r._tokens);
  }
  const clusters = [];
  const grid = new Map();   // "lat:lon" 1-degree cell -> [{rec, ci}]
  const byKey = new Map();  // name key -> [{rec, ci}]
  const cellOf = (lat, lon) => `${Math.floor(lat)}:${Math.floor(lon)}`;

  for (const r of recs) {
    const cand = new Map();
    if (r.lat != null) {
      const la = Math.floor(r.lat), lo = Math.floor(r.lon);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const e of grid.get(`${la + i}:${lo + j}`) || []) cand.set(e.rec, e);
      }
    }
    if (r._key) for (const e of byKey.get(r._key) || []) cand.set(e.rec, e);

    let best = -1, bestScore = Infinity;
    for (const e of cand.values()) {
      const cl = clusters[e.ci];
      if (r.source !== 'osm' && cl.sources.has(r.source)) continue;
      if (!sameFacility(r, e.rec)) continue;
      const d = r.lat != null && e.rec.lat != null ? haversineKm(r, e.rec) : 1000;
      const score = (r._key && r._key === e.rec._key ? 0 : 10000) + d;
      if (score < bestScore) { bestScore = score; best = e.ci; }
    }
    let ci = best;
    if (ci < 0) { ci = clusters.length; clusters.push({ members: [], sources: new Set() }); }
    clusters[ci].members.push(r);
    clusters[ci].sources.add(r.source);
    const entry = { rec: r, ci };
    if (r.lat != null) {
      const c = cellOf(r.lat, r.lon);
      if (!grid.has(c)) grid.set(c, []);
      grid.get(c).push(entry);
    }
    if (r._key) {
      if (!byKey.has(r._key)) byKey.set(r._key, []);
      byKey.get(r._key).push(entry);
    }
  }
  return clusters;
}

function firstOf(members, order, field) {
  for (const s of order) {
    for (const m of members) if (m.source === s && m[field] !== '' && m[field] != null) return m[field];
  }
  return '';
}

function clusterToRow(cluster) {
  const ms = cluster.members;
  const nameOrder = ['wikipedia', 'ga', 'emodnet', 'osm'];
  const coordOrder = ['osm', 'ga', 'wikipedia', 'emodnet'];
  const capOrder = ['wikipedia', 'emodnet', 'ga', 'osm'];
  const attrOrder = ['emodnet', 'ga', 'wikipedia', 'osm'];
  const geoOrder = ['wikipedia', 'emodnet', 'ga', 'osm'];

  const coordRec = coordOrder.map((s) => {
    const withCoords = ms.filter((m) => m.source === s && m.lat != null);
    return withCoords.find((m) => m.name) || withCoords[0];
  }).find(Boolean);
  const present = DISPLAY_ORDER.filter((s) => cluster.sources.has(s));
  const idRec = ['wikipedia', 'ga', 'emodnet', 'osm'].map((s) => ms.find((m) => m.source === s)).find(Boolean);
  const cap = firstOf(ms, capOrder, 'capacity');

  return {
    id: `${idRec.source}-${idRec.sourceId}`,
    name: firstOf(ms, nameOrder, 'name'),
    city: firstOf(ms, geoOrder, 'city'),
    country: firstOf(ms, geoOrder, 'country'),
    lat: coordRec ? coordRec.lat.toFixed(5) : '',
    lon: coordRec ? coordRec.lon.toFixed(5) : '',
    capacity_m3_day: cap === '' ? '' : String(Math.round(cap * 100) / 100),
    technology: firstOf(ms, attrOrder, 'technology'),
    feedwater: firstOf(ms, attrOrder, 'feedwater'),
    status: firstOf(ms, attrOrder, 'status'),
    operator: firstOf(ms, attrOrder, 'operator'),
    source: present.map((s) => SOURCE_LABEL[s]).join('; '),
    source_url: present.map((s) => ms.find((m) => m.source === s && m.sourceUrl)?.sourceUrl || '').join('; '),
    location_accuracy: coordRec ? coordRec.accuracy : '',
    updated: TODAY,
  };
}

// ---------------------------------------------------------------- CSV

function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function parseCsv(text) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
async function readPrevious() {
  try {
    const rows = parseCsv(await readFile(OUT_FILE, 'utf8'));
    if (rows.length < 2) return new Map();
    const head = rows[0];
    const map = new Map();
    for (const r of rows.slice(1)) {
      const o = {};
      head.forEach((h, i) => { o[h] = r[i] ?? ''; });
      if (o.id) map.set(o.id, o);
    }
    return map;
  } catch {
    return new Map();
  }
}

// ---------------------------------------------------------------- main

async function runSource(key, fn) {
  const t0 = Date.now();
  log(`Pulling ${SOURCE_LABEL[key]} ...`);
  try {
    const records = await fn();
    const withCoords = records.filter((r) => r.lat != null).length;
    log(`  ${records.length} records (${withCoords} with coordinates) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return { key, ok: true, records, withCoords };
  } catch (e) {
    warn(`${SOURCE_LABEL[key]} failed and was skipped: ${e.message}`);
    return { key, ok: false, records: [], withCoords: 0, error: e.message };
  }
}

async function main() {
  const results = [];
  // sequential on purpose: polite to the public servers and keeps the log readable
  results.push(await runSource('wikipedia', pullWikipedia));
  results.push(await runSource('osm', pullOsm));
  results.push(await runSource('emodnet', pullEmodnet));
  results.push(await runSource('ga', pullGa));

  const okSources = results.filter((r) => r.ok);
  if (!okSources.length) {
    console.error('ERROR: every source failed; nothing written.');
    process.exit(1);
  }

  const all = results.flatMap((r) => r.records);
  const clusters = mergeRecords(all);
  let rows = clusters.map(clusterToRow);
  const dropped = rows.filter((r) => !r.name && !r.lat).length;
  rows = rows.filter((r) => r.name || r.lat);

  // A source that failed today would make its plants vanish. Keep the rows that came only from that source
  // in the previous CSV (rows merged with other sources are rebuilt from the sources that did answer).
  const prevRows = await readPrevious();
  const have = new Set(rows.map((r) => r.id));
  for (const r of results.filter((x) => !x.ok)) {
    const label = SOURCE_LABEL[r.key];
    let kept = 0;
    for (const p of prevRows.values()) {
      if (p.source === label && !have.has(p.id)) {
        // older files used other words (Operating, Idle, Multi-stage flash ...): bring them to today's labels
        p.status = normStatus(p.status, true) || p.status;
        p.technology = normTech(p.technology, true) || p.technology;
        p.feedwater = normFeed(p.feedwater, true) || p.feedwater;
        rows.push(p); have.add(p.id); kept++;
      }
    }
    if (kept) {
      r.carried = kept;
      log(`Kept ${kept} rows from the previous CSV for ${label} (it failed this run).`);
    }
  }

  rows.sort((a, b) => (Number(b.capacity_m3_day || 0) - Number(a.capacity_m3_day || 0)) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  // keep `updated` unchanged for rows whose data did not change, so daily commits only show real changes
  const prev = await readPrevious();
  for (const r of rows) {
    const p = prev.get(r.id);
    if (p && COLUMNS.every((c) => c === 'updated' || (p[c] ?? '') === (r[c] ?? ''))) r.updated = p.updated || r.updated;
  }

  // ---- summary
  const multi = clusters.filter((c) => c.sources.size > 1).length;
  log('\n================ Summary ================');
  log('Source                                  fetched  with coords  status');
  for (const r of results) {
    log(`${SOURCE_LABEL[r.key].padEnd(38)} ${String(r.records.length).padStart(8)} ${String(r.withCoords).padStart(12)}  ${r.ok ? 'ok' : 'FAILED'}`);
  }
  log(`Raw records: ${all.length}`);
  log(`Merged plants: ${rows.length}   (${all.length - clusters.length} duplicate records merged; ${multi} plants found in 2+ sources; ${dropped} dropped for having no name and no location)`);
  const unnamed = rows.filter((r) => !r.name).length;
  const noCountry = rows.filter((r) => !r.country).length;
  log(`Rows without a name: ${unnamed}.  Rows without a country: ${noCountry}.`);
  const byStatus = new Map();
  for (const r of rows) byStatus.set(r.status || '(blank)', (byStatus.get(r.status || '(blank)') || 0) + 1);
  log('Rows by status: ' + [...byStatus.entries()].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(', '));
  const diff = rows.length - DESALMAP_TOTAL;
  log(`\ndesalmap.com showed about ${DESALMAP_TOTAL} plants; this run has ${rows.length} (${diff >= 0 ? '+' : ''}${diff}).`);
  log('Why the totals can differ:');
  log(' - desalmap.com may use different filters, a different merge, or an older data pull (we cannot see its pipeline).');
  log(ALL_EMODNET
    ? ' - DESAL_ALL_EMODNET=1 keeps every EMODnet plant; desalmap.com keeps only one per location (943 when we checked).'
    : ' - EMODnet: one plant per location, the same rule desalmap.com uses (943 when we checked).')
  log(' - Wikipedia: we use desalmap.com\'s own list of 111 plants (data/wikipedia-snapshot.csv) unless DESAL_WIKI_LIVE=1.')
  log(' - desalmap.com used different OpenStreetMap queries (31 plants when we checked).')
  log(' - Our merge keeps plants that only one source lists (for example OpenStreetMap-only or EMODnet-only plants).');
  log(' - Plants that several sources list under different names or far-apart coordinates stay as separate rows.');
  for (const r of results) {
    if (r.ok) continue;
    log(` - ${SOURCE_LABEL[r.key]} FAILED this run.` + (r.carried
      ? ` ${r.carried} rows that came only from it were kept from the previous CSV; plants it shared with other sources may be missing its details.`
      : ' Its plants are missing from this run.'));
  }

  // ---- safety check, then write
  if (prev.size >= 100 && rows.length < prev.size * 0.5 && !process.env.DESAL_FORCE) {
    console.error(`\nERROR: new total (${rows.length}) is less than half of the existing file (${prev.size}). Keeping the old CSV. Set DESAL_FORCE=1 to overwrite anyway.`);
    process.exit(1);
  }
  await mkdir(DATA_DIR, { recursive: true });
  const csv = [COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => csvEscape(r[c])).join(','))].join('\n') + '\n';
  await writeFile(OUT_FILE, csv, 'utf8');
  log(`\nWrote ${rows.length} rows to ${OUT_FILE}`);
}

main().catch((e) => {
  console.error('ERROR:', e);
  process.exit(1);
});
