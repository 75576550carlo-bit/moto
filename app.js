const ui = {
  distanceKm: document.getElementById('distanceKm'),
  speedKmh: document.getElementById('speedKmh'),
  elapsed: document.getElementById('elapsed'),
  pointsCount: document.getElementById('pointsCount'),
  accuracy: document.getElementById('accuracy'),
  status: document.getElementById('status'),
  startBtn: document.getElementById('startBtn'),
  pauseBtn: document.getElementById('pauseBtn'),
  stopBtn: document.getElementById('stopBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  exportGpxBtn: document.getElementById('exportGpxBtn'),
  importJsonInput: document.getElementById('importJsonInput'),
  tableBody: document.getElementById('pointsTable'),
  // mapa
  mapEl: document.getElementById('leafletMap'),
  focusBoliviaBtn: document.getElementById('focusBoliviaBtn'),
  focusSczBtn: document.getElementById('focusSczBtn'),
  focusMeBtn: document.getElementById('focusMeBtn'),
  // carrera
  startRideBtn: document.getElementById('startRideBtn'),
  endRideBtn: document.getElementById('endRideBtn'),
  rideDistanceKm: document.getElementById('rideDistanceKm'),
  rideElapsed: document.getElementById('rideElapsed'),
  ridesTable: document.getElementById('ridesTable'),
  exportRidesCsvBtn: document.getElementById('exportRidesCsvBtn'),
  // resumen
  rangeDay: document.getElementById('rangeDay'),
  rangeWeek: document.getElementById('rangeWeek'),
  rangeMonth: document.getElementById('rangeMonth'),
  rangeDate: document.getElementById('rangeDate'),
  highlightOnMapBtn: document.getElementById('highlightOnMapBtn'),
  sumDistance: document.getElementById('sumDistance'),
  sumDuration: document.getElementById('sumDuration'),
  sumCount: document.getElementById('sumCount'),
  spark: document.getElementById('spark'),
  // chips
  chipTracking: document.getElementById('chipTracking'),
  chipRide: document.getElementById('chipRide'),
  chipAccuracy: document.getElementById('chipAccuracy'),
};

const cfg = {
  maxAccuracyM: 50,
  minDistanceM: 3,
  maxSpeedKmh: 180,
  speedSmoothing: 0.3,
};

const state = {
  positions: [],
  tracking: false,
  watchId: null,
  startedAt: 0,
  elapsedBaseMs: 0,
  timerId: null,
  emaSpeedMs: null,
  totalDistanceM: 0,
  // carrera
  rideActive: false,
  rideStartedAt: 0,
  rideElapsedBaseMs: 0,
  rideDistanceM: 0,
  rideStartIndex: 0,
  rides: [], // {start,end,distanceKm,durationMs}
  // mapa
  map: null,
  routePolyline: null,
  meMarker: null,
  highlightLayer: null,
  // resumen
  summaryMode: 'day',
  summaryDate: null,
};

// Leaflet
function initMap() {
  state.map = L.map(ui.mapEl, { zoomControl: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(state.map);
  state.routePolyline = L.polyline([], { color: '#5a7bff', weight: 5, opacity: 0.9 }).addTo(state.map);
  state.meMarker = L.circleMarker([0,0], { radius: 6, color: '#2fe27b', weight: 3, fillColor: '#2fe27b', fillOpacity: 0.6 });
  state.highlightLayer = L.layerGroup().addTo(state.map);
  focusSantaCruz();
  setTimeout(() => state.map.invalidateSize(), 200);
}

const boliviaBounds = L.latLngBounds([[-22.9, -69.65], [-9.68, -57.45]]);
const sczCenter = L.latLng([-17.7833, -63.1821]);
function focusBolivia() { if (state.map) state.map.fitBounds(boliviaBounds); }
function focusSantaCruz() { if (state.map) state.map.setView(sczCenter, 12); }
function focusMe() { const last = state.positions[state.positions.length - 1]; if (last && state.map) state.map.setView([last.lat, last.lon], 15); }

// Utils
function haversineMeters(lat1, lon1, lat2, lon2) { const R = 6371000; const toRad = x => x * Math.PI / 180; const dLat = toRad(lat2 - lat1); const dLon = toRad(lon2 - lon1); const a = Math.sin(dLat/2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2) ** 2; const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)); return R * c; }
function formatTime(ms) { const s = Math.floor(ms / 1000); const hh = Math.floor(s / 3600).toString().padStart(2, '0'); const mm = Math.floor((s % 3600) / 60).toString().padStart(2, '0'); const ss = Math.floor(s % 60).toString().padStart(2, '0'); return `${hh}:${mm}:${ss}`; }

function setChip(el, status, text) {
  el.classList.remove('ok', 'warn', 'bad');
  if (status) el.classList.add(status);
  if (text) el.innerHTML = `<span class="dot"></span>${text}`;
}

function updateChips(accVal) {
  setChip(ui.chipTracking, state.tracking ? 'ok' : '', `Seguimiento: ${state.tracking ? 'Activo' : 'Inactivo'}`);
  setChip(ui.chipRide, state.rideActive ? 'warn' : '', `Carrera: ${state.rideActive ? 'En curso' : 'Inactiva'}`);
  if (typeof accVal === 'number') {
    const status = accVal <= 10 ? 'ok' : accVal <= 25 ? 'warn' : 'bad';
    setChip(ui.chipAccuracy, status, `Precisión: ${accVal.toFixed(0)} m`);
  }
}

function updateStats() {
  ui.distanceKm.textContent = (state.totalDistanceM / 1000).toFixed(3);
  const spKmh = state.emaSpeedMs != null ? (state.emaSpeedMs * 3.6) : 0;
  ui.speedKmh.textContent = spKmh.toFixed(1);
  const running = state.tracking ? (Date.now() - state.startedAt) : 0;
  ui.elapsed.textContent = formatTime(state.elapsedBaseMs + running);
  ui.pointsCount.textContent = state.positions.length.toString();
  if (state.rideActive) {
    const rideRunning = Date.now() - state.rideStartedAt;
    const dur = state.rideElapsedBaseMs + rideRunning;
    ui.rideElapsed.textContent = formatTime(dur);
    ui.rideDistanceKm.textContent = (state.rideDistanceM / 1000).toFixed(3);
  }
  updateChips();
}

function setStatus(msg, type = 'note') { ui.status.className = type; ui.status.textContent = msg; }

function addPointRow(p) {
  const tr = document.createElement('tr');
  const idx = state.positions.length;
  const tds = [ idx, new Date(p.t).toLocaleTimeString(), p.lat.toFixed(6), p.lon.toFixed(6), ((p.speedMs ?? 0) * 3.6).toFixed(1), (p.acc ?? 0).toFixed(0), (p.segDistM ?? 0).toFixed(1) ];
  for (const v of tds) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
  ui.tableBody.appendChild(tr);
}
function clearTable() { ui.tableBody.innerHTML = ''; }

function updateMap(lat, lon) {
  if (!state.map) return;
  state.routePolyline.addLatLng([lat, lon]);
  if (!state.meMarker._map) state.meMarker.addTo(state.map);
  state.meMarker.setLatLng([lat, lon]);
}

function onPosition(pos) {
  const { latitude: lat, longitude: lon, accuracy: acc, speed } = pos.coords; const t = pos.timestamp || Date.now();
  ui.accuracy.textContent = acc != null ? acc.toFixed(0) : '-';
  if (typeof acc === 'number') updateChips(acc);
  if (acc != null && acc > cfg.maxAccuracyM) return;
  let segDistM = 0; let spMs = (Number.isFinite(speed) && speed >= 0) ? speed : null;
  const last = state.positions[state.positions.length - 1];
  if (last) { const dt = Math.max(0, (t - last.t) / 1000); segDistM = haversineMeters(last.lat, last.lon, lat, lon); if (segDistM < cfg.minDistanceM) return; if (dt > 0 && !Number.isFinite(spMs)) spMs = segDistM / dt; const spKmh = (spMs ?? 0) * 3.6; if (dt > 0 && spKmh > cfg.maxSpeedKmh) return; }
  else { spMs = 0; if (state.map) state.map.setView([lat, lon], 15); }
  state.totalDistanceM += segDistM; const p = { lat, lon, t, acc, speedMs: spMs ?? 0, segDistM, cumDistM: state.totalDistanceM }; state.positions.push(p);
  if (spMs != null) state.emaSpeedMs = state.emaSpeedMs == null ? spMs : (cfg.speedSmoothing * spMs + (1 - cfg.speedSmoothing) * state.emaSpeedMs);
  if (state.rideActive) state.rideDistanceM += segDistM;
  updateMap(lat, lon); addPointRow(p); updateStats();
}

function onGeoError(err) { const map = { 1: 'Permiso denegado', 2: 'Posición no disponible', 3: 'Tiempo de espera agotado' }; setStatus(`Error de GPS: ${map[err.code] || err.message || err}`, 'error'); }

function startWatch() { if (state.watchId != null) return; state.watchId = navigator.geolocation.watchPosition(onPosition, onGeoError, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 }); }
function stopWatch() { if (state.watchId != null) { navigator.geolocation.clearWatch(state.watchId); state.watchId = null; } }
function startTimer() { if (state.timerId != null) return; state.startedAt = Date.now(); state.timerId = setInterval(updateStats, 1000); }
function stopTimer() { if (state.timerId != null) { clearInterval(state.timerId); state.timerId = null; } }

