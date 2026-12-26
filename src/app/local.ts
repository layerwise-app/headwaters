// The family that lives in this browser until someone signs up.

import type { Change, Family } from '~/domain/types';

export type LocalFamily = { family: Family; changes: Change[]; me: string };

const NAME = 'headwaters';
const STORE = 'family';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Null when nothing was started here, or when storage is switched off. */
export async function readLocal(): Promise<LocalFamily | null> {
  try {
    return (await run<LocalFamily | undefined>('readonly', (store) => store.get('mine'))) ?? null;
  } catch {
    return null;
  }
}
export async function writeLocal(value: LocalFamily): Promise<void> {
  await run('readwrite', (store) => store.put(value, 'mine'));
}
export async function clearLocal(): Promise<void> {
  await run('readwrite', (store) => store.delete('mine'));
}
