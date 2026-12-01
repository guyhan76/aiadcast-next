import {apiRequest} from './generation-client';
import {storageNamespace} from './beta-session';
import {videoDraft} from './VideoDurationEditor';
import {promptBrief} from './video-prompt';
import {requestAiVideo} from './video-ai-client';
import {readShortformSource} from './shortform-media';
import {shortformCapability,renderShortform} from './shortform-render';
import {createShortformDraft} from './shortform';
import {createFeedMotionOverlay} from './feed-motion-overlay';
import {assertMotionTransition,motionInputIssue,motionDirections,motionV2Quote,motionV2Seconds,motionV2Size,validMotionRecord,type MotionRecord,type MotionInput,type MotionAccess} from './feed-motion-v2';

const dbName='aiadcast-feed-motion-v2',storeName='requests';
const layout='feed-center-light' as const;
function current(owner:string,signal?:AbortSignal){
 signal?.throwIfAborted();if(storageNamespace()!==owner)throw Error('SESSION_CHANGED');
}
async function database(){
 return new Promise<IDBDatabase>((resolve,reject)=>{
  const open=indexedDB.open(dbName,1);
  open.onupgradeneeded=()=>open.result.createObjectStore(storeName);
  open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);open.onblocked=()=>reject(Error('MOTION_STORAGE'));
 });
}
async function transaction<T>(owner:string,mutate:(record:MotionRecord|undefined,store:IDBObjectStore)=>T,write=false):Promise<T>{
 current(owner);const db=await database();
 try{
  current(owner);
  return await new Promise<T>((resolve,reject)=>{
   const tx=db.transaction(storeName,write?'readwrite':'readonly'),store=tx.objectStore(storeName);
   let result:T,problem:unknown;
   const request=store.get(owner);
   request.onsuccess=()=>{
    try{
     current(owner);
     const record=request.result;
     if(record!==undefined&&!validMotionRecord(record,owner))throw Error('MOTION_STORAGE');
     result=mutate(record,store);
    }catch(error){problem=error;tx.abort();}
   };
   tx.oncomplete=()=>resolve(result);
   tx.onerror=tx.onabort=()=>reject(problem??tx.error??Error('MOTION_STORAGE'));
  });
 }finally{db.close();}
}
export const loadMotionRecord=(owner:string)=>transaction(owner,r=>r);
// A committed claim precedes the first POST. Two tabs cannot claim the same
// owner simultaneously. Uncertain requests are never silently overwritten.
export async function claimMotion(owner:string,input:MotionInput,credits:number){
 const record:MotionRecord={version:2,id:crypto.randomUUID(),owner,input:structuredClone(input),credits,phase:'submitted'};
 if(!validMotionRecord(record,owner))throw Error('MOTION_INPUT');
 return transaction(owner,(prior,store)=>{if(prior)throw Error('MOTION_ACTIVE');store.add(record,owner);return record;},true);
}
export async function clearMotion(owner:string,expectedId:string){
 return transaction(owner,(record,store)=>{
  if(!record)return undefined;
  if(record.id!==expectedId)return record;
  if(record.phase!=='ready'&&record.phase!=='failed')throw Error('MOTION_ACTIVE');
  store.delete(owner);
  return undefined;
 },true);
}
async function transition(previous:MotionRecord,next:MotionRecord){
 const owner=previous.owner;
 return transaction(owner,(actual,store)=>{
  if(!actual||actual.id!==previous.id||actual.phase!==previous.phase)throw Error('MOTION_ACTIVE');
  // Carry the exact stored snapshot rather than trusting a stale caller.
  const updated={...actual,phase:next.phase,motion:next.motion,result:next.result};
  assertMotionTransition(actual,updated,owner);store.put(updated,owner);return updated;
 },true);
}
async function overlay(input:MotionInput,signal:AbortSignal){
 return createFeedMotionOverlay({layout,title:input.title,subtitle:input.caption,logo:input.logo,signal});
}
export async function prepareMotion(input:MotionInput,owner:string,signal:AbortSignal){
 current(owner,signal);const issue=motionInputIssue(input);if(issue)throw Error(issue);
 for(const file of [...input.photos,...(input.logo?[input.logo]:[])]){
  const source=await readShortformSource(file,signal);if(source.kind!=='image')throw Error('MOTION_PHOTOS');
 }
 await overlay(input,signal);current(owner,signal);
 const status=await apiRequest<MotionAccess>('/api/status',undefined,signal),credits=motionV2Quote(status);
 if(!(await shortformCapability(signal)).available)throw Error('MOTION_RENDER');
 current(owner,signal);return credits;
}
export async function executeMotion(record:MotionRecord,recoverOnly:boolean,signal:AbortSignal,onRecord:(r:MotionRecord)=>void,onStage:(stage:'video'|'compose')=>void){
 const owner=record.owner;current(owner,signal);
 let next=record;
 if(next.phase==='submitted'){
  onStage('video');
  const {input}=next,sources=input.photos.map(media=>({name:media.name,media,kind:'image' as const}));
  const base={...videoDraft(sources,{kind:input.kind,style:input.kind==='product'?'product':'service',title:input.title,description:input.direction,emphasis:'',contact:''}),ratio:'16:9' as const,aiMusic:false,aiVoice:false};
  const {shots}=motionDirections(input);
  const draft={...base,review:{briefKey:JSON.stringify(promptBrief(base,motionV2Seconds)),sources,shots,captions:['','',''] as [string,string,string],showCaptions:false,music:false,voice:false,musicMood:'',narration:'',contact:''}};
  let blob:Blob;
  try{
   blob=await requestAiVideo(draft,motionV2Seconds,signal,()=>{},[],next.credits,undefined,next.id,recoverOnly,'feed-motion');
  }catch(error){
   // Only an authoritative failed job unlocks a new request. A missing receipt,
   // network failure, or local cancellation is not proof of non-admission.
   if(!signal.aborted&&storageNamespace()===owner){
    try{
     const status=await apiRequest<{state:string}>('/api/videos/'+encodeURIComponent(next.id),undefined,signal);
     current(owner,signal);
     if(status.state==='failed'){next=await transition(next,{...next,phase:'failed'});onRecord(next);}
    }catch{/* Keep the submitted claim. */}
   }
   throw error;
  }
  current(owner,signal);
  const motion=new File([blob],'motion-'+next.id+'.mp4',{type:'video/mp4'});
  next=await transition(next,{...next,phase:'motion-ready',motion});onRecord(next);
 }
 if(next.phase==='motion-ready'){
  current(owner,signal);onStage('compose');
  const source=await readShortformSource(next.motion!,signal);
  if(source.kind!=='video'||!source.mediaDuration||Math.abs(source.mediaDuration-motionV2Seconds)>.6)throw Error('MOTION_DURATION');
  const fixed=await overlay(next.input,signal);
  const draft={...createShortformDraft('4:5'),title:next.input.title,highlights:next.input.caption,layout,motion:'still' as const,sound:false,sources:[{...source,start:0,duration:Math.min(motionV2Seconds,source.mediaDuration)}],cta:[]};
  const result=await renderShortform(draft,signal,undefined,fixed);
  const verified=await readShortformSource(result,signal);
  if(verified.kind!=='video'||verified.width!==motionV2Size.width||verified.height!==motionV2Size.height||!verified.mediaDuration||Math.abs(verified.mediaDuration-motionV2Seconds)>.6)throw Error('MOTION_OUTPUT');
  current(owner,signal);next=await transition(next,{...next,phase:'ready',result});onRecord(next);
 }
 return next;
}
