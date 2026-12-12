import {isCardPage, type CardPage} from './cards.ts';

// 카드형 상세페이지 저장(이 기기, IndexedDB). 계정이 섞이지 않도록 [scope, id] 를 키로 쓴다.

export type CardSummary = {id: string; name: string; updatedAt: string; cover?: string};
type Row = {scope: string; id: string; page: CardPage};
const DB = 'aiadcast-detail-cards', PAGES = 'pages';

let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(PAGES, {keyPath: ['scope', 'id']}).createIndex('scope', 'scope'); };
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); connection = undefined; }; resolve(db); };
    request.onerror = () => { connection = undefined; reject(request.error); };
  });
  return connection;
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return database().then(db => new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(PAGES, mode);
    const r = work(t.objectStore(PAGES));
    t.oncomplete = () => resolve(r ? r.result : undefined);
    t.onerror = t.onabort = () => reject(t.error);
  }));
}

export async function saveCards(scope: string, page: CardPage): Promise<void> {
  await run('readwrite', s => { s.put({scope, id: page.id, page} satisfies Row); });
}

export async function loadCards(scope: string, id: string): Promise<CardPage | undefined> {
  const row = await run<Row>('readonly', s => s.get([scope, id]));
  return row && isCardPage(row.page) ? row.page : undefined;
}

export async function listCards(scope: string): Promise<CardSummary[]> {
  const rows = (await run<Row[]>('readonly', s => s.index('scope').getAll(scope))) ?? [];
  return rows.filter(r => isCardPage(r.page))
    .map(r => ({id: r.id, name: r.page.name, updatedAt: r.page.updatedAt, cover: r.page.photos[0]?.src}))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function removeCards(scope: string, id: string): Promise<void> {
  await run('readwrite', s => { s.delete([scope, id]); });
}
