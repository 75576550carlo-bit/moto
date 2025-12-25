// MotoTrack IndexedDB wrapper
// - Base de datos local para puntos GPS y carreras
// - Provee funciones asíncronas para guardar/leer/exportar/importar

(function(global){
  const DB_NAME = 'mototrack';
  const DB_VERSION = 1;
  const STORES = {
    points: 'points', // { id, t, lat, lon, acc, speedMs }
    rides: 'rides',   // { id, start, end, distanceKm, durationMs }
    meta: 'meta',     // { key, value }
  };

  function openDB(){
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        // points
        if(!db.objectStoreNames.contains(STORES.points)){
          const s = db.createObjectStore(STORES.points, { keyPath: 'id', autoIncrement: true });
          s.createIndex('t', 't', { unique: false });
        }
        // rides
        if(!db.objectStoreNames.contains(STORES.rides)){
          const s = db.createObjectStore(STORES.rides, { keyPath: 'id', autoIncrement: true });
          s.createIndex('start', 'start', { unique: false });
          s.createIndex('end', 'end', { unique: false });
        }
        // meta
        if(!db.objectStoreNames.contains(STORES.meta)){
          db.createObjectStore(STORES.meta, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function withStore(storeName, mode, fn){
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let result;
      try { result = fn(store); } catch (e) { reject(e); }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('tx aborted'));
    });
  }

  // Puntos
  async function addPoint(p){
    return withStore(STORES.points, 'readwrite', store => store.add({
      t: Number(p.t) || Date.now(),
      lat: Number(p.lat),
      lon: Number(p.lon),
      acc: p.acc != null ? Number(p.acc) : null,
      speedMs: p.speedMs != null ? Number(p.speedMs) : null,
    }));
  }

  async function addPointsBulk(points){
    return withStore(STORES.points, 'readwrite', store => {
      for(const p of points){ store.add({
        t: Number(p.t) || Date.now(), lat: Number(p.lat), lon: Number(p.lon), acc: p.acc != null ? Number(p.acc) : null, speedMs: p.speedMs != null ? Number(p.speedMs) : null
      }); }
    });
  }

  async function getPointsByPeriod(startMs, endMs){
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.points, 'readonly');
      const store = tx.objectStore(STORES.points);
      const idx = store.index('t');
      const range = IDBKeyRange.bound(Number(startMs)||0, Number(endMs)||Date.now());
      const req = idx.getAll(range);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function clearPoints(){
    return withStore(STORES.points, 'readwrite', store => store.clear());
  }

  // Carreras
  async function addRide(ride){
    return withStore(STORES.rides, 'readwrite', store => store.add({
      start: Number(ride.start),
      end: Number(ride.end),
      distanceKm: Number(ride.distanceKm) || 0,
      durationMs: Number(ride.durationMs) || 0,
    }));
  }

  async function getAllRides(){
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.rides, 'readonly');
      const store = tx.objectStore(STORES.rides);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function getRidesByPeriod(startMs, endMs){
    // Filtramos por index start con rango, luego filtrado final
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.rides, 'readonly');
      const store = tx.objectStore(STORES.rides);
      const idx = store.index('start');
      const range = IDBKeyRange.bound(Number(startMs)||0, Number(endMs)||Date.now());
      const req = idx.getAll(range);
      req.onsuccess = () => {
        const items = (req.result || []).filter(r => r.start >= startMs && r.start < endMs);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function clearRides(){
    return withStore(STORES.rides, 'readwrite', store => store.clear());
  }

  // Meta
  async function setMeta(key, value){
    return withStore(STORES.meta, 'readwrite', store => store.put({ key, value }));
  }
  async function getMeta(key){
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.meta, 'readonly');
      const store = tx.objectStore(STORES.meta);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : undefined);
      req.onerror = () => reject(req.error);
    });
  }

  // Export/Import
  async function exportAll(){
    const db = await openDB();
    const readAll = (storeName) => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    const [points, rides, meta] = await Promise.all([
      readAll(STORES.points), readAll(STORES.rides), readAll(STORES.meta)
    ]);
    return { points, rides, meta };
  }

  async function importAll(data){
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORES.points, STORES.rides, STORES.meta], 'readwrite');
      try{
        if(Array.isArray(data.points)){
          const s = tx.objectStore(STORES.points);
          for(const p of data.points){ s.add({ t: Number(p.t), lat: Number(p.lat), lon: Number(p.lon), acc: p.acc != null ? Number(p.acc) : null, speedMs: p.speedMs != null ? Number(p.speedMs) : null }); }
        }
        if(Array.isArray(data.rides)){
          const s = tx.objectStore(STORES.rides);
          for(const r of data.rides){ s.add({ start: Number(r.start), end: Number(r.end), distanceKm: Number(r.distanceKm)||0, durationMs: Number(r.durationMs)||0 }); }
        }
        if(Array.isArray(data.meta)){
          const s = tx.objectStore(STORES.meta);
          for(const m of data.meta){ if(m && m.key !== undefined) s.put({ key: m.key, value: m.value }); }
        }
      }catch(e){ tx.abort(); reject(e); return; }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('import aborted'));
    });
  }

  async function clearAll(){
    // Borra todas las stores
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORES.points, STORES.rides, STORES.meta], 'readwrite');
      tx.objectStore(STORES.points).clear();
      tx.objectStore(STORES.rides).clear();
      tx.objectStore(STORES.meta).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('clear aborted'));
    });
  }

  // Exponer API
  const API = {
    openDB,
    addPoint,
    addPointsBulk,
    getPointsByPeriod,
    clearPoints,
    addRide,
    getAllRides,
    getRidesByPeriod,
    clearRides,
    setMeta,
    getMeta,
    exportAll,
    importAll,
    clearAll,
  };

  global.MotoDB = API;
})(window);
