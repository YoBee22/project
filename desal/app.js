/* app.js - sidebar (search, filters, list), clustered map and plant details.
   Needs Leaflet + Supercluster (loaded in index.html) and desal-lib.js. */
(function () {
  'use strict';
  var D = window.DesalLib;
  var PAGE = 150; // list cards rendered per batch

  var state = {
    plants: [], byId: {}, layouts: [],
    filters: { q: '', technology: '', feedwater: '', status: '', source: '' },
    filtered: [], rendered: 0, selectedId: null
  };
  var map, cluster, ring, markers = {};
  var $ = function (id) { return document.getElementById(id); };

  // ---- small DOM helper (text is always set with textContent, never innerHTML) ----
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'class') n.className = props[k];
      else if (k === 'text') n.textContent = props[k];
      else n.setAttribute(k, props[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function link(url, text) {
    var safe = D.safeUrl(url);
    if (!safe) return el('span', { text: text });
    return el('a', { href: safe, target: '_blank', rel: 'noopener noreferrer', text: text });
  }

  // ---- start up ------------------------------------------------------------------
  function loadText(url, optional) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) { if (optional) return ''; throw new Error(url + ' -> HTTP ' + r.status); }
      return r.text();
    });
  }

  function init() {
    if (typeof L === 'undefined') {
      showListMessage('The map library (Leaflet) did not load. Check your internet connection and reload.');
      return;
    }
    initMap();
    loadText('data/desal-plants.csv').then(function (text) {
      state.plants = D.toPlants(D.rowsToObjects(D.parseCsv(text)));
      state.plants.forEach(function (p) { state.byId[p.id] = p; });
      return loadText('data/plant-layouts.csv', true).catch(function () { return ''; });
    }).then(function (layoutText) {
      state.layouts = D.toLayouts(D.rowsToObjects(D.parseCsv(layoutText)));
      buildFilters();
      buildMarkers();
      bindEvents();
      applyFilters({ fit: false });
      restoreFromHash();
    }).catch(function (e) {
      var local = location.protocol === 'file:';
      showListMessage('Could not load the data (' + e.message + ').' + (local
        ? ' Browsers block this when the page is opened as a file. Run "python3 -m http.server" in the desal folder and open http://localhost:8000.'
        : ' Run "node pull-desal.mjs" to create data/desal-plants.csv.'));
    });
  }

  function initMap() {
    // Same start view and clustering as desalmap.com (MapLibre: center [0, 20], zoom 1.6, cluster radius 45,
    // cluster max zoom 8). MapLibre's zoom is one less than Leaflet's, so zoom 1.6 there is 2.6 here.
    map = L.map('map', { worldCopyJump: true, minZoom: 1, zoomSnap: 0.1, zoomControl: true }).setView([20, 0], 2.6);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(map);
    cluster = makeClusterLayer();
    map.on('click', function () { /* clicking empty map keeps the panel open */ });

    var legend = $('legend');
    legend.appendChild(el('div', { class: 'legend-title', text: 'CAPACITY (M³/DAY)' }));
    D.BINS.forEach(function (b) {
      var dot = el('span', { class: 'dot' });
      dot.style.background = b.color;
      legend.appendChild(el('div', { class: 'legend-row' }, [dot, el('span', { text: b.label })]));
    });
  }

  // ---- clustering (Supercluster, the same library MapLibre and desalmap.com use) ---------------
  // Offers the few calls the rest of this file needs: clearLayers, addLayers, hasLayer, zoomToShowLayer.
  function makeClusterLayer() {
    var group = L.layerGroup().addTo(map);
    var shown = [];      // plant markers currently in the index
    var index = null;
    var CLUSTER_MAX_ZOOM = 8; // MapLibre zoom; plants are never clustered above it

    // Leaflet zoom -> the zoom Supercluster gets in desalmap.com's map (checked: desalmap.com's start view
    // clusters at 0, which gives its 747 / 208 / 46 / 21 ... groups)
    function scZoom() { return Math.floor(map.getZoom()) - 2; }
    function clusterIcon(n) {
      var size = n < 10 ? 30 : n < 100 ? 36 : n < 500 ? 44 : 54;
      return L.divIcon({ html: '<span>' + n + '</span>', className: 'dcluster', iconSize: L.point(size, size) });
    }
    function draw() {
      group.clearLayers();
      if (!index) return;
      var z = Math.max(0, Math.min(scZoom(), CLUSTER_MAX_ZOOM + 1));
      index.getClusters([-180, -85, 180, 85], z).forEach(function (f) {
        var c = f.geometry.coordinates;
        if (f.properties.cluster) {
          var m = L.marker([c[1], c[0]], { icon: clusterIcon(f.properties.point_count) });
          m.on('click', function () {
            var to = Math.min(index.getClusterExpansionZoom(f.properties.cluster_id), CLUSTER_MAX_ZOOM + 1);
            map.setView([c[1], c[0]], to + 2);
          });
          group.addLayer(m);
        } else {
          group.addLayer(shown[f.properties.i]);
        }
      });
    }
    map.on('zoomend', draw);

    return {
      clearLayers: function () { shown = []; index = null; group.clearLayers(); },
      addLayers: function (layers) {
        shown = layers;
        index = new Supercluster({ radius: 45, maxZoom: CLUSTER_MAX_ZOOM, extent: 512 });
        index.load(layers.map(function (m, i) {
          var ll = m.getLatLng();
          return { type: 'Feature', properties: { i: i }, geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] } };
        }));
        draw();
      },
      hasLayer: function (m) { return shown.indexOf(m) >= 0; },
      zoomToShowLayer: function (m, cb) { map.setView(m.getLatLng(), CLUSTER_MAX_ZOOM + 3); if (cb) cb(); }
    };
  }

  // ---- filters --------------------------------------------------------------------
  var FILTER_FIELDS = [
    { id: 'f-technology', key: 'technology' }, { id: 'f-feedwater', key: 'feedwater' },
    { id: 'f-status', key: 'status' }, { id: 'f-source', key: 'source' }
  ];
  function buildFilters() {
    FILTER_FIELDS.forEach(function (f) {
      var sel = $(f.id);
      var opts = D.uniqueValues(state.plants, f.key);
      // same order as desalmap.com: A to Z, but Reverse osmosis first in Technology
      if (f.key === 'technology') opts.sort(function (a, b) { return (b.value === 'Reverse osmosis') - (a.value === 'Reverse osmosis'); });
      opts.forEach(function (o) {
        sel.appendChild(el('option', { value: o.value, text: o.value }));
      });
    });
  }

  function bindEvents() {
    var t;
    $('search').addEventListener('input', function (e) {
      clearTimeout(t);
      t = setTimeout(function () { state.filters.q = e.target.value; applyFilters({ fit: true }); }, 200);
    });
    FILTER_FIELDS.forEach(function (f) {
      $(f.id).addEventListener('change', function (e) { state.filters[f.key] = e.target.value; applyFilters({ fit: true }); });
    });
    $('list').addEventListener('scroll', function () {
      var l = $('list');
      if (l.scrollTop + l.clientHeight > l.scrollHeight - 500) renderMore();
    });
    $('list').addEventListener('click', function (e) {
      var card = e.target.closest('.card');
      if (card) select(card.getAttribute('data-id'), { zoom: true });
    });
    $('list').addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('card')) {
        e.preventDefault();
        select(e.target.getAttribute('data-id'), { zoom: true });
      }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDetail(); });
    window.addEventListener('hashchange', restoreFromHash);
  }

  // ---- markers -----------------------------------------------------------------------
  function buildMarkers() {
    state.plants.forEach(function (p) {
      if (p.lat == null) return;
      var bin = D.capacityBin(p.capacity);
      var m = L.circleMarker([p.lat, p.lon], {
        radius: 6, color: '#101418', weight: 1, fillColor: bin.color, fillOpacity: 0.92
      });
      m.on('click', function () { select(p.id, { scroll: true }); });
      m.bindTooltip(p.name || 'Unnamed plant', { direction: 'top' });
      markers[p.id] = m;
    });
  }

  // ---- apply filters: list, count and map stay in sync ---------------------------------
  function applyFilters(opts) {
    state.filtered = D.filterPlants(state.plants, state.filters);
    $('count').textContent = state.filtered.length.toLocaleString('en-US') + ' results';

    cluster.clearLayers();
    var layers = [], pts = [];
    state.filtered.forEach(function (p) {
      if (markers[p.id]) { layers.push(markers[p.id]); pts.push([p.lat, p.lon]); }
    });
    cluster.addLayers(layers);

    $('list').innerHTML = '';
    $('list').scrollTop = 0;
    state.rendered = 0;
    if (!state.plants.length) {
      showListMessage('No plant data yet. Run "node pull-desal.mjs" in the desal folder, then reload this page.');
    } else if (!state.filtered.length) {
      showListMessage('No plants match these filters.');
    } else {
      renderMore();
    }

    if (state.selectedId && !state.filtered.some(function (p) { return p.id === state.selectedId; })) closeDetail();

    var active = state.filters.q || state.filters.technology || state.filters.feedwater || state.filters.status || state.filters.source;
    if (opts && opts.fit) {
      if (active && pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 8 });
      else if (!active) map.setView([20, 0], 2.6);
    }
  }

  // ---- list ------------------------------------------------------------------------------
  function showListMessage(text) {
    var list = $('list');
    list.innerHTML = '';
    list.appendChild(el('div', { class: 'empty', text: text }));
  }

  function renderMore() {
    var list = $('list');
    var end = Math.min(state.rendered + PAGE, state.filtered.length);
    var frag = document.createDocumentFragment();
    for (var i = state.rendered; i < end; i++) frag.appendChild(buildCard(state.filtered[i]));
    list.appendChild(frag);
    state.rendered = end;
  }

  function buildCard(p) {
    var meta = [p.technology, p.feedwater, p.sources[0] || ''].filter(Boolean).join(' · ');
    var place = [p.city, p.country].filter(Boolean).join(' · ');
    var card = el('div', { class: 'card' + (p.id === state.selectedId ? ' selected' : ''), 'data-id': p.id, role: 'button', tabindex: '0' }, [
      el('div', { class: 'card-top' }, [
        el('div', { class: 'card-name', text: p.name || 'Unnamed plant' }),
        el('div', { class: 'card-cap', text: p.capacity == null ? '' : D.formatCapacity(p.capacity) })
      ]),
      el('div', { class: 'card-place', text: place || ' ' }),
      el('div', { class: 'card-meta', text: meta || ' ' })
    ]);
    return card;
  }

  // ---- selection and details -----------------------------------------------------------------
  function select(id, opts) {
    var p = state.byId[id];
    if (!p) return;
    opts = opts || {};
    state.selectedId = id;
    try { history.replaceState(null, '', '#id=' + encodeURIComponent(id)); } catch (e) { /* ignore */ }

    // highlight the card (render more of the list first if the card is not drawn yet)
    var idx = state.filtered.findIndex(function (x) { return x.id === id; });
    if (idx >= 0) while (state.rendered <= idx && state.rendered < state.filtered.length) renderMore();
    var prev = document.querySelector('.card.selected');
    if (prev) prev.classList.remove('selected');
    var card = $('list').querySelector('.card[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (card) {
      card.classList.add('selected');
      if (opts.scroll) card.scrollIntoView({ block: 'nearest' });
    }

    // map
    if (ring) { map.removeLayer(ring); ring = null; }
    if (p.lat != null) {
      ring = L.circleMarker([p.lat, p.lon], { radius: 13, color: '#ffffff', weight: 2, fill: false, interactive: false }).addTo(map);
      if (opts.zoom) {
        var m = markers[id];
        if (m && cluster.hasLayer(m)) cluster.zoomToShowLayer(m, function () { map.panTo([p.lat, p.lon]); });
        else map.setView([p.lat, p.lon], Math.max(map.getZoom(), 9));
      }
    }
    showDetail(p);
  }

  function row(label, value) {
    if (value == null || value === '') return null;
    var v = typeof value === 'string' ? el('dd', { text: value }) : el('dd', {}, [value]);
    return [el('dt', { text: label }), v];
  }

  function showDetail(p) {
    var box = $('detail');
    box.innerHTML = '';
    var close = el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: '×' });
    close.addEventListener('click', closeDetail);
    box.appendChild(close);
    box.appendChild(el('h2', { text: p.name || 'Unnamed plant' }));
    var place = [p.city, p.country].filter(Boolean).join(', ');
    if (place) box.appendChild(el('div', { class: 'detail-place', text: place }));
    box.appendChild(el('div', { class: 'detail-cap', text: D.formatCapacity(p.capacity) }));

    var dl = el('dl');
    var coordText = p.lat == null ? '' : p.lat.toFixed(4) + ', ' + p.lon.toFixed(4);
    var accuracy = { exact: 'exact', approximate: 'approximate', municipality: 'municipality centre (not the plant itself)' }[p.accuracy] || p.accuracy;
    var srcWrap = el('span');
    p.sourceLinks.forEach(function (s, i) {
      if (i) srcWrap.appendChild(document.createTextNode(' · '));
      srcWrap.appendChild(link(s.url, s.label));
    });
    [row('Technology', p.technology), row('Feedwater', p.feedwater), row('Status', p.status), row('Operator', p.operator),
      row('Coordinates', coordText), row('Location accuracy', p.lat == null ? '' : accuracy),
      row('Sources', p.sourceLinks.length ? srcWrap : ''), row('Last changed', p.updated)
    ].forEach(function (r) { if (r) r.forEach(function (n) { dl.appendChild(n); }); });
    box.appendChild(dl);

    // layout and imagery links
    box.appendChild(el('h3', { text: 'Layouts and imagery' }));
    var ul = el('ul');
    var layouts = D.layoutsFor(p, state.layouts);
    layouts.forEach(function (l) {
      var li = el('li');
      li.appendChild(link(l.url, l.title || l.type));
      var sub = [l.type, l.source].filter(Boolean).join(' · ');
      if (sub) li.appendChild(el('div', { class: 'sub', text: sub }));
      ul.appendChild(li);
    });
    if (p.lat != null) {
      var osm = 'https://www.openstreetmap.org/?mlat=' + p.lat + '&mlon=' + p.lon + '#map=16/' + p.lat + '/' + p.lon;
      var sat = 'https://www.google.com/maps/@' + p.lat + ',' + p.lon + ',17z/data=!3m1!1e3';
      ul.appendChild(el('li', {}, [link(osm, 'View location on OpenStreetMap')]));
      ul.appendChild(el('li', {}, [link(sat, 'Satellite view (Google Maps)')]));
    }
    if (!layouts.length) ul.appendChild(el('li', { class: 'sub', text: 'No plant-specific layout links yet. Add rows to data/plant-layouts.csv.' }));
    box.appendChild(ul);
    box.hidden = false;
  }

  function closeDetail() {
    state.selectedId = null;
    $('detail').hidden = true;
    if (ring) { map.removeLayer(ring); ring = null; }
    var prev = document.querySelector('.card.selected');
    if (prev) prev.classList.remove('selected');
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
  }

  function restoreFromHash() {
    var m = /^#id=(.+)$/.exec(location.hash);
    if (!m) return;
    var id = decodeURIComponent(m[1]);
    if (state.byId[id] && id !== state.selectedId) select(id, { zoom: true, scroll: true });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
