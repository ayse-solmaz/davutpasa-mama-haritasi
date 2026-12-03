{
  'use strict';

    const ICONS = { 'kedi': '🐱', 'köpek': '🐶', 'kuş': '🐦' };
  const TYPES = Object.keys(ICONS);
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Küçük yardımcılar: bildirim ve onay ----------
  let toastTimer = null;
  function toast(msg, ms = 3500) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  function ask(text, yes = 'Evet') {
    const d = $('#ask');
    $('#ask-text').textContent = text; $('#ask-yes').textContent = yes;
    return new Promise((res) => {
      const done = (v) => { d.close(); $('#ask-form').onsubmit = null; $('#ask-no').onclick = null; res(v); };
      $('#ask-form').onsubmit = (e) => { e.preventDefault(); done(true); };
      $('#ask-no').onclick = () => done(false);
      d.oncancel = () => done(false);
      d.showModal();
    });
  }

  // ---------- Harita ----------
  const feats = (window.CAMPUS && window.CAMPUS.features) || [];
  const BOUNDS = L.latLngBounds([[41.0169831, 28.8823592], [41.0340183, 28.901064]]);
  const map = L.map('map', { maxZoom: 20, minZoom: 13, zoomSnap: 0.5 });
  map.createPane('base').style.zIndex = 200;
  map.createPane('swipePane').style.zIndex = 250;
  const ATTR_OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> katkıcıları';
  const ATTR_SAT = 'Uydu © Esri, Maxar, Earthstar Geographics';
  const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const SAT_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const tiles = (url, attribution, pane = 'base') => L.tileLayer(url, { pane, maxZoom: 20, maxNativeZoom: 19, attribution });
  const osmImg = tiles(OSM_URL, ATTR_OSM);
  const satImg = tiles(SAT_URL, ATTR_SAT);

  // Sade görünüm: OSM vektör verisinden kendi çizimimiz
  const AREA = {
    green: { color: '#9cc98a', weight: 0, fillColor: '#cfe8c0', fillOpacity: 1 },
    sport: { color: '#6fb59a', weight: 1, fillColor: '#b8e0cf', fillOpacity: 1 },
    parking: { color: '#c9c3b6', weight: 1, fillColor: '#ecebe6', fillOpacity: 1 },
    water: { color: '#7fb6d6', weight: 1, fillColor: '#bfe0f0', fillOpacity: 1 },
  };
  const ROAD_W = { primary: 7, secondary: 6, tertiary: 5, residential: 4, service: 3, unclassified: 4 };
  const plain = L.layerGroup([
    L.rectangle(BOUNDS.pad(0.3), { pane: 'base', stroke: false, fillColor: '#f4f1ea', fillOpacity: 1, interactive: false }),
    L.geoJSON(feats.filter((f) => AREA[f.properties.kind] && f.geometry.type !== 'Point' && f.geometry.type !== 'LineString'), {
      pane: 'base', interactive: false, style: (f) => AREA[f.properties.kind],
    }),
    L.geoJSON(feats.filter((f) => f.properties.kind === 'road'), {
      pane: 'base', interactive: false,
      style: (f) => {
        const w = ROAD_W[f.properties.highway];
        return w ? { color: '#ffffff', weight: w, opacity: 1 } : { color: '#b58b6a', weight: 1.5, dashArray: '3 4', opacity: 0.9 };
      },
    }),
  ]);
  osmImg.addTo(map);
  L.control.layers({ 'OpenStreetMap': osmImg, 'Uydu': satImg, 'Sade': plain }, null, { position: 'topright' }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);

  const boundary = feats.find((f) => f.properties.osm === 'way/666081501');
  if (boundary) L.geoJSON(boundary, { style: { color: '#d9480f', weight: 3, fill: false, dashArray: '6 6' }, interactive: false }).addTo(map);
  map.fitBounds(BOUNDS.pad(-0.08));

  const buildingStyle = { color: '#9c6b30', weight: 1, fillColor: '#f2d9b6', fillOpacity: 0.55 };
  const buildingLayer = L.geoJSON(feats.filter((f) => f.properties.kind === 'building' && f.geometry.type !== 'Point'), {
    style: buildingStyle,
    onEachFeature: (f, layer) => {
      const p = f.properties;
      layer.bindPopup(`<b>${esc(p.name || 'İsimsiz bina')}</b>${p['building:levels'] ? `<br>${esc(p['building:levels'])} kat` : ''}`);
    },
  }).addTo(map);
  const named = [];
  buildingLayer.eachLayer((l) => { if (l.feature.properties.name) named.push(l); });
  named.sort((a, b) => a.feature.properties.name.localeCompare(b.feature.properties.name, 'tr'));

  const labelLayer = L.layerGroup(named.map((l) => L.tooltip({ permanent: true, direction: 'center', className: 'bld-label' })
    .setLatLng(l.getBounds().getCenter()).setContent(esc(l.feature.properties.name))));
  function syncLabels() {
    const show = map.getZoom() >= 18 && $('#outline-toggle').checked;
    if (show && !map.hasLayer(labelLayer)) labelLayer.addTo(map);
    if (!show && map.hasLayer(labelLayer)) map.removeLayer(labelLayer);
  }
  map.on('zoomend', syncLabels);

  // ---------- Yürüyüş yol ağı ----------
  const NO_WALK = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'construction', 'proposed']);
  const nodes = [], adj = [], index = new Map();
  const dist = (a, b) => {
    const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r);
    return Math.hypot(dLat, dLng) * 6371000;
  };
  const nodeId = (lng, lat) => {
    const k = `${lng.toFixed(6)},${lat.toFixed(6)}`;
    let id = index.get(k);
    if (id === undefined) { id = nodes.length; nodes.push([lat, lng]); adj.push([]); index.set(k, id); }
    return id;
  };
  for (const f of feats) {
    if (f.properties.kind !== 'road' || NO_WALK.has(f.properties.highway) || f.geometry.type !== 'LineString') continue;
    const cs = f.geometry.coordinates;
    for (let i = 0; i < cs.length - 1; i++) {
      const a = nodeId(cs[i][0], cs[i][1]), b = nodeId(cs[i + 1][0], cs[i + 1][1]);
      const w = dist(nodes[a], nodes[b]);
      adj[a].push([b, w]); adj[b].push([a, w]);
    }
  }
  function nearestNode(ll) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < nodes.length; i++) { const d = dist(nodes[i], ll); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  function shortestPath(s, t) {
    const d = new Float64Array(nodes.length).fill(Infinity), prev = new Int32Array(nodes.length).fill(-1);
    const h = [[0, s]]; d[s] = 0;
    const up = (i) => { while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } };
    const down = (i) => { for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) return; [h[m], h[i]] = [h[i], h[m]]; i = m; } };
    while (h.length) {
      const top = h[0], last = h.pop(); if (h.length) { h[0] = last; down(0); }
      const [du, u] = top;
      if (u === t) break;
      if (du > d[u]) continue;
      for (const [v, w] of adj[u]) if (du + w < d[v]) { d[v] = du + w; prev[v] = u; h.push([d[v], v]); up(h.length - 1); }
    }
    if (!isFinite(d[t])) return null;
    const path = []; for (let u = t; u !== -1; u = prev[u]) path.push(nodes[u]);
    return { path: path.reverse(), meters: d[t] };
  }

  // ---------- Veri: yayındaki liste (points.json) + yöneticinin taslağı ----------
  // Ziyaretçiler points.json'u görür. Yönetici modunda (#yonetici) yapılan değişiklikler
  // bu tarayıcıda taslak olarak tutulur; "JSON'u kopyala" ile alınıp points.json'a konur.
  let points = [], published = [], canWrite = false;
  const ADMIN_KEY = 'ytu-mama-yonetici';
  const DRAFT_KEY = 'ytu-mama-taslak-v1';
  const clean = (p) => ({
    name: String(p.name || '').slice(0, 80),
    type: Array.isArray(p.type) ? p.type.filter((t) => TYPES.includes(t)) : [],
    water: !!p.water,
    note: String(p.note || '').slice(0, 300),
    lat: Number(p.lat), lng: Number(p.lng),
    createdAt: String(p.createdAt || new Date().toISOString()),
  });
  const withId = (p) => ({ id: typeof p.id === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(p.id) ? p.id : newId(), ...clean(p) });
  const valid = (p) => p.name && isFinite(p.lat) && isFinite(p.lng) && BOUNDS.pad(0.3).contains([p.lat, p.lng]);
  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* depolama yok */ } },
  };
  function setSync(msg, cls = '') { const s = $('#sync'); s.textContent = msg; s.className = 'sync ' + cls; }
  const sameAsPublished = () => JSON.stringify(points) === JSON.stringify(published);
  function updateSync() {
    if (!canWrite) { setSync(`${points.length} yemek noktası`, 'ok'); return; }
    if (sameAsPublished()) setSync(`Yönetici modu · ${points.length} nokta · yayındaki listeyle aynı`, 'ok');
    else setSync(`Yönetici modu · taslakta yayında olmayan değişiklikler var. "JSON'u kopyala" ile alıp points.json dosyasına koyun.`, 'warn');
  }
  function saveDraft() { store.set(DRAFT_KEY, sameAsPublished() ? null : JSON.stringify(points)); updateSync(); }

  async function writePoint(p) {
    const body = { id: p.id, ...clean(p) };
    const i = points.findIndex((x) => x.id === p.id);
    if (i >= 0) points[i] = body; else points.push(body);
    saveDraft(); render(); return true;
  }
  async function deletePoint(id) { points = points.filter((x) => x.id !== id); saveDraft(); render(); }
  function applyWriteMode() {
    document.body.classList.toggle('admin', canWrite);
    $('#btn-add').hidden = !canWrite;
    $('#admin-tools').hidden = !canWrite;
    $('#btn-admin').textContent = canWrite ? 'Yönetici modundan çık' : 'Yönetici modu';
    if (canWrite) {
      let draft = null;
      try { draft = JSON.parse(store.get(DRAFT_KEY) || 'null'); } catch { draft = null; }
      points = Array.isArray(draft) ? draft.map(withId).filter(valid) : published.map((p) => ({ ...p }));
    } else points = published.map((p) => ({ ...p }));
    updateSync(); render();
  }
  $('#btn-admin').onclick = () => { canWrite = !canWrite; store.set(ADMIN_KEY, canWrite ? '1' : null); applyWriteMode(); };
  $('#btn-reset').onclick = async () => {
    if (!(await ask('Taslaktaki değişiklikler silinip yayındaki liste geri yüklensin mi?', 'Geri yükle'))) return;
    store.set(DRAFT_KEY, null); applyWriteMode(); toast('Yayındaki liste geri yüklendi.');
  };

  async function connect() {
    canWrite = location.hash === '#yonetici' || store.get(ADMIN_KEY) === '1';
    if (location.hash === '#yonetici') store.set(ADMIN_KEY, '1');
    try {
      const r = await fetch('points.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      const arr = await r.json();
      published = (Array.isArray(arr) ? arr : []).map(withId).filter(valid);
    } catch {
      published = [];
      setSync('Nokta listesi yüklenemedi. Sayfayı yenileyin.', 'warn');
    }
    applyWriteMode();
    if (pendingHash) { const id = pendingHash; pendingHash = null; focusPoint(id); }
  }

  // ---------- Noktalar: harita ve liste ----------
  const pointLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const markers = new Map();
  let me = null, meMarker = null, selected = null, pendingHash = null;

  const filters = () => [...document.querySelectorAll('.filters input')].filter((i) => i.checked).map((i) => i.dataset.f);
  const visible = (p) => { const f = filters(); return !p.type.length || p.type.some((t) => f.includes(t)); };
  const emoji = (p) => (p.type.length ? p.type.map((t) => ICONS[t]).join('') : '🍽️');
  const fmt = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);
  const walkMin = (m) => Math.max(1, Math.round(m / 75));
  const icon = (p) => L.divIcon({
    className: '', iconSize: [34, 34], iconAnchor: [4, 34], popupAnchor: [13, -32],
    html: `<div class="paw${selected === p.id ? ' sel' : ''}"><span>${p.type.length === 1 ? ICONS[p.type[0]] : '🐾'}</span></div>`,
  });
  const popupHtml = (p) => `<b>${esc(p.name)}</b><br>${emoji(p)}${p.water ? ' 💧 su var' : ''}`
    + (p.note ? `<br><small>${esc(p.note)}</small>` : '')
    + `<div class="pop-actions"><button data-act="route" data-id="${esc(p.id)}">Yol tarifi</button>`
    + `<button data-act="link" data-id="${esc(p.id)}">Bağlantı</button>`
    + (canWrite ? `<button data-act="edit" data-id="${esc(p.id)}">Düzenle</button><button data-act="del" data-id="${esc(p.id)}">Sil</button>` : '')
    + '</div>';

  function render() {
    pointLayer.clearLayers(); markers.clear();
    const list = $('#point-list'); list.innerHTML = '';
    const rows = points.filter(visible).map((p) => ({ p, d: me ? dist(me, [p.lat, p.lng]) : null }));
    if (me) rows.sort((a, b) => a.d - b.d); else rows.sort((a, b) => a.p.name.localeCompare(b.p.name, 'tr'));
    for (const { p, d } of rows) {
      const m = L.marker([p.lat, p.lng], { icon: icon(p), draggable: canWrite, title: p.name }).bindPopup(() => popupHtml(p)).addTo(pointLayer);
      m.on('dragend', () => { const ll = m.getLatLng(); writePoint({ ...p, lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }); });
      markers.set(p.id, m);
      const li = document.createElement('li');
      li.innerHTML = `<div class="t">${emoji(p)} ${esc(p.name)}</div><div class="m">${p.water ? '💧 su var' : ''}${p.water && d != null ? ' · ' : ''}${d != null ? `kuş uçuşu ${fmt(d)}` : ''}</div>${p.note ? `<div class="m">${esc(p.note)}</div>` : ''}`;
      li.onclick = () => focusPoint(p.id);
      list.appendChild(li);
    }
    $('#empty').hidden = points.length > 0;
    $('#empty').innerHTML = canWrite ? "Henüz nokta yok. <b>＋ Nokta ekle</b>'ye basıp haritada mama kabının olduğu yere tıklayın." : 'Henüz nokta eklenmemiş.';
  }

  function focusPoint(id) {
    const p = points.find((x) => x.id === id);
    if (!p) return;
    selected = id; render();
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 18));
    markers.get(id)?.openPopup();
  }

  map.on('popupopen', (e) => {
    e.popup.getElement().querySelectorAll('button[data-act]').forEach((b) => {
      b.onclick = async () => {
        const p = points.find((x) => x.id === b.dataset.id); if (!p) return;
        const act = b.dataset.act;
        if (act === 'route') route(p);
        if (act === 'edit') openForm(p);
        if (act === 'link') { location.hash = 'p-' + p.id; toast('Bağlantı adres çubuğunda; paylaşmak için oradan kopyalayın.'); }
        if (act === 'del' && await ask(`"${p.name}" noktası taslaktan silinsin mi?`, 'Sil')) { map.closePopup(); deletePoint(p.id); }
      };
    });
  });

  // ---------- Mod: nokta ekleme / başlangıç seçme ----------
  let mode = null, pending = null, editing = null, routeAfterStart = null;
  function setMode(m, hint) {
    mode = m;
    $('#btn-add').textContent = m === 'add' ? 'İptal' : '＋ Nokta ekle';
    $('#btn-add').classList.toggle('active', m === 'add');
    $('#mode-hint').hidden = !m; $('#mode-hint').textContent = hint || '';
    map.getContainer().classList.toggle('adding', !!m);
  }
  $('#btn-add').onclick = () => (mode === 'add' ? setMode(null) : setMode('add', 'Haritada mama kabının olduğu yere tıklayın. Yakınlaştırırsanız daha isabetli olur.'));
  map.on('click', (e) => {
    if (mode === 'add') { pending = e.latlng; setMode(null); openForm(null); }
    else if (mode === 'start') { setMode(null); setStart([e.latlng.lat, e.latlng.lng], 'Seçtiğiniz yer'); if (routeAfterStart) { const p = routeAfterStart; routeAfterStart = null; route(p); } }
  });

  const dlg = $('#dlg'), form = $('#point-form');
  function openForm(p) {
    editing = p; form.reset();
    $('#dlg-title').textContent = p ? 'Noktayı düzenle' : 'Yeni yemek noktası';
    form.name.placeholder = 'ör. Kütüphane arkası, bankın yanı';
    if (p) {
      form.name.value = p.name; form.note.value = p.note; form.water.checked = p.water;
      form.querySelectorAll('[name=type]').forEach((c) => { c.checked = p.type.includes(c.value); });
    } else {
      const near = nearestBuildingName(pending);
      if (near) form.name.placeholder = `ör. ${near} yanı`;
    }
    dlg.showModal(); form.name.focus();
  }
  $('#dlg-cancel').onclick = () => { dlg.close(); pending = null; editing = null; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = {
      name: form.name.value.trim(),
      type: [...form.querySelectorAll('[name=type]:checked')].map((c) => c.value),
      water: form.water.checked,
      note: form.note.value.trim(),
    };
    if (!data.name) return;
    dlg.close();
    let p;
    if (editing) p = { ...editing, ...data };
    else if (pending) p = { id: newId(), ...data, lat: +pending.lat.toFixed(6), lng: +pending.lng.toFixed(6), createdAt: new Date().toISOString() };
    pending = null; editing = null;
    if (p && await writePoint(p)) { selected = p.id; render(); toast("Taslağa kaydedildi. Yayına almak için JSON'u kopyalayıp points.json dosyasına koyun.", 6000); }
  };

  function nearestBuildingName(ll) {
    if (!ll) return null;
    let best = null, bd = 120;
    for (const l of named) { const c = l.getBounds().getCenter(); const d = dist([c.lat, c.lng], [ll.lat, ll.lng]); if (d < bd) { bd = d; best = l.feature.properties.name; } }
    return best;
  }

  // ---------- Başlangıç noktası ve yol tarifi ----------
  const fromSel = $('#from');
  for (const [i, l] of named.entries()) {
    const o = document.createElement('option'); o.value = String(i); o.textContent = l.feature.properties.name; fromSel.appendChild(o);
  }
  fromSel.onchange = () => {
    if (fromSel.value === '') { setMode('start', 'Haritada bulunduğunuz yere tıklayın.'); return; }
    const c = named[+fromSel.value].getBounds().getCenter();
    setStart([c.lat, c.lng], named[+fromSel.value].feature.properties.name);
  };
  function setStart(ll, label) {
    me = ll;
    const ic = L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [22, 22] });
    if (!meMarker) meMarker = L.marker(me, { icon: ic, zIndexOffset: 1000 }).addTo(map);
    meMarker.setLatLng(me).bindTooltip(`Başlangıç: ${esc(label)}`);
    render();
  }
  $('#btn-locate').onclick = () => {
    if (!navigator.geolocation) return toast('Tarayıcınız konum paylaşmayı desteklemiyor.');
    navigator.geolocation.getCurrentPosition((pos) => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      setStart(ll, 'Konumunuz'); fromSel.value = '';
      map.setView(ll, Math.max(map.getZoom(), 17));
      if (!BOUNDS.pad(0.3).contains(ll)) toast('Kampüsün dışındasınız; yol tarifi kampüs içindeki yollarla hesaplanır.', 5000);
    }, () => toast('Konum alınamadı. Tarayıcı izinlerini kontrol edin ya da "Neredesiniz?" listesinden seçin.', 5000), { enableHighAccuracy: true, timeout: 10000 });
  };
  function needStart(p) {
    routeAfterStart = p;
    setMode('start', 'Önce bulunduğunuz yeri seçin: haritaya tıklayın ya da "Neredesiniz?" listesinden bir bina seçin.');
    // Konum izni açıksa onu kullan (çoğu gömülü görünümde kapalıdır)
    try {
      navigator.geolocation?.getCurrentPosition((pos) => {
        if (mode !== 'start') return;
        const ll = [pos.coords.latitude, pos.coords.longitude];
        setMode(null); setStart(ll, 'Konumunuz'); routeAfterStart = null; route(p);
      }, () => {}, { timeout: 8000 });
    } catch { /* izin yok */ }
  }
  function routeTo(p) {
    if (!me) return needStart(p);
    routeLayer.clearLayers();
    const goal = [p.lat, p.lng];
    const s = nearestNode(me), t = nearestNode(goal);
    const r = s >= 0 && t >= 0 ? shortestPath(s, t) : null;
    const line = r ? [me, ...r.path, goal] : [me, goal];
    const meters = r ? r.meters + dist(me, nodes[s]) + dist(goal, nodes[t]) : dist(me, goal);
    L.polyline(line, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(routeLayer);
    L.polyline(line, { color: '#d9480f', weight: 5, interactive: false }).addTo(routeLayer);
    map.fitBounds(L.latLngBounds(line), { padding: [60, 60] });
    L.popup().setLatLng(goal).setContent(`<b>${esc(p.name)}</b><br>Yürüyüş: <b>${fmt(meters)}</b> · yaklaşık ${walkMin(meters)} dk`
      + `<br><a href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=walking" target="_blank" rel="noopener">Google Haritalar'da aç</a>`).openOn(map);
  }
  $('#btn-nearest').onclick = () => {
    const pts = points.filter(visible);
    if (!pts.length) return toast('Henüz yemek noktası yok.');
    if (!me) return needStart({ __nearest: true });
    goNearest();
  };
  function goNearest() {
    const pts = points.filter(visible); if (!pts.length) return;
    const p = pts.reduce((a, b) => (dist(me, [a.lat, a.lng]) <= dist(me, [b.lat, b.lng]) ? a : b));
    selected = p.id; render(); route(p);
  }
  // "En yakın nokta" başlangıç seçimini bekliyorsa seçimden sonra en yakını bul
  function route(p) { return p && p.__nearest ? (me ? goNearest() : needStart(p)) : routeTo(p); }
  document.querySelectorAll('.filters input').forEach((i) => { i.onchange = render; });

  // ---------- Yedekle / içe aktar ----------
  $('#btn-export').onclick = async () => {
    const data = JSON.stringify(points, null, 2);
    try { await navigator.clipboard.writeText(data); toast(`${points.length} nokta JSON olarak kopyalandı.`); }
    catch { toast('Kopyalanamadı: tarayıcı panoya yazmaya izin vermedi. "points.json indir"i deneyin.'); }
  };
  $('#btn-download').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(points, null, 2)], { type: 'application/json' }));
    a.download = 'points.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#file-import').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    let arr;
    try { arr = JSON.parse(await f.text()); if (!Array.isArray(arr)) throw 0; } catch { return toast('Dosya okunamadı (JSON listesi bekleniyor).'); }
    const ids = new Set(points.map((p) => p.id));
    let n = 0;
    for (const raw of arr) {
      const p = { id: typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(raw.id) ? raw.id : newId(), ...clean(raw) };
      if (!valid(p) || ids.has(p.id)) continue;
      if (!(await writePoint(p))) break;
      ids.add(p.id); n++;
    }
    toast(`${n} nokta eklendi.`);
  };

  // ---------- Binalar sekmesi ----------
  const norm = (s) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
  function renderBuildings() {
    const q = norm($('#search').value.trim());
    const ul = $('#building-list'); ul.innerHTML = '';
    for (const l of named) {
      const p = l.feature.properties;
      if (q && !norm(p.name + ' ' + (p['name:en'] || '')).includes(q)) continue;
      const li = document.createElement('li');
      li.innerHTML = `<div class="t">${esc(p.name)}</div>${p['building:levels'] ? `<div class="m">${esc(p['building:levels'])} kat</div>` : ''}`;
      li.onclick = () => {
        map.fitBounds(l.getBounds(), { maxZoom: 19, padding: [40, 40] });
        l.setStyle({ fillColor: '#d9480f', fillOpacity: 0.6 });
        setTimeout(() => l.setStyle(buildingStyle), 2500);
        l.openPopup();
      };
      ul.appendChild(li);
    }
  }
  $('#search').oninput = renderBuildings;

  // ---------- Sekmeler ----------
  document.querySelectorAll('.tab').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('.tabpane').forEach((x) => x.classList.toggle('active', x.id === 'tab-' + b.dataset.tab));
    };
  });

  // ---------- Kaydırmalı karşılaştırma ----------
  const swipeSat = tiles(SAT_URL, ATTR_SAT, 'swipePane');
  const swipeOsm = tiles(OSM_URL, ATTR_OSM);
  const divider = L.DomUtil.create('div', '', map.getContainer()); divider.id = 'map-divider'; divider.hidden = true;
  const swipe = $('#swipe');
  let prevBase = null;
  function clipSwipe() {
    if (!map.hasLayer(swipeSat)) return;
    const nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(map.getSize());
    const x = map.getSize().x * swipe.value / 100;
    map.getPane('swipePane').style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${nw.x + x}px)`;
    divider.style.left = `${x - 1}px`;
  }
  $('#swipe-toggle').onchange = (e) => {
    const on = e.target.checked;
    swipe.hidden = !on; divider.hidden = !on;
    if (on) {
      prevBase = [osmImg, satImg, plain].find((l) => map.hasLayer(l));
      if (prevBase) map.removeLayer(prevBase);
      swipeOsm.addTo(map); swipeSat.addTo(map); clipSwipe();
    } else {
      map.removeLayer(swipeOsm); map.removeLayer(swipeSat);
      (prevBase || osmImg).addTo(map);
    }
  };
  swipe.oninput = clipSwipe;
  map.on('move zoom resize', clipSwipe);
  $('#outline-toggle').onchange = (e) => {
    if (e.target.checked) buildingLayer.addTo(map); else map.removeLayer(buildingLayer);
    syncLabels();
  };

  // ---------- Başlat ----------
  function readHash() { const m = location.hash.match(/^#p-([A-Za-z0-9_-]+)$/); return m ? m[1] : null; }
  pendingHash = readHash();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#yonetici' && !canWrite) { canWrite = true; store.set(ADMIN_KEY, '1'); applyWriteMode(); return; }
    const id = readHash(); if (id) focusPoint(id);
  });
  render(); renderBuildings(); syncLabels();
  connect();
}
