// IndexedDB blob store living in the extension origin.
// Accessible from: side panel, background service worker, bridge.html iframe.
import type { StoredFileRef } from './types';

const DB_NAME = 'content-publisher';
const DB_VERSION = 1;
const STORE = 'files';

interface FileRecord {
  id: string;
  blob: Blob;
  name: string;
  type: string;
  size: number;
  createdAt: number;
}

let dbPromise: Promise<IDBDatabase> | undefined;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export function newId(prefix = 'f'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function putFile(blob: Blob, name: string, extra: Partial<StoredFileRef> = {}): Promise<StoredFileRef> {
  const id = newId('file');
  const rec: FileRecord = { id, blob, name, type: blob.type || guessMime(name), size: blob.size, createdAt: Date.now() };
  await tx('readwrite', (s) => s.put(rec));
  return { id, name, type: rec.type, size: rec.size, ...extra };
}

export async function getFile(id: string): Promise<File | undefined> {
  const rec = await tx<FileRecord | undefined>('readonly', (s) => s.get(id) as IDBRequest<FileRecord | undefined>);
  if (!rec) return undefined;
  return new File([rec.blob], rec.name, { type: rec.type, lastModified: rec.createdAt });
}

export async function deleteFile(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

export async function listFileIds(): Promise<string[]> {
  const keys = await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
  return keys.map(String);
}

/** Delete blobs not referenced by any package. */
export async function garbageCollect(referenced: Set<string>): Promise<number> {
  const ids = await listFileIds();
  let n = 0;
  for (const id of ids) {
    if (!referenced.has(id)) {
      await deleteFile(id);
      n++;
    }
  }
  return n;
}

export function guessMime(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const map: Record<string, string> = {
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    m4v: 'video/x-m4v',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    json: 'application/json',
  };
  return map[ext] ?? 'application/octet-stream';
}
