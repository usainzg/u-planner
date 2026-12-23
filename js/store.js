// Saved routes and the unsaved draft, in this browser's IndexedDB.
let opening;
function db() {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('u-planner', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('routes', { keyPath: 'id' });
      r.result.createObjectStore('draft');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return opening;
}
async function run(store, mode, action) {
  const tx = (await db()).transaction(store, mode);
  const req = action(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const listRoutes = async () =>
  (await run('routes', 'readonly', (s) => s.getAll())).sort((a, b) => b.updated - a.updated);
export const saveRoute = (route) => run('routes', 'readwrite', (s) => s.put(route));
export const deleteRoute = (id) => run('routes', 'readwrite', (s) => s.delete(id));
export const loadDraft = () => run('draft', 'readonly', (s) => s.get('current'));
export const saveDraft = (draft) => run('draft', 'readwrite', (s) => s.put(draft, 'current'));
