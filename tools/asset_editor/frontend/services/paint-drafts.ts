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
export async function writePaintDraft(project: string, artwork: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("paint-drafts", "readwrite");
    transaction.objectStore("paint-drafts").put(artwork, project);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Draft saving was interrupted."));
    transaction.onerror = () => reject(transaction.error);
  });
}
