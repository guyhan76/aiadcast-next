import {storageNamespace} from './beta-session';
import {loadShortformDraft,saveShortformDraft} from './shortform-storage';
import type {ShortformDraft} from './shortform';
import type {FeedDraft} from './feed-motion-create';
import {furthestStep,freshMotion,posterFile,restoreMotion,asStored,type MotionDraft} from './motion-ad-create';

/** 모션 작업 보관함. 만드는 화면은 한 작업만 들고 있으므로, 크레딧을 쓴 작업은 여기에 하나씩 따로 남긴다. */
export type MotionKind='ad'|'own';
export type MotionCard={scope:string;id:string;kind:MotionKind;name:string;createdAt:string;updatedAt:string;state:'working'|'image'|'video';thumb?:string;/** 서버가 24시간 보관하는 원본 영상의 번호. */clipId?:string};
const slotOf=(kind:MotionKind,scope:string)=>scope+(kind==='own'?'::feed-motion':'::motion-ad');
export const motionHash=(card:Pick<MotionCard,'kind'|'id'>)=>'#feed-motion?'+(card.kind==='own'?'own=1&':'')+'ad='+encodeURIComponent(card.id);

let connection:Promise<IDBDatabase>|undefined;
function database(){
 connection??=new Promise<IDBDatabase>((resolve,reject)=>{
  const r=indexedDB.open('aiadcast-motion-library',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('cards',{keyPath:['scope','id']}).createIndex('scope','scope');r.result.createObjectStore('drafts');};
  r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();connection=undefined;};resolve(db);};
  r.onerror=()=>{connection=undefined;reject(r.error);};
 });
 return connection;
}
async function write(work:(tx:IDBTransaction)=>void){
 const db=await database();
 await new Promise<void>((resolve,reject)=>{const tx=db.transaction(['cards','drafts'],'readwrite');tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error);work(tx);});
}
async function read<T>(store:'cards'|'drafts',ask:(s:IDBObjectStore)=>IDBRequest):Promise<T>{
 const db=await database();
 return new Promise((resolve,reject)=>{const r=ask(db.transaction(store).objectStore(store));r.onsuccess=()=>resolve(r.result as T);r.onerror=()=>reject(r.error);});
}
export const listMotions=async(scope=storageNamespace())=>(await read<MotionCard[]>('cards',s=>s.index('scope').getAll(scope))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
export const readMotion=(scope:string,id:string)=>read<unknown>('drafts',s=>s.get([scope,id]));

async function small(file:Blob):Promise<string|undefined>{
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();
  const c=document.createElement('canvas'),w=Math.min(360,img.naturalWidth);c.width=w;c.height=Math.round(img.naturalHeight*w/img.naturalWidth);
  c.getContext('2d')?.drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.82);
 }catch{return undefined;}finally{URL.revokeObjectURL(url);}
}
async function store(scope:string,id:string,kind:MotionKind,draft:object,card:Pick<MotionCard,'name'|'state'|'clipId'>,cover?:()=>Promise<Blob|undefined>){
 const old=await read<MotionCard|undefined>('cards',s=>s.get([scope,id])),now=new Date().toISOString();
 let thumb=old?.thumb;
 if(cover){try{const blob=await cover();thumb=blob?await small(blob)??thumb:thumb;}catch{/* 표지가 없어도 작업은 남긴다. */}}
 await write(tx=>{tx.objectStore('drafts').put(draft,[scope,id]);tx.objectStore('cards').put({scope,id,kind,...card,thumb,createdAt:old?.createdAt??now,updatedAt:now} satisfies MotionCard);});
 void navigator.storage?.persist?.().catch(()=>{});
}
const paidMotion=(d:MotionDraft)=>!!(d.still||d.stillOrder);
const paidOwn=(d:FeedDraft)=>!!(d.submitted||d.motionFile||d.finished);

/** 크레딧을 쓴 뒤의 작업만 보관한다. 바뀐 것이 없으면 다시 쓰지 않는다. */
export async function keepMotion(scope:string,d:MotionDraft,before?:MotionDraft){
 if(!paidMotion(d)||before&&before.projectId===d.projectId&&(['still','stillOrder','edits','clipPlan','clip','video'] as const).every(k=>before[k]===d[k]))return;
 const redraw=!!d.still&&(!before||before.projectId!==d.projectId||before.still!==d.still||before.edits!==d.edits);
 await store(scope,d.projectId!,'ad',{...d,step:furthestStep(d)},{name:d.facts.name,state:d.stillOrder||d.clipPlan&&!d.clip?'working':d.video?'video':'image',clipId:d.clipPlan?.requestId},redraw?()=>posterFile(d):undefined);
}
export async function keepOwnMotion(scope:string,d:FeedDraft,before?:FeedDraft){
 if(!paidOwn(d)||before&&before.projectId===d.projectId&&(['submitted','motionFile','finished'] as const).every(k=>before[k]===d[k]))return;
 const photo=d.sources.find(s=>s.kind==='image')?.file;
 await store(scope,d.projectId!,'own',d,{name:d.title,state:d.finished?'video':'working',clipId:d.plan?.requestId},photo?async()=>photo:undefined);
}
/** 이 기능 전에 만들어 한 칸에만 남아 있던 작업도 보관함에 넣는다. */
export async function adoptMotions(scope=storageNamespace()){
 const have=new Set((await listMotions(scope)).map(c=>c.id));
 const ad=restoreMotion(await loadShortformDraft(slotOf('ad',scope)));
 if(paidMotion(ad)&&!have.has(ad.projectId!))await keepMotion(scope,ad);
 const {restoreFeed}=await import('./feed-motion-create'),own=restoreFeed(await loadShortformDraft(slotOf('own',scope)));
 if(paidOwn(own)&&!have.has(own.projectId!))await keepOwnMotion(scope,own);
}
export async function deleteMotion(card:MotionCard){
 // 만드는 화면에 남은 같은 작업이 지운 뒤에 되살아나지 않게 함께 비운다.
 const slot=slotOf(card.kind,card.scope),raw=await loadShortformDraft(slot);
 if(card.kind==='ad'&&raw&&restoreMotion(raw).projectId===card.id)await saveShortformDraft(asStored(freshMotion()),slot);
 if(card.kind==='own'&&raw){const {restoreFeed,freshFeed}=await import('./feed-motion-create');if(restoreFeed(raw).projectId===card.id)await saveShortformDraft(freshFeed() as ShortformDraft,slot);}
 await dropMotion(card.scope,card.id);
}
export const dropMotion=(scope:string,id:string)=>write(tx=>{tx.objectStore('cards').delete([scope,id]);tx.objectStore('drafts').delete([scope,id]);});
