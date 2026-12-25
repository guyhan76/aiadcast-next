import type {Asset} from './model';
import {imageFile,loadImage} from './model';
import {precisionFileInput} from './precision-edit-file';
import {storageNamespace} from './beta-session';

/** 사진첩에서 골라 정밀 편집하던 사진. 편집 창은 주문 번호만 기억하므로, 사진을 다시 고르지 않고 돌아오도록 원본을 함께 남긴다. */
export type KeptEdit={scope:string;id:string;name:string;image:Asset;updatedAt:string;ordered:boolean};

let connection:Promise<IDBDatabase>|undefined;
function database(){
 connection??=new Promise<IDBDatabase>((resolve,reject)=>{
  const r=indexedDB.open('aiadcast-precision-edits',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('edits',{keyPath:['scope','id']}).createIndex('scope','scope');
  r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();connection=undefined;};resolve(db);};
  r.onerror=()=>{connection=undefined;reject(r.error);};
 });
 return connection;
}
async function edits<T>(mode:IDBTransactionMode,ask:(s:IDBObjectStore)=>IDBRequest):Promise<T>{
 const tx=(await database()).transaction('edits',mode),r=ask(tx.objectStore('edits'));
 return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve(r.result as T);tx.onerror=tx.onabort=()=>reject(tx.error);});
}
/** 편집 창이 결과를 받을 때까지 남겨 두는 주문 번호가 있는지. 저장하거나 요청이 끝나면 편집 창이 지운다. */
const hasOrder=(e:Pick<KeptEdit,'scope'|'id'>)=>localStorage.getItem(e.scope+':selective-edit:'+e.id)!==null;

/** 편집 창과 똑같이 PNG로 바꾼다. 같은 사진이어야 앞의 주문을 다시 찾을 수 있다. */
async function original(file:File):Promise<{image:Asset;name:string}>{
 const input=await precisionFileInput(file),name=input.name||input.file?.name||file.name;
 if(input.asset?.data.startsWith('data:image/png;base64,'))return {image:input.asset,name};
 const source=input.file??new File([await (await fetch(input.asset!.data)).blob()],name);
 if(source.type==='image/png')return {image:await imageFile(source),name};
 const url=URL.createObjectURL(source);
 try{
  const img=await loadImage(url),canvas=document.createElement('canvas');
  canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;canvas.getContext('2d')!.drawImage(img,0,0);
  const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG')),'image/png'));
  return {image:await imageFile(new File([png],source.name,{type:'image/png'})),name};
 }finally{URL.revokeObjectURL(url);}
}
export async function keepEdit(file:File,scope=storageNamespace()){
 const {image,name}=await original(file),edit:KeptEdit={scope,id:'upload-'+image.sha256,name,image,updatedAt:new Date().toISOString(),ordered:false};
 edit.ordered=hasOrder(edit);
 await edits('readwrite',s=>s.put(edit));
}
/** 결과를 기다리거나 아직 저장하지 않은 편집 전부와, 마지막으로 열어 본 사진 하나. 끝난 편집은 정리한다. */
export async function listEdits(scope=storageNamespace()):Promise<KeptEdit[]>{
 const all=(await edits<KeptEdit[]>('readonly',s=>s.index('scope').getAll(scope))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),kept:KeptEdit[]=[];
 for(const [i,edit] of all.entries()){
  const ordered=hasOrder(edit);
  if(!ordered&&(edit.ordered||i>0)){await edits('readwrite',s=>s.delete([scope,edit.id]));continue;}
  if(ordered!==edit.ordered)await edits('readwrite',s=>s.put({...edit,ordered}));
  kept.push({...edit,ordered});
 }
 return kept;
}