// UI tracking global
ui.startBtn.addEventListener('click', () => { if (!('geolocation' in navigator)) { setStatus('Este navegador no soporta Geolocalización.', 'error'); return; } if (state.positions.length > 0) { const ok = confirm('Comenzar un nuevo recorrido? Se borrarán los datos actuales.'); if (!ok) return; resetSessionData(); } state.tracking = true; updateChips(); setStatus('Rastreo iniciado. Mantén la app en primer plano.', 'success'); ui.pauseBtn.disabled = false; ui.stopBtn.disabled = false; ui.startBtn.disabled = true; startTimer(); startWatch(); });
ui.pauseBtn.addEventListener('click', () => { if (state.rideActive) { alert('Hay una carrera en curso. Finaliza la carrera antes de pausar.'); return; } if (!state.tracking) { state.tracking = true; updateChips(); setStatus('Rastreo reanudado.', 'success'); ui.pauseBtn.textContent = 'Pausar'; startTimer(); startWatch(); } else { state.tracking = false; stopWatch(); stopTimer(); state.elapsedBaseMs += Math.max(0, Date.now() - state.startedAt); updateChips(); setStatus('Rastreo en pausa.', 'note'); ui.pauseBtn.textContent = 'Continuar'; updateStats(); } const hasData = state.positions.length > 0; ui.exportJsonBtn.disabled = !hasData; ui.exportGpxBtn.disabled = !hasData; });
ui.stopBtn.addEventListener('click', () => { if (state.rideActive) { alert('Hay una carrera en curso. Finaliza la carrera antes de detener.'); return; } stopWatch(); if (state.tracking) { stopTimer(); state.elapsedBaseMs += Math.max(0, Date.now() - state.startedAt); } state.tracking = false; updateChips(); updateStats(); const hasData = state.positions.length > 0; ui.exportJsonBtn.disabled = !hasData; ui.exportGpxBtn.disabled = !hasData; ui.pauseBtn.textContent = 'Continuar'; setStatus('Rastreo detenido. Puedes exportar los datos o iniciar uno nuevo.', 'note'); const doReset = confirm('¿Deseas reiniciar y borrar el recorrido actual?'); if (doReset) { resetSessionData(); resetSessionUI(); setStatus('Listo para un nuevo recorrido.', 'note'); } else { ui.startBtn.disabled = false; } });

