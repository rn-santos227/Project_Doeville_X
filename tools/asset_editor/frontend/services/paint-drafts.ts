// Drafts stay on this computer. The project source is only changed by an explicit import.
let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("doeville-studio", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("paint-drafts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
    request.onblocked = () => { database = undefined; reject(new Error("Close other studio tabs to enable draft saving.")); };
  });
}
export async function readPaintDraft(project: string): Promise<string | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("paint-drafts").objectStore("paint-drafts").get(project);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export type CopyKind = "Autosave" | "Snapshot" | "Frame sheet";
export interface RecoveryCopy { kind: CopyKind; time: number; id: string; }
const limits = { Autosave: 5, Snapshot: 3, "Frame sheet": 3 };

function range(project: string, kind: CopyKind) {
  return IDBKeyRange.bound([project, kind], [project, kind, []]);
}
function transactionDone(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Draft saving was interrupted."));
  });
}

export function expiredCopies(keys: IDBValidKey[], kind: CopyKind, id: string) {
  const existing = keys.filter(key => Array.isArray(key) && key[3] !== id);
  return keys.filter(key => Array.isArray(key) && key[3] === id)
    .concat(existing.slice(0, Math.max(0, existing.length + 1 - limits[kind])));
}

// The live draft retains its legacy string key. Array keys isolate backups
// without upgrading the database or loading large pixel buffers to list them.
export async function saveCopy(project: string, artwork: string, kind: CopyKind, id: string = crypto.randomUUID()) {
  const db = await openDatabase();
  const tx = db.transaction("paint-drafts", "readwrite");
  const store = tx.objectStore("paint-drafts");
  const keys = store.getAllKeys(range(project, kind));
  keys.onsuccess = () => {
    for (const key of expiredCopies(keys.result, kind, id)) store.delete(key);
    store.put(artwork, [project, kind, Date.now(), id]);
  };
  return transactionDone(tx);
}

export async function writePaintDraft(project: string, artwork: string) {
  const db = await openDatabase();
  const tx = db.transaction("paint-drafts", "readwrite");
  const store = tx.objectStore("paint-drafts");
  const timestamp = store.get([project, "saved-at"]);
  const get = store.get(project);
  get.onsuccess = () => {
    if (get.result === artwork) return;
    if (get.result) {
      const keys = store.getAllKeys(range(project, "Autosave"));
      keys.onsuccess = () => {
        const id = crypto.randomUUID();
        for (const key of expiredCopies(keys.result, "Autosave", id)) store.delete(key);
        store.put(get.result, [project, "Autosave", timestamp.result ?? Date.now(), id]);
      };
    }
    store.put(Date.now(), [project, "saved-at"]);
    store.put(artwork, project);
  };
  return transactionDone(tx);
}

export async function listCopies(project: string): Promise<RecoveryCopy[]> {
  const db = await openDatabase();
  const store = db.transaction("paint-drafts").objectStore("paint-drafts");
  const keys = store.getAllKeys(IDBKeyRange.bound([project], [project, []]));
  return new Promise((resolve, reject) => {
    keys.onsuccess = () => resolve((keys.result as [string, CopyKind, number, string][])
      .filter(key => key.length === 4)
      .map(([,kind,time,id]) => ({ kind, time, id })).sort((a,b) => b.time-a.time));
    keys.onerror = () => reject(keys.error);
  });
}

export async function readCopy(project: string, copy: RecoveryCopy): Promise<string> {
  const db = await openDatabase();
  const get = db.transaction("paint-drafts").objectStore("paint-drafts").get([project, copy.kind, copy.time, copy.id]);
  return new Promise((resolve, reject) => {
    get.onsuccess = () => get.result ? resolve(get.result) : reject(new Error("This copy has expired. Reopen recovery."));
    get.onerror = () => reject(get.error);
  });
}

export async function removeFrameCopy(project: string, id: string) {
  const db = await openDatabase();
  const tx = db.transaction("paint-drafts", "readwrite");
  const store = tx.objectStore("paint-drafts");
  const keys = store.getAllKeys(range(project, "Frame sheet"));
  keys.onsuccess = () => {
    for (const key of keys.result) if (Array.isArray(key) && key[3] === id) store.delete(key);
  };
  return transactionDone(tx);
}
