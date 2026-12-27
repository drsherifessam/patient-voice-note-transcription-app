// Voice notes shared into Rounds from other apps (WhatsApp, Telegram, Files…), waiting to be filed.
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('rounds-inbox', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction('items', mode);
    const r = fn(tx.objectStore('items'));
    tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error);
  });
}
export const list = async () => ((await run('readonly', s => s.getAll())) || []).sort((a, b) => a.receivedAt - b.receivedAt);
export const remove = id => run('readwrite', s => s.delete(id));
export const add = item => run('readwrite', s => s.put(item));
