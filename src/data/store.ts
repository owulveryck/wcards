import type { Card } from './card';

/** pending : changement local pas encore envoyé vers Drive. */
export interface Entry {
  card: Card;
  pending?: 'save' | 'delete';
}

let opening: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('wcards', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('cards', { keyPath: 'card.id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = undefined;
      reject(req.error);
    };
  }));
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const tx = (await open()).transaction('cards', mode);
  const req = fn(tx.objectStore('cards'));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const all = (): Promise<Entry[]> => run('readonly', (s) => s.getAll() as IDBRequest<Entry[]>);
export const put = (e: Entry): Promise<unknown> => run('readwrite', (s) => s.put(e));
export const clear = (): Promise<unknown> => run('readwrite', (s) => s.clear());

/** Remplace tout en une transaction : jamais d'état intermédiaire. */
export const replaceAll = (entries: Entry[]): Promise<void> =>
  run('readwrite', (s) => {
    s.clear();
    for (const e of entries) s.put(e);
  });
