import {storageNamespace} from './beta-session';
import type {ShortformDraft} from './shortform';

let connection:Promise<IDBDatabase>|undefined;
function database(){
  if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('aiadcast-shortform-drafts',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('drafts');
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();connection=undefined;};resolve(db);};
    request.onerror=()=>{connection=undefined;reject(request.error);};
  });
  return connection;
}
export async function loadShortformDraft(scope=storageNamespace()):Promise<ShortformDraft|undefined> {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const read=db.transaction('drafts').objectStore('drafts').get(scope);
    read.onsuccess=()=>{const value=read.result;resolve(value?.version===1&&Array.isArray(value.sources)&&Array.isArray(value.cta)?value:undefined);};
    read.onerror=()=>reject(read.error);
  });
}
let pending=0,failed=false;
const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
export async function saveShortformDraft(draft:ShortformDraft,scope=storageNamespace()):Promise<void> {
  const snapshot=structuredClone(draft);
  if(++pending===1)window.addEventListener('beforeunload',protect);
  try {
    const db=await database();
    await new Promise<void>((resolve,reject)=>{
      const transaction=db.transaction('drafts','readwrite');transaction.objectStore('drafts').put(snapshot,scope);
      transaction.oncomplete=()=>resolve();transaction.onerror=transaction.onabort=()=>reject(transaction.error);
    });failed=false;
  }catch(error){failed=true;throw error;}
  finally{if(--pending===0&&!failed)window.removeEventListener('beforeunload',protect);}
}
