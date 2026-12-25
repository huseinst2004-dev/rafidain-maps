// خرائط الرافدين — الواجهة
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('rafidain.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('rafidain.' + k, JSON.stringify(v)),
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- الخريطة والطبقات ----------
const view = store.get('view', { c: [33.2, 44.0], z: 6 });
const map = L.map('map', { minZoom: 3, maxZoom: 19, zoomControl: false, attributionControl: true }).setView(view.c, view.z);
L.control.zoom({ position: 'topleft', zoomInTitle: 'تقريب', zoomOutTitle: 'تبعيد' }).addTo(map);
L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
map.attributionControl.setPrefix(false);

const localTiles = name => L.tileLayer(`/tiles/${name}/{z}/{x}/{y}.png`, { minZoom: 3, maxZoom: 19, maxNativeZoom: 18, keepBuffer: 3 });
const online = {
  sat: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 19, maxNativeZoom: 18, attribution: 'صور: Esri World Imagery' }),
  osm: () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: 19, attribution: '© OpenStreetMap' }),
};
let baseName = store.get('base', 'charts'), baseLayer = null;
function setBase(name) {
  if (baseLayer) map.removeLayer(baseLayer);
  baseName = name; store.set('base', name);
  baseLayer = (online[name] ? online[name]() : localTiles(name.replace(/^p:/, ''))).addTo(map);
  baseLayer.bringToBack();
  $$('.base button').forEach(b => b.classList.toggle('on', b.dataset.base === name));
  $$('#productList li').forEach(li => li.classList.toggle('on', li.dataset.base === name));
  updateProduct();
}
$$('.base button').forEach(b => b.onclick = () => setBase(b.dataset.base));

// مقارنة مع صور حديثة فوق الخريطة
let overlay = null;
function updateOverlay() {
  const on = $('#overlayOn').checked, op = $('#overlayOpacity').value / 100;
  if (on && !overlay) overlay = online.sat().addTo(map);
  if (!on && overlay) { map.removeLayer(overlay); overlay = null; }
  if (overlay) overlay.setOpacity(op);
}
$('#overlayOn').onchange = updateOverlay;
$('#overlayOpacity').oninput = updateOverlay;

// قائمة المنتجات وحدود التغطية
let products = [], coverGroup = L.layerGroup();
fetch('/api/products').then(r => r.json()).then(list => {
  products = list;
  const ul = $('#productList');
  ul.innerHTML = `<li data-base="charts"><div class="t"><b>تلقائي — كل الخرائط العسكرية</b></div><small>يتغيّر المقياس مع التقريب</small></li>` +
    `<li data-base="imagery"><div class="t"><b>تلقائي — الصور الجوية</b></div><small>صور 1 م و5 م، وتحتها الخرائط</small></li>` +
    list.map(p => `<li data-base="p:${p.key}"><div class="t"><b>${esc(p.name)}</b><span>${esc(p.scale)}</span></div>
      <small>${p.count > 100 ? p.count + ' إطار' : p.count + ' جزء'} · دقة ${p.r < 10 ? p.r.toFixed(1) : Math.round(p.r)} م/بكسل</small></li>`).join('');
  ul.querySelectorAll('li').forEach(li => li.onclick = () => {
    setBase(li.dataset.base);
    const p = products.find(p => 'p:' + p.key === li.dataset.base);
    if (p) {
      const b = p.bounds, z = Math.max(3, Math.min(18, Math.round(Math.log2(156543 * 0.84 / p.r))));
      const center = map.getCenter(), inside = center.lng > b[0] && center.lng < b[2] && center.lat > b[1] && center.lat < b[3];
      if (inside) map.setZoom(Math.max(z - 1, Math.min(map.getZoom(), z + 2)));
      else map.fitBounds([[b[1], b[0]], [b[3], b[2]]]);
    }
  });
  const colors = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#46f0f0', '#f032e6', '#bcf60c', '#fabebe', '#008080'];
  list.forEach((p, i) => {
    const b = p.bounds;
    L.rectangle([[b[1], b[0]], [b[3], b[2]]], { color: colors[i % colors.length], weight: 2, fill: false, dashArray: '6 4' })
      .bindTooltip(`${p.name} (${p.scale})`, { sticky: true, className: 'lbl', direction: 'top' }).addTo(coverGroup);
  });
  setBase(baseName);
});
$('#coverOn').onchange = e => e.target.checked ? coverGroup.addTo(map) : map.removeLayer(coverGroup);