// Exportar JSON / GPX
ui.exportJsonBtn.addEventListener('click', () => { if (state.positions.length === 0) return; const data = { meta: { createdAt: new Date().toISOString(), totalDistanceM: state.totalDistanceM, durationMs: state.elapsedBaseMs + (state.tracking ? (Date.now() - state.startedAt) : 0), app: 'MotoTrack', version: 6, config: cfg, }, points: state.positions, rides: state.rides, }; const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; const date = new Date().toISOString().replaceAll(':','-'); a.download = `recorrido-${date}.json`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); });
ui.exportGpxBtn.addEventListener('click', () => { if (state.positions.length === 0) return; const name = `Recorrido - ${new Date().toLocaleString()}`; const esc = (s) => String(s).replace(/[<&>]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c])); const pts = state.positions.map(p => `      <trkpt lat="${p.lat}" lon="${p.lon}">\n        <time>${new Date(p.t).toISOString()}</time>\n        <extensions>\n          <speed>${(p.speedMs ?? 0).toFixed(2)}</speed>\n          <accuracy>${(p.acc ?? 0).toFixed(0)}</accuracy>\n        </extensions>\n      </trkpt>`).join('\n'); const gpx = `<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<gpx version=\"1.1\" creator=\"MotoTrack\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n  <metadata>\n    <name>${esc(name)}</name>\n    <time>${new Date().toISOString()}</time>\n  </metadata>\n  <trk>\n    <name>${esc(name)}</name>\n    <trkseg>\n${pts}\n    </trkseg>\n  </trk>\n</gpx>`; const blob = new Blob([gpx], { type: 'application/gpx+xml' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'recorrido.gpx'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); });

