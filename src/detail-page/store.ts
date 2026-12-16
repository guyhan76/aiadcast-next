import type {PlanInput} from './ai-plan.ts';
import type {CardPhoto} from './cards.ts';
import type {DetailPage} from './schema.ts';

function keepsShots(before:DetailPage,after:DetailPage) {
  return before.images.every((im,i)=>{
    const pos=before.resumePositions?.[i]??i;
    const next=after.resumePositions?after.resumePositions.indexOf(pos):pos;
    return im.src===after.images[next]?.src;
  });
}

// 상세페이지 저장(이 기기, IndexedDB). 저장할 때마다 버전을 남기고 최근 20개까지 되돌릴 수 있다.
// 서버 완성본을 가져와도 수정 이력은 이 기기에만 보관한다. 계정별 [scope, id] 키를 쓴다.
// 목록은 요약 저장소만 읽는다(사진이 든 버전 본문은 문서를 열 때만 읽는다).

export type DetailVersion = {at: string; note: string; page: DetailPage};
export type DetailRecord = {id: string; scope: string; name: string; updatedAt: string; versions: DetailVersion[]};
export type DetailSummary = {id: string; scope: string; name: string; updatedAt: string; versions: number};

export const maxVersions = 20;
const DB = 'aiadcast-detail-pages', PAGES = 'pages', SUMMARIES = 'summaries';

let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PAGES, {keyPath: ['scope', 'id']});
      request.result.createObjectStore(SUMMARIES, {keyPath: ['scope', 'id']}).createIndex('scope', 'scope');
    };
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); connection = undefined; }; resolve(db); };
    request.onerror = () => { connection = undefined; reject(request.error); };
  });
  return connection;
}

/** 새 버전을 앞에 붙인다. 내용이 직전 버전과 같으면 버전을 늘리지 않고 시각만 바꾼다. */
export function withVersion(record: DetailRecord | undefined, scope: string, page: DetailPage, note: string, now = new Date().toISOString()): DetailRecord {
  const versions = record?.versions ?? [];
  const same = versions[0] && JSON.stringify(versions[0].page) === JSON.stringify(page);
  const next = same ? [{...versions[0], at: now}, ...versions.slice(1)] : [{at: now, note, page: structuredClone(page)}, ...versions].slice(0, maxVersions);
  return {id: page.projectId, scope, name: page.product.name || '이름 없는 상세페이지', updatedAt: now, versions: next};
}

const summaryOf = (r: DetailRecord): DetailSummary => ({id: r.id, scope: r.scope, name: r.name, updatedAt: r.updatedAt, versions: r.versions.length});

/** 읽기·버전 추가·쓰기를 한 트랜잭션에서 처리해, 동시에 저장해도 버전 이력이 덮이지 않는다. */
export async function savePage(scope: string, page: DetailPage, note = '저장', received?: string, options?: {restoreAt?: string; extendDraft?:boolean; completedDraft?:string}): Promise<DetailRecord> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const t = db.transaction([PAGES, SUMMARIES], 'readwrite');
    let record: DetailRecord;
    const read = t.objectStore(PAGES).get([scope, page.projectId]);
    read.onsuccess = () => {
      // Another tab may have saved a full-resolution edit while the GET was in flight.
      const last:DetailVersion|undefined=read.result?.versions?.[0];
      // A later interruption can advance the original automatic draft. It
      // must never overwrite a member edit or a different prefix.
      const extend=options?.extendDraft && last?.note==='중단된 화보 초안' &&
        last.page.images.length<page.images.length && keepsShots(last.page,page);
      if (options?.restoreAt && read.result && !extend) {
        record = read.result;
        return;
      }
      // A running shoot can advance after every delivery. Keep one automatic
      // copy, not an ever-growing stack of all the same full-size originals.
      const previous:DetailRecord|undefined=read.result;
      const replace=extend && previous?.versions.every(v=>v.note==='중단된 화보 초안');
      record = withVersion(replace?undefined:previous, scope, page, note, options?.restoreAt);
      t.objectStore(PAGES).put(record);
      t.objectStore(SUMMARIES).put(summaryOf(record));
      if (received) t.objectStore(PAGES).delete([scope, '~' + received]);
      // Retire only this order's untouched automatic checkpoint, atomically
      // with the full save. A partial export or edited draft is independent.
      const id=options?.completedDraft;
      if(id && /^dd[0-9a-f]{32}$/.test(id) && id!==page.projectId){
        const pending=t.objectStore(PAGES).get([scope,id]);
        pending.onsuccess=()=>{
          const draft:DetailRecord|undefined=pending.result;
          if(!draft?.versions.length || !draft.versions.every(v=>v.note==='중단된 화보 초안'))return;
          const checkpoint=draft.versions[0].page;
          if(checkpoint.resumeCount!==page.images.length || !keepsShots(checkpoint,page))return;
          t.objectStore(PAGES).delete([scope,id]);
          t.objectStore(SUMMARIES).delete([scope,id]);
        };
      }
    };
    t.oncomplete = () => resolve(record);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

export async function loadRecord(scope: string, id: string): Promise<DetailRecord | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const r = db.transaction(PAGES).objectStore(PAGES).get([scope, id]);
    r.onsuccess = () => resolve(r.result as DetailRecord | undefined);
    r.onerror = () => reject(r.error);
  });
}

export async function listPages(scope: string): Promise<DetailSummary[]> {
  const db = await database();
  const all = await new Promise<DetailSummary[]>((resolve, reject) => {
    const r = db.transaction(SUMMARIES).objectStore(SUMMARIES).index('scope').getAll(scope);
    r.onsuccess = () => resolve(r.result as DetailSummary[]);
    r.onerror = () => reject(r.error);
  });
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function removePage(scope: string, id: string) {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([PAGES, SUMMARIES], 'readwrite');
    t.objectStore(PAGES).delete([scope, id]);
    t.objectStore(SUMMARIES).delete([scope, id]);
    t.oncomplete = () => resolve();
    t.onerror = t.onabort = () => reject(t.error);
  });
}

// Request receipts are private to this device and sign-in scope. Keep the
// originals until the preview has committed in the same IDB transaction.
export type Receipt = {reviewFailed?: boolean; requestId: string; input: PlanInput; photos: CardPhoto[]; projectId?: string};

export async function writeReceipt(scope: string, value: Receipt) {
  const db = await database();
  await new Promise<void>((done, fail) => {
    const t = db.transaction(PAGES, 'readwrite');
    t.objectStore(PAGES).put({id: '~' + value.requestId, scope, receipt: value});
    t.oncomplete = () => done();
    t.onabort = t.onerror = () => fail(t.error);
  });
}
export async function readReceipt(scope: string, requestId: string): Promise<Receipt | undefined> {
  const db = await database();
  return new Promise((done, fail) => {
    const r = db.transaction(PAGES).objectStore(PAGES).get([scope, '~' + requestId]);
    r.onsuccess = () => done(r.result?.receipt);
    r.onerror = () => fail(r.error);
  });
}
export async function receiptIds(scope: string): Promise<string[]> {
  const db = await database();
  return new Promise((done, fail) => {
    const r = db.transaction(PAGES).objectStore(PAGES).getAllKeys(IDBKeyRange.bound([scope,'~dp'],[scope,'~dq'],false,true));
    r.onsuccess = () => done(r.result.map(k => String((k as string[])[1]).slice(1)));
    r.onerror = () => fail(r.error);
  });
}
export const discardReceipt = (scope: string, id: string) => removePage(scope, '~' + id);