// شبكة الإحداثيات
const gridGroup = L.layerGroup();
function drawGrid() {
  gridGroup.clearLayers();
  if (!$('#gridOn').checked) return;
  const z = map.getZoom(), step = z < 6 ? 5 : z < 8 ? 1 : z < 10 ? 0.5 : z < 12 ? 0.1 : z < 14 ? 0.05 : 0.01;
  const b = map.getBounds().pad(0.1), dec = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const style = { color: '#123', weight: 1, opacity: 0.55, interactive: false };
  for (let x = Math.floor(b.getWest() / step) * step; x <= b.getEast(); x += step) {
    gridGroup.addLayer(L.polyline([[b.getSouth(), x], [b.getNorth(), x]], style));
    gridGroup.addLayer(L.marker([map.getBounds().getNorth(), x], { interactive: false,
      icon: L.divIcon({ className: 'gridlbl', html: x.toFixed(dec) + '°', iconSize: null, iconAnchor: [-3, -3] }) }));
  }
  for (let y = Math.floor(b.getSouth() / step) * step; y <= b.getNorth(); y += step) {
    gridGroup.addLayer(L.polyline([[y, b.getWest()], [y, b.getEast()]], style));
    gridGroup.addLayer(L.marker([y, map.getBounds().getWest()], { interactive: false,
      icon: L.divIcon({ className: 'gridlbl', html: y.toFixed(dec) + '°', iconSize: null, iconAnchor: [-3, 14] }) }));
  }
}
gridGroup.addTo(map);
$('#gridOn').onchange = drawGrid;

// ---------- شريط الحالة ----------
function showCoords(ll) {
  $('#sLatLng').textContent = `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`;
  $('#sDMS').textContent = GEO.fmtDMS(ll);
  $('#sMGRS').textContent = 'MGRS ' + GEO.toMGRS(ll.lat, ll.lng);
}
let prodTimer = null, lastPt = null;
function updateProduct(ll) {
  if (ll) lastPt = ll;
  const pt = lastPt || map.getCenter();
  $('#sZoom').textContent = 'التقريب ' + map.getZoom();
  if (online[baseName]) { $('#sProduct').textContent = baseName === 'sat' ? 'صور أقمار حديثة (إنترنت)' : 'خريطة الشوارع (إنترنت)'; return; }
  clearTimeout(prodTimer);
  prodTimer = setTimeout(() => {
    const layer = baseName.replace(/^p:/, '');
    fetch(`/api/at?layer=${layer}&z=${map.getZoom()}&lat=${pt.lat}&lon=${pt.lng}`).then(r => r.json()).then(p => {
      $('#sProduct').textContent = p ? `${p.name} · ${p.scale}` : 'لا توجد خريطة لهذا المكان بهذا التقريب';
    }).catch(() => {});
  }, 250);
}
map.on('mousemove', e => { showCoords(e.latlng); updateProduct(e.latlng); });
map.on('moveend', () => {
  store.set('view', { c: [map.getCenter().lat, map.getCenter().lng], z: map.getZoom() });
  updateProduct(); drawGrid();
});
showCoords(map.getCenter());

// ---------- التبويبات والأدوات ----------
function openTab(name) {
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  $$('.pane').forEach(p => p.classList.toggle('on', p.dataset.pane === name));
}
$$('.tabs button').forEach(b => b.onclick = () => openTab(b.dataset.tab));