// Importar JSON
ui.importJsonInput.addEventListener('change', async (ev) => { const file = ev.target.files?.[0]; if (!file) return; try { const text = await file.text(); const data = JSON.parse(text); if (!Array.isArray(data.points)) throw new Error('Formato inválido'); stopWatch(); stopTimer(); state.tracking = false; updateChips(); state.positions = []; state.totalDistanceM = 0; clearTable(); if (state.routePolyline) state.routePolyline.setLatLngs([]); for (const p of data.points) { const safe = { lat: Number(p.lat), lon: Number(p.lon), t: Number(p.t), acc: Number(p.acc), speedMs: Number(p.speedMs) || 0, }; const last = state.positions[state.positions.length-1]; let seg = 0; if (last) seg = haversineMeters(last.lat, last.lon, safe.lat, safe.lon); state.totalDistanceM += seg; safe.segDistM = seg; safe.cumDistM = state.totalDistanceM; state.positions.push(safe); addPointRow(safe); updateMap(safe.lat, safe.lon); } state.elapsedBaseMs = Number(data.meta?.durationMs) || 0; state.emaSpeedMs = 0; state.rides = Array.isArray(data.rides) ? data.rides : []; ui.ridesTable.innerHTML = ''; for (const r of state.rides) addRideRow(r); ui.exportRidesCsvBtn.disabled = state.rides.length === 0; updateStats(); setStatus('Recorrido importado correctamente.', 'success'); if (state.positions.length > 0) { const latlngs = state.positions.map(p => [p.lat, p.lon]); state.map.fitBounds(latlngs); } else { focusSantaCruz(); } renderSummary(); } catch (e) { console.error(e); setStatus('No se pudo importar el archivo JSON.', 'error'); } finally { ev.target.value = ''; } });

