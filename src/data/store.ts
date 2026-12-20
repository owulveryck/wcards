import type { Card } from './card';

interface Entry { card: Card }

let opening: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('wcards', 3);
    req.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) req.result.createObjectStore('cards', { keyPath: 'card.id' });
      if (e.oldVersion < 2) req.result.createObjectStore('kv');
      if (e.oldVersion === 1 || e.oldVersion === 2) {
        // Versions liées à Drive : appliquer les suppressions en attente, garder le reste.
        const cursor = req.transaction!.objectStore('cards').openCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          const { card, pending } = c.value as Entry & { pending?: string };
          if (pending === 'delete') c.delete();
          else c.update({ card });
          c.continue();
        };
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Laisse la place à une version plus récente ouverte ailleurs.
      db.onversionchange = () => {
        db.close();
        opening = undefined;
      };
      db.onclose = () => (opening = undefined);
      resolve(db);
    };
    req.onerror = () => {
      opening = undefined;
      reject(req.error);
    };
  }));
}

async function run<T>(name: 'cards' | 'kv', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const tx = (await open()).transaction(name, mode);
  const req = fn(tx.objectStore(name));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Stockage interrompu'));
  });
}

export const store = {
  all: async (): Promise<Card[]> => (await run('cards', 'readonly', (s) => s.getAll() as IDBRequest<Entry[]>)).map((e) => e.card),
  /** Toutes les cartes sont écrites, ou aucune. */
  put: (...cards: Card[]): Promise<void> => run('cards', 'readwrite', (s) => {
    for (const card of cards) s.put({ card } satisfies Entry);
  }),
  remove: (id: string): Promise<void> => run('cards', 'readwrite', (s) => void s.delete(id)),
  get: <T>(key: string): Promise<T | undefined> => run('kv', 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>),
  set: async (key: string, value: unknown): Promise<void> => void (await run('kv', 'readwrite', (s) => s.put(value, key))),
  async clear(): Promise<void> {
    await run('cards', 'readwrite', (s) => void s.clear());
    await run('kv', 'readwrite', (s) => void s.clear());
  },
};
