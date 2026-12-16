/* desal-lib.js - pure helpers (no DOM, no map). Used by app.js in the browser and by tests in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DesalLib = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- CSV -------------------------------------------------------------
  function parseCsv(text) {
    var rows = [], row = [], f = '', q = false, i, c;
    text = String(text || '').replace(/^﻿/, '');
    for (i = 0; i < text.length; i++) {
      c = text[i];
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

  function rowsToObjects(rows) {
    if (!rows.length) return [];
    var head = rows[0].map(function (h) { return h.trim(); });
    return rows.slice(1).map(function (r) {
      var o = {};
      head.forEach(function (h, i) { o[h] = r[i] == null ? '' : r[i]; });
      return o;
    });
  }

  // ---- text helpers ------------------------------------------------------
  function normText(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function safeUrl(u) {
    u = String(u || '').trim();
    return /^https?:\/\//i.test(u) ? u : '';
  }
  function num(v) {
    if (v === '' || v == null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  // ---- plants --------------------------------------------------------------
  function toPlants(objects) {
    return objects.map(function (o, idx) {
      var sources = o.source ? o.source.split(/;\s*/).filter(Boolean) : [];
      var urls = o.source_url ? o.source_url.split(/;\s*/) : [];
      var p = {
        id: o.id || 'row-' + idx,
        name: o.name || '',
        city: o.city || '',
        country: o.country || '',
        lat: num(o.lat),
        lon: num(o.lon),
        capacity: num(o.capacity_m3_day),
        technology: o.technology || '',
        feedwater: o.feedwater || '',
        status: o.status || '',
        operator: o.operator || '',
        sources: sources,
        sourceLinks: sources.map(function (s, i) { return { label: s, url: safeUrl(urls[i]) }; }),
        accuracy: o.location_accuracy || '',
        updated: o.updated || ''
      };
      if (p.lat == null || p.lon == null) { p.lat = null; p.lon = null; }
      p.hay = normText([p.name, p.city, p.country, p.operator, p.technology, p.feedwater, p.status].join(' '));
      return p;
    });
  }

  function compareByCapacity(a, b) {
    var ca = a.capacity == null ? -1 : a.capacity, cb = b.capacity == null ? -1 : b.capacity;
    if (cb !== ca) return cb - ca;
    return (a.name || '~').localeCompare(b.name || '~');
  }

  // ---- capacity colour bins (same ranges as the screenshot legend) --------------
  var BINS = [
    { key: 'gt500k', label: '> 500k', color: '#f08a3c', min: 500000 },
    { key: '200k', label: '200k - 500k', color: '#e5c13a', min: 200000 },
    { key: '50k', label: '50k - 200k', color: '#4cb86b', min: 50000 },
    { key: 'lt50k', label: '< 50k', color: '#5b8def', min: 0 },
    { key: 'unknown', label: 'Unknown', color: '#8b93a1', min: null }
  ];
  function capacityBin(cap) {
    if (cap == null) return BINS[4];
    if (cap > 500000) return BINS[0];
    if (cap >= 200000) return BINS[1];
    if (cap >= 50000) return BINS[2];
    return BINS[3];
  }
  function formatCapacity(cap) {
    return cap == null ? 'Capacity unknown' : Math.round(cap).toLocaleString('en-US') + ' m³/day';
  }

  // ---- filters ---------------------------------------------------------------
  function matchesFilters(p, f) {
    if (f.technology && p.technology !== f.technology) return false;
    if (f.feedwater && p.feedwater !== f.feedwater) return false;
    if (f.status && p.status !== f.status) return false;
    if (f.source && p.sources.indexOf(f.source) < 0) return false;
    if (f.q) {
      var toks = normText(f.q).split(' ').filter(Boolean);
      for (var i = 0; i < toks.length; i++) if (p.hay.indexOf(toks[i]) < 0) return false;
    }
    return true;
  }
  function filterPlants(plants, f) {
    return plants.filter(function (p) { return matchesFilters(p, f); }).sort(compareByCapacity);
  }
  function uniqueValues(plants, field) {
    var set = {};
    plants.forEach(function (p) {
      var vals = field === 'source' ? p.sources : [p[field]];
      vals.forEach(function (v) { if (v) set[v] = (set[v] || 0) + 1; });
    });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b); }).map(function (v) { return { value: v, count: set[v] }; });
  }

  // ---- layouts -------------------------------------------------------------------
  function toLayouts(objects) {
    return objects.map(function (o) {
      return {
        match: normText(o.match), plant: o.plant || '', type: o.type || '', title: o.title || '',
        url: safeUrl(o.url), source: o.source || ''
      };
    }).filter(function (l) { return l.match && l.url; });
  }
  function layoutsFor(plant, layouts) {
    var name = normText(plant.name);
    if (!name) return [];
    return layouts.filter(function (l) { return name.indexOf(l.match) >= 0; });
  }

  return {
    parseCsv: parseCsv, rowsToObjects: rowsToObjects, toPlants: toPlants, toLayouts: toLayouts,
    layoutsFor: layoutsFor, filterPlants: filterPlants, matchesFilters: matchesFilters,
    uniqueValues: uniqueValues, capacityBin: capacityBin, formatCapacity: formatCapacity,
    compareByCapacity: compareByCapacity, normText: normText, safeUrl: safeUrl, BINS: BINS
  };
});
