import {storageNamespace} from './beta-session';
import {validMixedCarouselDraft,type MixedCarouselDraft} from './mixed-carousel';

let connection:Promise<IDBDatabase>|undefined;
const recovery=new Map<string,{draft:MixedCarouselDraft}>();
const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
function protectRecovery(){if(recovery.size)window.addEventListener('beforeunload',protect);else window.removeEventListener('beforeunload',protect);}
function database(){
  if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('aiadcast-mixed-carousel-drafts',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('drafts');
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();connection=undefined;};resolve(db);};
    request.onerror=()=>{connection=undefined;reject(request.error);};
  });
  return connection;
}
async function read(key:string):Promise<MixedCarouselDraft|undefined>{
  const db=await database();
  return new Promise((resolve,reject)=>{
    const request=db.transaction('drafts').objectStore('drafts').get(key);
    request.onsuccess=()=>{if(request.result===undefined)resolve(undefined);else if(validMixedCarouselDraft(request.result))resolve(request.result);else reject(Error('MIXED_STORAGE_INVALID'));};
    request.onerror=()=>reject(request.error);
  });
}
export async function loadMixedCarouselDraft(scope=storageNamespace()):Promise<MixedCarouselDraft|undefined>{
  const latest=recovery.get(scope);
  return latest?structuredClone(latest.draft):read('current:'+scope);
}
export function loadPreviousMixedCarouselDraft(scope=storageNamespace()){return read('previous:'+scope);}
export async function saveMixedCarouselDraft(draft:MixedCarouselDraft,scope=storageNamespace()):Promise<void>{
  if(!validMixedCarouselDraft(draft))throw Error('MIXED_STORAGE_INVALID');
  const pending={draft:structuredClone(draft)};
  recovery.set(scope,pending);protectRecovery();
  try{
    const db=await database();
    await new Promise<void>((resolve,reject)=>{
      const transaction=db.transaction('drafts','readwrite'),store=transaction.objectStore('drafts');
      const current=store.get('current:'+scope);
      current.onsuccess=()=>{
        if(validMixedCarouselDraft(current.result)&&current.result.id!==pending.draft.id&&current.result.cards.some(card=>card.source))store.put(current.result,'previous:'+scope);
        store.put(pending.draft,'current:'+scope);
      };
      transaction.oncomplete=()=>resolve();transaction.onerror=transaction.onabort=()=>reject(transaction.error);
    });
    if(recovery.get(scope)===pending)recovery.delete(scope);
  }finally{protectRecovery();}
}
