/*
  script.js
  - Handles GPS tracking using the Geolocation API
  - Updates UI elements in tracker.html
  - Persists points using a lightweight in-memory store provided by db.js (if available)

  Assumptions about tracker.html:
  - Buttons/controls with ids: startBtn, stopBtn, clearBtn, exportBtn
  - Containers with ids: status, coords, distance, pointsCount, list
  - Optional map container with id: map (simple text fallback if no map lib)

  If your HTML uses different ids, adjust the selectors below accordingly.
*/

(function () {
  'use strict';

  // Feature detection
  const geolocSupported = 'geolocation' in navigator;

  // DOM refs (use safe optional chaining and null checks)
  const $ = (id) => document.getElementById(id);
  const ui = {
    start: $('startBtn'),
    stop: $('stopBtn'),
    clear: $('clearBtn'),
    exportBtn: $('exportBtn'),
    status: $('status'),
    coords: $('coords'),
    distance: $('distance'),
    pointsCount: $('pointsCount'),
    list: $('list'),
    map: $('map')
  };

  // Storage abstraction: prefer provided DB if present, otherwise use in-memory + localStorage
  const Storage = (function () {
    const hasDB = typeof window.DB !== 'undefined' && window.DB && typeof window.DB.savePoint === 'function';

    const LS_KEY = 'gps_tracker_points_v1';

    let mem = [];
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) mem = JSON.parse(raw);
    } catch (e) {
      // ignore JSON errors
    }

    function persist() {
      try { localStorage.setItem(LS_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
    }

    return {
      async add(point) {
        if (hasDB) {
          try { await window.DB.savePoint(point); } catch (e) { console.error('DB save error', e); }
        }
        mem.push(point);
        persist();
        return point;
      },
      async all() {
        if (hasDB && typeof window.DB.getAllPoints === 'function') {
          try { const data = await window.DB.getAllPoints(); return Array.isArray(data) ? data : []; } catch (e) { console.error('DB load error', e); }
        }
        return mem.slice();
      },
      async clear() {
        if (hasDB && typeof window.DB.clear === 'function') {
          try { await window.DB.clear(); } catch (e) { console.error('DB clear error', e); }
        }
        mem = [];
        persist();
      }
    };
  })();

  // Haversine distance in meters between two {lat, lng}
  function distanceMeters(a, b) {
    const R = 6371000; // m
    const toRad = (x) => x * Math.PI / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);

    const sinDLat = Math.sin(dLat / 2);
    const sinDLng = Math.sin(dLng / 2);
    const c = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
    const d = 2 * Math.atan2(Math.sqrt(c), Math.sqrt(1 - c));
    return R * d;
  }

  function fmtCoord(n) { return Number(n).toFixed(6); }
  function fmtMeters(m) {
    if (m < 1000) return m.toFixed(1) + ' m';
    return (m / 1000).toFixed(3) + ' km';
  }

  // State
  let watchId = null;
  let points = [];
  let totalDistance = 0;

  // UI helpers
  function setStatus(text, type = 'info') {
    if (!ui.status) return;
    ui.status.textContent = text;
    ui.status.dataset.type = type; // you can style via [data-type]
  }

  function renderStats() {
    if (ui.pointsCount) ui.pointsCount.textContent = String(points.length);
    if (ui.distance) ui.distance.textContent = fmtMeters(totalDistance);
  }

  function renderCoords(p) {
    if (!ui.coords) return;
    if (!p) { ui.coords.textContent = '-'; return; }
    ui.coords.textContent = `${fmtCoord(p.lat)}, ${fmtCoord(p.lng)} (±${p.accuracy ?? 'n/a'} m)`;
  }

  function renderList() {
    if (!ui.list) return;
    ui.list.innerHTML = '';
    const frag = document.createDocumentFragment();
    points.forEach((p, idx) => {
      const li = document.createElement('li');
      const time = new Date(p.timestamp).toLocaleString();
      li.textContent = `#${idx + 1} - ${fmtCoord(p.lat)}, ${fmtCoord(p.lng)} | acc ${p.accuracy ?? 'n/a'} m | ${time}`;
      frag.appendChild(li);
    });
    ui.list.appendChild(frag);
  }

  // Optional minimal map rendering (no external libs): we simply print last coord
  function renderMap() {
    if (!ui.map) return;
    const last = points[points.length - 1];
    ui.map.textContent = last ? `Última posición: ${fmtCoord(last.lat)}, ${fmtCoord(last.lng)}` : 'Sin posiciones';
  }

  async function recalcDistance() {
    let sum = 0;
    for (let i = 1; i < points.length; i++) {
      sum += distanceMeters(points[i - 1], points[i]);
    }
    totalDistance = sum;
    renderStats();
  }

  async function addPointFromPosition(pos) {
    const p = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      altitude: pos.coords.altitude,
      speed: pos.coords.speed,
      heading: pos.coords.heading,
      timestamp: pos.timestamp || Date.now()
    };
    await Storage.add(p);
    points.push(p);
    if (points.length >= 2) {
      totalDistance += distanceMeters(points[points.length - 2], p);
    }
    renderCoords(p);
    renderStats();
    renderList();
    renderMap();
  }

  function startTracking() {
    if (!geolocSupported) {
      setStatus('Geolocalización no soportada por este navegador.', 'error');
      return;
    }
    if (watchId !== null) return;

    setStatus('Iniciando seguimiento...');
    try {
      watchId = navigator.geolocation.watchPosition(
        addPointFromPosition,
        (err) => {
          console.error(err);
          setStatus(`Error de geolocalización: ${err.message || err.code}`, 'error');
        },
        {
          enableHighAccuracy: true,
          maximumAge: 1000,
          timeout: 15000
        }
      );
      if (ui.start) ui.start.disabled = true;
      if (ui.stop) ui.stop.disabled = false;
    } catch (e) {
      console.error(e);
      setStatus('No fue posible iniciar el seguimiento.', 'error');
    }
  }

  function stopTracking() {
    if (watchId !== null) {
      try { navigator.geolocation.clearWatch(watchId); } catch (_) { /* noop */ }
      watchId = null;
      setStatus('Seguimiento detenido.');
      if (ui.start) ui.start.disabled = false;
      if (ui.stop) ui.stop.disabled = true;
    }
  }

  async function clearAll() {
    stopTracking();
    await Storage.clear();
    points = [];
    totalDistance = 0;
    renderStats();
    renderList();
    renderMap();
    renderCoords(null);
    setStatus('Datos borrados.');
  }

  async function exportJSON() {
    const data = await Storage.all();
    const blob = new Blob([JSON.stringify({
      exportedAt: new Date().toISOString(),
      count: data.length,
      totalDistanceMeters: points.length ? totalDistance : (function(){
        let sum = 0; for (let i = 1; i < data.length; i++) sum += distanceMeters(data[i-1], data[i]); return sum;
      })(),
      points: data
    }, null, 2)], { type: 'application/json' });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gps-tracking-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function init() {
    if (!geolocSupported) {
      setStatus('Geolocalización no disponible.', 'error');
    }

    // Load existing points
    points = await Storage.all();
    await recalcDistance();
    renderList();
    renderMap();
    renderCoords(points[points.length - 1]);

    // Wire events if elements exist
    ui.start && (ui.start.addEventListener('click', startTracking));
    ui.stop && (ui.stop.addEventListener('click', stopTracking));
    ui.clear && (ui.clear.addEventListener('click', clearAll));
    ui.exportBtn && (ui.exportBtn.addEventListener('click', exportJSON));

    // Button initial state
    if (ui.start) ui.start.disabled = false;
    if (ui.stop) ui.stop.disabled = true;

    setStatus('Listo.');
  }

  // Wait DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