// Carrera
function addRideRow(ride) { const tr = document.createElement('tr'); const tds = [ new Date(ride.start).toLocaleString(), new Date(ride.end).toLocaleString(), (ride.distanceKm).toFixed(3), formatTime(ride.durationMs) ]; for (const v of tds) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); } ui.ridesTable.appendChild(tr); }
function setRideControls(active) { ui.startRideBtn.disabled = active; ui.endRideBtn.disabled = !active; ui.startBtn.disabled = active || ui.startBtn.disabled; ui.pauseBtn.disabled = active ? true : ui.pauseBtn.disabled; ui.stopBtn.disabled = active ? true : ui.stopBtn.disabled; }
function resetRide() { state.rideActive = false; state.rideElapsedBaseMs = 0; state.rideDistanceM = 0; state.rideStartedAt = 0; ui.rideElapsed.textContent = '00:00:00'; ui.rideDistanceKm.textContent = '0.000'; updateChips(); }
ui.startRideBtn.addEventListener('click', () => { if (!('geolocation' in navigator)) { setStatus('Este navegador no soporta Geolocalización.', 'error'); return; } if (!state.tracking) { state.tracking = true; updateChips(); startTimer(); startWatch(); ui.pauseBtn.disabled = false; ui.stopBtn.disabled = false; ui.startBtn.disabled = true; } if (state.rideActive) return; state.rideActive = true; updateChips(); state.rideStartedAt = Date.now(); state.rideElapsedBaseMs = 0; state.rideDistanceM = 0; state.rideStartIndex = state.positions.length; setRideControls(true); setStatus('Carrera iniciada. Se registran distancia y tiempo.', 'success'); updateStats(); });
ui.endRideBtn.addEventListener('click', () => { if (!state.rideActive) return; const end = Date.now(); const durationMs = state.rideElapsedBaseMs + (end - state.rideStartedAt); const ride = { start: state.rideStartedAt, end, distanceKm: state.rideDistanceM / 1000, durationMs, }; state.rides.push(ride); addRideRow(ride); ui.exportRidesCsvBtn.disabled = state.rides.length === 0; state.rideActive = false; updateChips(); setRideControls(false); setStatus('Carrera finalizada.', 'success'); resetRide(); renderSummary(); });

ui.exportRidesCsvBtn.addEventListener('click', () => { if (state.rides.length === 0) return; const header = 'Inicio,Fin,Distancia_km,Duracion\n'; const lines = state.rides.map(r => [ new Date(r.start).toLocaleString(), new Date(r.end).toLocaleString(), r.distanceKm.toFixed(3), formatTime(r.durationMs), ].join(',')); const csv = header + lines.join('\n'); const blob = new Blob([csv], { type: 'text/csv' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'carreras.csv'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); });

// Resumen
ui.rangeDate.valueAsDate = new Date();
ui.rangeDay.addEventListener('click', () => { state.summaryMode = 'day'; renderSummary(); });
ui.rangeWeek.addEventListener('click', () => { state.summaryMode = 'week'; renderSummary(); });
ui.rangeMonth.addEventListener('click', () => { state.summaryMode = 'month'; renderSummary(); });
ui.rangeDate.addEventListener('change', () => renderSummary());

function getPeriod(date, mode) { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); if (mode === 'day') { const start = new Date(d); const end = new Date(d); end.setDate(end.getDate() + 1); return { start, end }; } if (mode === 'week') { const day = (d.getDay() + 6) % 7; const start = new Date(d); start.setDate(start.getDate() - day); const end = new Date(start); end.setDate(end.getDate() + 7); return { start, end }; } const start = new Date(d.getFullYear(), d.getMonth(), 1); const end = new Date(d.getFullYear(), d.getMonth() + 1, 1); return { start, end }; }
function filterRidesByPeriod(rides, start, end) { return rides.filter(r => r.start >= start.getTime() && r.start < end.getTime()); }

