import {betaSession,storageNamespace} from './beta-session';
import {apiRequest,apiUrl} from './generation-client';
import {offlineDemo} from './demo-mode';
import {hasNativeExport} from './batch-export';

/** 서버가 며칠 동안 맡아 두는 완성본. 중심은 휴대폰 저장이고, 저장을 놓쳤을 때만 여기서 다시 받는다. */
export type ServerResult={id:string;kind:'motion'|'detail';name:string;thumb?:string;bytes:number;saved:boolean;createdAt:string;expiresAt:string};
export type Finished={id:string;kind:ServerResult['kind'];name:string;/** 내용이 바뀌었는지 알아보는 표시 */mark:string;file:()=>Promise<Blob>|Blob;thumb?:()=>Promise<string|undefined>};
/** 이 기기에서 아는 상태. 같은 파일을 여러 번 올리지 않고, 휴대폰에 저장했는지도 함께 기억한다. */
type Known={mark:string;expiresAt?:string;saved?:boolean};

export const fileMark=(file:File)=>[file.name,file.size,file.lastModified].join(':');
/** 휴대폰에서 쓰고 있으면 '휴대폰에 저장', PC에서는 '저장'이라고 쓴다. */
export const onPhone=()=>hasNativeExport()||matchMedia('(pointer:coarse)').matches;
const keyOf=(scope:string,id:string)=>scope+':server-result:'+id;
export function knownResult(id:string,mark?:string,scope=storageNamespace()):Known|undefined{
 try{const k=JSON.parse(localStorage.getItem(keyOf(scope,id))??'null') as Known|null;return k&&(mark===undefined||k.mark===mark)?k:undefined;}catch{return undefined;}
}
const listeners=new Set<()=>void>();
export const watchResults=(changed:()=>void)=>{listeners.add(changed);return()=>{listeners.delete(changed);};};
function remember(scope:string,id:string,value:Known|undefined){
 try{if(value)localStorage.setItem(keyOf(scope,id),JSON.stringify(value));else localStorage.removeItem(keyOf(scope,id));}catch{/* 기억하지 못해도 다음에 다시 확인한다. */}
 listeners.forEach(f=>f());
}
export const daysLeft=(expiresAt:string)=>Math.max(0,Math.ceil((Date.parse(expiresAt)-Date.now())/86_400_000));
export const listServerResults=async(signal?:AbortSignal)=>(await apiRequest<{results:ServerResult[]}>('/api/results',undefined,signal)).results;

let queue:Promise<unknown>=Promise.resolve();
/** 완성본을 한 번만 올린다. 실패해도 화면은 그대로 두고, 이 화면을 다시 열 때 다시 시도한다. */
export function keepOnServer(made:Finished):Promise<void>{
 const scope=storageNamespace(),token=betaSession()?.token;
 const done=()=>{const known=knownResult(made.id,made.mark,scope);return !!(known?.saved||known?.expiresAt);};
 if(!token||offlineDemo()||done())return Promise.resolve();
 // 완성 화면을 바로 떠나도 올리던 것은 마친다. 계정이 바뀌면 멈춘다.
 const stop=new AbortController(),signal=stop.signal,changed=()=>stop.abort();window.addEventListener('aiadcast-session-change',changed);
 const work=queue.then(async()=>{
  signal.throwIfAborted();if(token!==betaSession()?.token||done())return;
  const file=await made.file(),thumb=await made.thumb?.().catch(()=>undefined);
  const meta=new TextEncoder().encode(JSON.stringify({id:made.id,kind:made.kind,name:made.name.slice(0,80),thumb})),length=new DataView(new ArrayBuffer(4));length.setUint32(0,meta.length);
  signal.throwIfAborted();
  const r=await fetch(apiUrl('/api/results'),{method:'POST',redirect:'error',signal,headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream','X-Aiadcast-Client':'local-studio'},body:new Blob([length.buffer,meta,file])});
  if(!r.ok)return;
  const {state,result}=await r.json() as {state:'kept'|'full';result?:ServerResult};
  // 올리는 사이 휴대폰에 저장했으면 그 표시를 지우지 않는다.
  if(state==='kept'&&result&&scope===storageNamespace()){const now=knownResult(made.id,made.mark,scope);remember(scope,made.id,{mark:made.mark,expiresAt:result.expiresAt,saved:now?.saved||result.saved});if(now?.saved&&!result.saved)void markOnServer(made.id);}
 });
 queue=work.catch(()=>{}).finally(()=>window.removeEventListener('aiadcast-session-change',changed));return work.catch(()=>{});
}
const markOnServer=(id:string)=>apiRequest('/api/results/'+encodeURIComponent(id)+'/saved',{}).catch(()=>{});
/** 휴대폰에 저장했다고 남긴다. 서버는 자리가 모자랄 때 저장한 것부터 비운다. */
export function savedToPhone(id:string,mark?:string){
 const scope=storageNamespace(),known=knownResult(id,mark,scope);
 remember(scope,id,{...known,mark:mark??known?.mark??'',saved:true});void markOnServer(id);
}
export async function forgetServerResult(id:string){
 const known=knownResult(id);remember(storageNamespace(),id,undefined);
 if(known?.expiresAt)await apiRequest('/api/results/'+encodeURIComponent(id)+'/remove',{}).catch(()=>{});
}
export async function removeServerResult(id:string){await apiRequest('/api/results/'+encodeURIComponent(id)+'/remove',{});remember(storageNamespace(),id,undefined);}
export async function serverResultFile(row:Pick<ServerResult,'id'|'kind'>,signal:AbortSignal):Promise<File>{
 const token=betaSession()?.token,type=row.kind==='motion'?'video/mp4':'image/jpeg';
 const r=await fetch(apiUrl('/api/results/'+encodeURIComponent(row.id)+'/file'),{headers:{Authorization:'Bearer '+token},redirect:'error',signal});
 if(!r.ok||r.headers.get('content-type')!==type)throw Error('RESULT_DOWNLOAD_FAILED');
 const blob=await r.blob();if(token!==betaSession()?.token)throw Error('SESSION_CHANGED');
 // 앱은 aiadcast-<8자리>-<두 자리> 꼴의 이름만 받는다.
 return new File([blob],`aiadcast-${crypto.randomUUID().slice(0,8)}-01.${row.kind==='motion'?'mp4':'jpg'}`,{type});
}