let tool = null;
const HELP = {
  measure: 'انقر نقاطاً متتالية على الخريطة لقياس المسافة والاتجاه. انقر نقرتين لإنهاء القياس.',
  route: 'انقر على الخريطة لإضافة نقاط المسار بالترتيب.',
  mark: 'انقر على المكان الذي تريد وضع العلامة فيه.',
};
function setTool(t) {
  if (tool === 'route' && t !== 'route') finishRoute();
  tool = tool === t ? null : t;
  $$('.toolgrid button[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
  $('#toolHelp').textContent = tool ? HELP[tool] : 'اختر أداة، ثم انقر على الخريطة.';
  map.getContainer().classList.toggle('picking', !!tool);
  map.doubleClickZoom[tool ? 'disable' : 'enable']();
  if (tool === 'measure') { measureEnded = false; $('#measureOut').hidden = false; }
  if (tool === 'route') { startRoute(); }
}
$$('.toolgrid button[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
$('#btnPrint').onclick = () => window.print();
document.addEventListener('keydown', e => { if (e.key === 'Escape' && tool) setTool(tool); });

map.on('click', e => {
  if (tool === 'measure') return addMeasure(e.latlng);
  if (tool === 'route') return addRoutePoint(e.latlng);
  if (tool === 'mark') return newMark(e.latlng);
  showPointInfo(e.latlng);
});
map.on('dblclick', () => { if (tool === 'measure') { measureEnded = true; setTool('measure'); } });

// معلومات نقطة
let pinMarker = null;
function showPointInfo(ll) {
  const el = $('#pointInfo');
  el.hidden = false;
  el.innerHTML = `<b>النقطة المختارة</b><br>
    عشري: <span dir="ltr">${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}</span><br>
    درجات: ${GEO.fmtDMS(ll)}<br>
    MGRS: <span dir="ltr">${GEO.toMGRS(ll.lat, ll.lng)}</span><br>
    ${typeof me !== 'undefined' && me ? `من موقعي: <b>${GEO.fmtDist(GEO.distance(me.ll, ll))}</b> باتجاه ${GEO.fmtBearing(GEO.bearing(me.ll, ll))}<br>` : ''}
    <div class="row"><button class="small" id="piCopy">نسخ الإحداثيات</button><button class="small" id="piMark">علامة هنا</button></div>`;
  if (pinMarker) map.removeLayer(pinMarker);
  pinMarker = L.circleMarker(ll, { radius: 6, color: '#d33', weight: 2, fillColor: '#fff', fillOpacity: 1 }).addTo(map);
  $('#piCopy').onclick = () => navigator.clipboard?.writeText(`${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}  (${GEO.toMGRS(ll.lat, ll.lng)})`);
  $('#piMark').onclick = () => newMark(ll);
  openTab('tools');
}

// ---------- القياس ----------
let measurePts = [], measureEnded = false;
const measureGroup = L.layerGroup().addTo(map);
function addMeasure(ll) {
  if (measureEnded) { measurePts = []; measureEnded = false; }
  measurePts.push(ll);
  drawMeasure();
}
function drawMeasure() {
  measureGroup.clearLayers();
  const tb = $('#measureOut tbody'); tb.innerHTML = '';
  let total = 0;
  if (measurePts.length > 1) L.polyline(measurePts, { color: '#d33', weight: 3, dashArray: '8 6' }).addTo(measureGroup);
  measurePts.forEach((p, i) => {
    L.circleMarker(p, { radius: 5, color: '#d33', fillColor: '#fff', fillOpacity: 1, weight: 2 }).addTo(measureGroup);
    if (i === 0) return;
    const a = measurePts[i - 1], d = GEO.distance(a, p), br = GEO.bearing(a, p);
    total += d;
    L.tooltip({ permanent: true, direction: 'center', className: 'lbl' })
      .setLatLng([(a.lat + p.lat) / 2, (a.lng + p.lng) / 2]).setContent(`${GEO.fmtDist(d)} · ${br.toFixed(0)}°`).addTo(measureGroup);
    tb.insertAdjacentHTML('beforeend', `<tr><td>${i}</td><td>${GEO.fmtDist(d)}</td><td>${GEO.fmtBearing(br)}</td></tr>`);
  });
  $('#measureTotal').textContent = GEO.fmtDist(total);
}
$('#measureClear').onclick = () => { measurePts = []; drawMeasure(); };

// ---------- المسارات ----------
let routes = store.get('routes', []), editing = null;
const routesGroup = L.layerGroup().addTo(map), editGroup = L.layerGroup().addTo(map);
const routeColor = '#1565c0';
function startRoute(r) {
  editing = r ? JSON.parse(JSON.stringify(r)) : { id: uid(), name: 'مسار ' + (routes.length + 1), pts: [], speed: 60 };
  $('#routeName').value = editing.name;
  $('#routeSpeed').value = editing.speed || 60;
  $('#routeEdit').hidden = false;
  openTab('routes');
  drawRoutes(); drawEdit();
}
function addRoutePoint(ll) { editing.pts.push([ll.lat, ll.lng]); drawEdit(); }
function drawEdit() {
  editGroup.clearLayers();
  if (!editing) return;
  const pts = editing.pts.map(p => L.latLng(p));
  if (pts.length > 1) L.polyline(pts, { color: '#ff8f00', weight: 4 }).addTo(editGroup);
  pts.forEach((p, i) => {
    const m = L.marker(p, { draggable: true, icon: L.divIcon({ className: 'wp-icon', html: i + 1, iconSize: [24, 24] }) }).addTo(editGroup);
    m.on('drag', e => { editing.pts[i] = [e.latlng.lat, e.latlng.lng]; });
    m.on('dragend', drawEdit);
    m.on('dblclick', ev => { L.DomEvent.stop(ev); editing.pts.splice(i, 1); drawEdit(); });
  });
  routeTable(editing, $('#routeEdit tbody'), true);
}
function routeStats(r) {
  let total = 0;
  for (let i = 1; i < r.pts.length; i++) total += GEO.distance(L.latLng(r.pts[i - 1]), L.latLng(r.pts[i]));
  return total;
}
function fmtTime(h) { const m = Math.round(h * 60); return m < 60 ? m + ' دقيقة' : Math.floor(m / 60) + ' س ' + (m % 60) + ' د'; }
function routeTable(r, tb, editable) {
  tb.innerHTML = '';
  r.pts.forEach((p, i) => {
    let d = '', b = '';
    if (i > 0) { const a = L.latLng(r.pts[i - 1]), c = L.latLng(p); d = GEO.fmtDist(GEO.distance(a, c)); b = GEO.bearing(a, c).toFixed(0) + '°'; }
    tb.insertAdjacentHTML('beforeend', `<tr><td>${i + 1}</td><td dir="ltr" title="${GEO.toMGRS(p[0], p[1])}">${p[0].toFixed(4)}, ${p[1].toFixed(4)}</td><td>${d}</td><td>${b}</td>
      <td>${editable ? `<button data-del="${i}" title="حذف">✕</button>` : ''}</td></tr>`);
  });
  tb.querySelectorAll('[data-del]').forEach(btn => btn.onclick = () => { editing.pts.splice(+btn.dataset.del, 1); drawEdit(); });
  const total = routeStats(r), sp = +$('#routeSpeed').value || 60;
  $('#routeTotal').textContent = GEO.fmtDist(total);
  $('#routeCount').textContent = r.pts.length;
  $('#routeTime').textContent = total ? fmtTime(total / 1000 / sp) : '—';
}
$('#routeSpeed').oninput = () => editing && routeTable(editing, $('#routeEdit tbody'), true);
function finishRoute() {
  editing = null; editGroup.clearLayers(); $('#routeEdit').hidden = true; drawRoutes();
  if (tool === 'route') { tool = null; $$('.toolgrid button').forEach(b => b.classList.remove('on')); map.getContainer().classList.remove('picking'); map.doubleClickZoom.enable(); $('#toolHelp').textContent = 'اختر أداة، ثم انقر على الخريطة.'; }
}
$('#routeSave').onclick = () => {
  if (!editing) return;
  if (editing.pts.length < 2) return alert('أضف نقطتين على الأقل.');
  editing.name = $('#routeName').value.trim() || editing.name;
  editing.speed = +$('#routeSpeed').value || 60;
  const i = routes.findIndex(r => r.id === editing.id);
  if (i >= 0) routes[i] = editing; else routes.push(editing);
  store.set('routes', routes);
  finishRoute();
};
$('#routeDone').onclick = () => { if (!editing?.pts.length || confirm('الخروج دون حفظ التغييرات؟')) finishRoute(); };
function drawRoutes() {
  routesGroup.clearLayers();
  routes.forEach(r => {
    if (editing && editing.id === r.id) return;
    L.polyline(r.pts, { color: routeColor, weight: 4, opacity: 0.85 }).bindTooltip(r.name, { sticky: true, className: 'lbl' }).addTo(routesGroup);
    r.pts.forEach((p, i) => L.circleMarker(p, { radius: 4, color: routeColor, fillColor: '#fff', fillOpacity: 1, weight: 2 })
      .bindTooltip(`${r.name} — نقطة ${i + 1}`, { className: 'lbl' }).addTo(routesGroup));
  });
  const ul = $('#routeList');
  ul.innerHTML = routes.length ? '' : '<p class="help">لا توجد مسارات بعد. اختر «مسار جديد» من الأدوات.</p>';
  routes.forEach(r => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="t"><b>${esc(r.name)}</b><span class="acts">
      <button data-a="edit" title="تعديل">✏️</button><button data-a="gpx" title="تصدير GPX">💾</button><button data-a="del" title="حذف">🗑️</button></span></div>
      <small>${r.pts.length} نقاط · ${GEO.fmtDist(routeStats(r))} · ${fmtTime(routeStats(r) / 1000 / (r.speed || 60))} بسرعة ${r.speed || 60} كم/س</small>`;
    li.onclick = e => {
      const a = e.target.dataset.a;
      if (a === 'edit') { tool = null; setTool('route'); startRoute(r); return; }
      if (a === 'del') { if (confirm(`حذف المسار «${r.name}»؟`)) { routes = routes.filter(x => x.id !== r.id); store.set('routes', routes); drawRoutes(); } return; }
      if (a === 'gpx') return exportGPX(r);
      map.fitBounds(L.latLngBounds(r.pts), { padding: [40, 40] });
    };
    ul.appendChild(li);
  });
}
function exportGPX(r) {
  const x = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Rafidain Maps" xmlns="http://www.topografix.com/GPX/1/1">\n<rte><name>${esc(r.name)}</name>\n` +
    r.pts.map((p, i) => `<rtept lat="${p[0]}" lon="${p[1]}"><name>${i + 1}</name></rtept>`).join('\n') + '\n</rte>\n</gpx>';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([x], { type: 'application/gpx+xml' }));
  a.download = r.name + '.gpx'; a.click();
}

// ---------- العلامات ----------
let marks = store.get('marks', []);
const marksGroup = L.layerGroup().addTo(map), markerOf = new WeakMap();
function dialog(title, name, note) {
  return new Promise(res => {
    $('#dlgTitle').textContent = title; $('#dlgName').value = name || ''; $('#dlgNote').value = note || '';
    $('#dialog').hidden = false; setTimeout(() => { $('#dlgName').focus(); $('#dlgName').select(); }, 30);
    const done = v => { $('#dialog').hidden = true; res(v); };
    $('#dlgOk').onclick = () => done({ name: $('#dlgName').value.trim() || 'علامة', note: $('#dlgNote').value.trim() });
    $('#dlgCancel').onclick = () => done(null);
    $('#dlgName').onkeydown = e => { if (e.key === 'Enter') $('#dlgOk').click(); };
  });
}
async function newMark(ll) {
  const v = await dialog('علامة جديدة', 'علامة ' + (marks.length + 1), '');
  if (!v) return;
  marks.push({ id: uid(), lat: ll.lat, lng: ll.lng, ...v });
  store.set('marks', marks); drawMarks();
  if (tool === 'mark') setTool('mark');
  openTab('marks');
}
function drawMarks() {
  marksGroup.clearLayers();
  marks.forEach(m => {
    const mk = L.marker([m.lat, m.lng], { icon: L.divIcon({ className: 'mk-icon', html: '📍', iconSize: [26, 26], iconAnchor: [13, 26] }) })
      .bindTooltip(m.name, { direction: 'top', offset: [0, -24], className: 'lbl' })
      .bindPopup(`<b>${esc(m.name)}</b>${m.note ? '<br>' + esc(m.note) : ''}<br><span dir="ltr">${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}</span><br><span dir="ltr">${GEO.toMGRS(m.lat, m.lng)}</span>`)
      .addTo(marksGroup);
    markerOf.set(m, mk);
  });
  const ul = $('#markList');
  ul.innerHTML = marks.length ? '' : '<p class="help">لا توجد علامات بعد. اختر «وضع علامة» من الأدوات، أو انقر على الخريطة ثم «علامة هنا».</p>';
  marks.forEach(m => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="t"><b>${esc(m.name)}</b><span class="acts"><button data-a="edit" title="تعديل">✏️</button><button data-a="del" title="حذف">🗑️</button></span></div>
      <small>${m.note ? esc(m.note) + ' · ' : ''}<span dir="ltr">${GEO.toMGRS(m.lat, m.lng)}</span></small>`;
    li.onclick = async e => {
      const a = e.target.dataset.a;
      if (a === 'del') { if (confirm(`حذف «${m.name}»؟`)) { marks = marks.filter(x => x.id !== m.id); store.set('marks', marks); drawMarks(); } return; }
      if (a === 'edit') { const v = await dialog('تعديل العلامة', m.name, m.note); if (v) { Object.assign(m, v); store.set('marks', marks); drawMarks(); } return; }
      map.setView([m.lat, m.lng], Math.max(map.getZoom(), 13)); markerOf.get(m).openPopup();
    };
    ul.appendChild(li);
  });
}

// ---------- البحث ----------
const norm = s => s.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^ال/, '').replace(/\sال/g, ' ').trim();
let searchMarker = null, sel = 0, hits = [];
function goTo(ll, z, label) {
  map.setView(ll, z);
  if (searchMarker) map.removeLayer(searchMarker);
  searchMarker = L.circleMarker(ll, { radius: 9, color: '#ff8f00', weight: 3, fill: false }).addTo(map);
  if (label) searchMarker.bindTooltip(label, { permanent: true, direction: 'top', className: 'lbl', offset: [0, -8] });
}
function runSearch() {
  const q = $('#q').value.trim(), ul = $('#results');
  hits = [];
  if (!q) { ul.hidden = true; return; }
  const ll = GEO.parse(q);
  if (ll) hits.push({ label: 'الانتقال إلى الإحداثيات', sub: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`, ll, z: 14 });
  const nq = norm(q);
  PLACES.filter(p => norm(p[0]).includes(nq)).sort((a, b) => norm(a[0]).indexOf(nq) - norm(b[0]).indexOf(nq)).slice(0, 12)
    .forEach(p => hits.push({ label: p[0], sub: p[3], ll: L.latLng(p[1], p[2]), z: /مطار|أثر|سد/.test(p[3] + p[0]) ? 14 : 12 }));
  if (!hits.length) hits.push({ label: 'لا نتائج', sub: 'جرّب اسماً آخر أو اكتب إحداثيات مثل 32.03, 44.35' });
  sel = 0;
  ul.innerHTML = hits.map((h, i) => `<li data-i="${i}" class="${i === sel ? 'sel' : ''}"><span>${esc(h.label)}</span><small>${esc(h.sub)}</small></li>`).join('');
  ul.hidden = false;
  ul.querySelectorAll('li').forEach(li => li.onmousedown = () => pick(+li.dataset.i));
}
function pick(i) {
  const h = hits[i]; if (!h || !h.ll) return;
  goTo(h.ll, h.z, h.label === 'الانتقال إلى الإحداثيات' ? null : h.label);
  $('#results').hidden = true; $('#q').blur();
}
$('#q').addEventListener('input', runSearch);
$('#q').addEventListener('keydown', e => {
  if (e.key === 'Enter') pick(sel);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
    $$('#results li').forEach((li, i) => li.classList.toggle('sel', i === sel));
  }
  if (e.key === 'Escape') $('#results').hidden = true;
});
$('#q').addEventListener('blur', () => setTimeout(() => $('#results').hidden = true, 150));
$('#q').addEventListener('focus', () => $('#q').value && runSearch());

