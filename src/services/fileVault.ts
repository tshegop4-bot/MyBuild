/**
 * Local IndexedDB blob store for uploaded compliance certificates & PDFs/images.
 * Authoritative metadata lives in Cloud SQL; binary files remain client-local for fast
 * offline previews without bloating server storage.
 */

const DB_NAME = 'buildnbloom_compliance_vault';
const LEGACY_DB_NAME = 'frameline_compliance_vault';
const STORE_NAME = 'documents';

function openVaultDb(dbName = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function storeComplianceFileBlob(docId: string, file: File): Promise<void> {
  try {
    const db = await openVaultDb(DB_NAME);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(file, docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal if IndexedDB is restricted
  }
}

async function readFromDb(dbName: string, docId: string): Promise<Blob | null> {
  try {
    const db = await openVaultDb(dbName);
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(docId);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

export async function getComplianceFileBlob(docId: string): Promise<Blob | null> {
  const current = await readFromDb(DB_NAME, docId);
  if (current) return current;
  return readFromDb(LEGACY_DB_NAME, docId);
}

export async function deleteComplianceFileBlob(docId: string): Promise<void> {
  for (const name of [DB_NAME, LEGACY_DB_NAME]) {
    try {
      const db = await openVaultDb(name);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(docId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Non-fatal
    }
  }
}