function renderSparkline(ctx, width, height, samples) {
  ctx.clearRect(0,0,width,height);
  // grid
  ctx.fillStyle = '#0c1224'; ctx.fillRect(0,0,width,height);
  ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
  for (let x=0; x<=width; x+=Math.floor(width/10)) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,height); ctx.stroke(); }
  for (let y=0; y<=height; y+=Math.floor(height/4)) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(width,y); ctx.stroke(); }

  if (samples.length === 0) return;
  const max = Math.max(...samples);
  const min = Math.min(...samples);
  const pad = 8; const W = width - pad*2, H = height - pad*2;

  // gradient
  const grad = ctx.createLinearGradient(0, pad, 0, height-pad);
  grad.addColorStop(0, '#7aa0ff');
  grad.addColorStop(1, '#2fe27b');
  ctx.strokeStyle = grad; ctx.lineWidth = 2.4; ctx.beginPath();
  samples.forEach((v,i) => {
    const x = pad + (i / (samples.length - 1)) * W;
    const y = pad + (max === min ? H/2 : H - ((v - min) / (max - min)) * H);
    if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.stroke();
}

function renderSummary() {
  const date = ui.rangeDate.valueAsDate || new Date();
  const { start, end } = getPeriod(date, state.summaryMode);
  const rides = filterRidesByPeriod(state.rides, start, end);
  const sumDist = rides.reduce((a,r) => a + (r.distanceKm || 0), 0);
  const sumDur = rides.reduce((a,r) => a + (r.durationMs || 0), 0);
  ui.sumDistance.textContent = sumDist.toFixed(3);
  ui.sumDuration.textContent = formatTime(sumDur);
  ui.sumCount.textContent = String(rides.length);
  ui.highlightOnMapBtn.disabled = rides.length === 0;

  const periodMs = end - start; const bins = 60; const acc = new Array(bins).fill(0);
  rides.forEach(r => { const idx = Math.min(bins-1, Math.max(0, Math.floor(((r.start - start.getTime()) / periodMs) * bins))); acc[idx] += r.distanceKm; });
  for (let i=1;i<bins;i++) acc[i] += acc[i-1];
  const cvs = ui.spark; const ctx = cvs.getContext('2d');
  renderSparkline(ctx, cvs.width, cvs.height, acc);

  state._lastSummaryRides = rides;
}

ui.highlightOnMapBtn.addEventListener('click', () => {
  if (!state._lastSummaryRides || state._lastSummaryRides.length === 0) return;
  state.highlightLayer.clearLayers();
  const pts = state.positions;
  state._lastSummaryRides.forEach(r => {
    const seg = pts.filter(p => p.t >= r.start && p.t <= r.end).map(p => [p.lat, p.lon]);
    if (seg.length > 1) L.polyline(seg, { color: '#ffc04d', weight: 6, opacity: 0.85 }).addTo(state.highlightLayer);
  });
  const allSegs = [];
  state.highlightLayer.eachLayer(l => { if (l.getLatLngs) allSegs.push(...l.getLatLngs()); });
  if (allSegs.length > 0) state.map.fitBounds(allSegs);
});

// Map controls
ui.focusBoliviaBtn.addEventListener('click', () => { state.map && state.map.fitBounds(boliviaBounds); });
ui.focusSczBtn.addEventListener('click', () => { state.map && state.map.setView(sczCenter, 12); });
ui.focusMeBtn.addEventListener('click', () => { const last = state.positions[state.positions.length - 1]; if (last && state.map) state.map.setView([last.lat, last.lon], 15); });

// Initialize
function resetSessionUI() { ui.pauseBtn.textContent = 'Pausar'; ui.pauseBtn.disabled = true; ui.stopBtn.disabled = true; ui.exportJsonBtn.disabled = true; ui.exportGpxBtn.disabled = true; ui.startBtn.disabled = false; }
function resetSessionData() { state.positions = []; state.totalDistanceM = 0; state.elapsedBaseMs = 0; state.startedAt = 0; state.emaSpeedMs = null; clearTable(); updateStats(); if (state.routePolyline) state.routePolyline.setLatLngs([]); if (state.meMarker && state.meMarker._map) state.meMarker.remove(); }

initMap();
resetSessionData();
resetSessionUI();
resetRide();
renderSummary();
updateChips();
window.addEventListener('resize', () => { if (state.map) state.map.invalidateSize(); });