// ---------- موقعي الحالي ----------
let me = null, meWatch = null, meMarker = null, meCircle = null, firstFix = false;
let recording = false, track = [];
const trackLine = L.polyline([], { color: '#2e7d32', weight: 4, opacity: 0.9 }).addTo(map);
const LocateCtl = L.Control.extend({
  options: { position: 'topleft' },
  onAdd() {
    const bar = L.DomUtil.create('div', 'leaflet-bar');
    const a = L.DomUtil.create('a', 'locate', bar);
    a.href = '#'; a.title = 'موقعي الحالي'; a.innerHTML = '◎'; a.setAttribute('role', 'button');
    L.DomEvent.on(a, 'click', e => { L.DomEvent.stop(e); meWatch === null ? startLocate() : goToMe(); });
    this._a = a;
    return bar;
  },
});
const locateCtl = new LocateCtl().addTo(map);
const fmtAcc = m => m < 1000 ? '±' + Math.round(m) + ' م' : '±' + (m / 1000).toFixed(1) + ' كم';

function startLocate() {
  if (!navigator.geolocation) { $('#locStatus').textContent = 'هذا المتصفح لا يدعم تحديد الموقع.'; return; }
  openTab('tools');
  firstFix = false;
  $('#locStatus').textContent = 'جارٍ تحديد موقعك… قد يستغرق بضع ثوانٍ.';
  $('#locBtn').textContent = 'جارٍ التحديد…';
  meWatch = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  locateCtl._a.classList.add('on');
}
function stopLocate() {
  if (meWatch !== null) navigator.geolocation.clearWatch(meWatch);
  meWatch = null;
  if (recording) toggleRec();
  locateCtl._a.classList.remove('on');
  $('#locBtn').textContent = 'تحديد موقعي';
  $('#locInfo').hidden = true;
  $('#locStatus').textContent = 'توقف تحديد الموقع.';
  if (meMarker) { map.removeLayer(meMarker); map.removeLayer(meCircle); meMarker = meCircle = null; }
  me = null;
}
function onPos(p) {
  const ll = L.latLng(p.coords.latitude, p.coords.longitude), acc = p.coords.accuracy;
  me = { ll, acc, speed: p.coords.speed, heading: p.coords.heading, time: p.timestamp };
  if (!meMarker) {
    meCircle = L.circle(ll, { radius: acc, color: '#1e88e5', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
    meMarker = L.marker(ll, { icon: L.divIcon({ className: 'me-dot', iconSize: [18, 18] }), zIndexOffset: 1000 })
      .bindTooltip('موقعي', { direction: 'top', className: 'lbl', offset: [0, -8] }).addTo(map);
  } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll).setRadius(acc); }
  $('#locBtn').textContent = 'تحديث';
  $('#locInfo').hidden = false;
  const src = acc <= 50 ? 'دقة جيدة' : acc <= 1000 ? 'دقة تقريبية (من شبكات الواي فاي غالباً)' : 'دقة ضعيفة (من الإنترنت غالباً)';
  $('#locStatus').textContent = `تم تحديد موقعك — ${src}.`;
  $('#locCoords').innerHTML = `<span dir="ltr">${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}</span> · الدقة ${fmtAcc(acc)}<br>
    <span dir="ltr">${GEO.toMGRS(ll.lat, ll.lng)}</span>${me.speed ? ` · السرعة ${(me.speed * 3.6).toFixed(0)} كم/س` : ''}`;
  if (!firstFix) { firstFix = true; goToMe(); }
  else if ($('#locFollow').checked && !map.getBounds().pad(-0.2).contains(ll)) map.panTo(ll);
  if (recording) {
    const last = track[track.length - 1];
    if (!last || GEO.distance(last, ll) >= Math.max(10, Math.min(acc, 100) / 2)) {
      track.push(ll); trackLine.setLatLngs(track); updateRec();
    }
  }
}
function onPosErr(e) {
  const msg = {
    1: 'لم يُسمح بتحديد الموقع. فعّل «الموقع» من إعدادات Windows (الإعدادات ← الخصوصية ← الموقع)، ثم اسمح للبرنامج عندما يسألك.',
    2: 'تعذّر تحديد الموقع. تأكد من تشغيل الواي فاي أو الاتصال بالإنترنت، أو من تفعيل خدمة الموقع في Windows.',
    3: 'انتهت مهلة تحديد الموقع. حاول مرة أخرى.',
  }[e.code] || 'حدث خطأ في تحديد الموقع.';
  $('#locStatus').textContent = msg;
  if (!me) { if (meWatch !== null) navigator.geolocation.clearWatch(meWatch); meWatch = null; locateCtl._a.classList.remove('on'); $('#locBtn').textContent = 'حاول مرة أخرى'; }
}
function goToMe() {
  if (!me) return;
  const z = me.acc > 5000 ? 10 : me.acc > 500 ? 13 : 16;
  map.setView(me.ll, Math.max(map.getZoom(), z));
}
function toggleRec() {
  recording = !recording;
  $('#locRec').classList.toggle('rec', recording);
  $('#locRec').textContent = recording ? '⏹ إيقاف التسجيل' : '⏺ تسجيل طريقي';
  if (recording) { track = me ? [me.ll] : []; trackLine.setLatLngs(track); }
  else if (track.length > 1) {
    if (confirm(`سُجّل طريق طوله ${GEO.fmtDist(trackLength())}. هل تحفظه في المسارات؟`)) {
      const step = Math.max(1, Math.ceil(track.length / 300));
      const pts = track.filter((_, i) => i % step === 0 || i === track.length - 1).map(p => [p.lat, p.lng]);
      routes.push({ id: uid(), name: 'طريقي ' + new Date().toLocaleString('ar-IQ', { dateStyle: 'short', timeStyle: 'short' }), pts, speed: 60 });
      store.set('routes', routes); drawRoutes();
    }
    track = []; trackLine.setLatLngs([]);
  }
  updateRec();
}
const trackLength = () => track.reduce((s, p, i) => i ? s + GEO.distance(track[i - 1], p) : 0, 0);
function updateRec() {
  $('#recInfo').hidden = !recording;
  if (recording) $('#recInfo').textContent = `جارٍ التسجيل: ${track.length} نقطة · ${GEO.fmtDist(trackLength())}`;
}
$('#locBtn').onclick = () => { if (meWatch !== null) { navigator.geolocation.clearWatch(meWatch); meWatch = null; } startLocate(); };
$('#locGo').onclick = goToMe;
$('#locStop').onclick = stopLocate;
$('#locRec').onclick = toggleRec;
$('#locMark').onclick = () => me && newMark(me.ll);
$('#locRoute').onclick = () => {
  if (!me) return;
  if (tool !== 'route') setTool('route');
  editing.pts = [[me.ll.lat, me.ll.lng]]; drawEdit();
};

// ---------- البداية ----------
drawRoutes(); drawMarks();
