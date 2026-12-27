// IndexedDB storage. Everything stays on this device.
const DB_NAME = 'rounds';
const DB_VERSION = 1;

export const DEFAULT_FOLDERS = [
  { id: 'daf', name: 'DAF', color: '#0a5cff', order: 1 },
  { id: 'kih', name: 'KIH', color: '#e6261f', order: 2 },
  { id: 'asush', name: 'ASUSH', color: '#e09600', order: 3 },
  { id: 'demerdash', name: 'DEMERDASH', color: '#00a05a', order: 4 },
  { id: 'clinic', name: 'My Clinic', color: '#5b3fd6', order: 5 },
];

let dbp;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains('folders')) {
        const s = db.createObjectStore('folders', { keyPath: 'id' });
        DEFAULT_FOLDERS.forEach(f => s.put(f));
      }
      if (!db.objectStoreNames.contains('patients')) {
        const s = db.createObjectStore('patients', { keyPath: 'id' });
        s.createIndex('folderId', 'folderId');
      }
      if (!db.objectStoreNames.contains('notes')) {
        const s = db.createObjectStore('notes', { keyPath: 'id' });
        s.createIndex('patientId', 'patientId');
        s.createIndex('status', 'status');
      }
      tx.onerror = () => reject(tx.error);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap(req) {
  return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export async function all(name) { return wrap((await store(name)).getAll()); }
export async function get(name, id) { return wrap((await store(name)).get(id)); }
export async function put(name, obj) { await wrap((await store(name, 'readwrite')).put(obj)); return obj; }
export async function del(name, id) { return wrap((await store(name, 'readwrite')).delete(id)); }
export async function byIndex(name, index, value) {
  return wrap((await store(name)).index(index).getAll(value));
}

export async function folders() {
  return (await all('folders')).sort((a, b) => a.order - b.order);
}

export async function deletePatient(id) {
  const notes = await byIndex('notes', 'patientId', id);
  const db = await open();
  const tx = db.transaction(['notes', 'patients'], 'readwrite');
  notes.forEach(n => tx.objectStore('notes').delete(n.id));
  tx.objectStore('patients').delete(id);
  return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
}

// ---- Backup ----
const b64 = blob => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob);
});
const unb64 = async dataUrl => (await fetch(dataUrl)).blob();

export async function exportAll() {
  const out = { app: 'rounds', version: 1, exportedAt: new Date().toISOString(), folders: [], patients: [], notes: [] };
  out.folders = await all('folders');
  for (const p of await all('patients')) out.patients.push({ ...p, labelPhoto: p.labelPhoto ? await b64(p.labelPhoto) : null });
  for (const n of await all('notes')) out.notes.push({ ...n, audio: n.audio ? await b64(n.audio) : null });
  return new Blob([JSON.stringify(out)], { type: 'application/json' });
}

export async function importAll(file) {
  const data = JSON.parse(await file.text());
  if (data.app !== 'rounds') throw new Error('This is not a Rounds backup file.');
  let p = 0, n = 0;
  for (const f of data.folders || []) await put('folders', f);
  for (const x of data.patients || []) { await put('patients', { ...x, labelPhoto: x.labelPhoto ? await unb64(x.labelPhoto) : null }); p++; }
  for (const x of data.notes || []) {
    const status = x.status === 'working' ? 'pending' : x.status;
    await put('notes', { ...x, status, audio: x.audio ? await unb64(x.audio) : null }); n++;
  }
  return { patients: p, notes: n };
}
