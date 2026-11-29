import type {Project,Asset} from './model';
import {loadImage} from './model';
import {apiRequest} from './generation-client';
import {photoRole} from './photo-roles';
import {manualSnapshot} from './manual-dimensions';
import {proposeDimensionPlacement} from './coordinate-dimension-plan';
import type {DimensionLandmarks} from './dimension-landmarks.mjs';

async function preview(asset:Asset,signal:AbortSignal){
 signal.throwIfAborted();const image=await loadImage(asset.data);signal.throwIfAborted();
 const scale=Math.min(1,960/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('CANVAS_UNAVAILABLE');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
 for(const quality of [.86,.72,.55]){const data=canvas.toDataURL('image/jpeg',quality);if(data.length<=350000)return data;}
 throw Error('DIMENSION_PREVIEW_TOO_LARGE');
}
export async function analyzeDimensionPlacement(project:Project,signal:AbortSignal){
 const asset=project.generated?.asset;
 if(!asset||project.dimensionAnnotation?.coordinate||project.dimensionAnnotation?.method!=='manual'||project.dimensionAnnotation.mode==='none'||project.generated?.dimensionDisplay)throw Error('MANUAL_CLEAN_BASE_REQUIRED');
 let clean=false;try{clean=JSON.parse(project.generated?.compositionKey??'{}').manualDimensionBase===true;}catch{/* not a clean base */}
 if(!clean)throw Error('MANUAL_CLEAN_BASE_REQUIRED');
 const actual=[project.product,...(project.references??[])].filter((a):a is Asset=>!!a&&photoRole(project,a.sha256)==='subject').slice(0,3);
 const body={kind:'dimension-landmarks',targetLocale:project.locale,sourceHash:asset.sha256,specType:project.productProfile.specType,layout:project.dimensionAnnotation.mode,productName:project.productName.slice(0,120),image:await preview(asset,signal),references:[] as string[]};
 for(const ref of actual)body.references.push(await preview(ref,signal));
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)));
 const requestId='dims-'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 const result=await apiRequest<{kind:string;requestId:string;sourceHash:string;landmarks:DimensionLandmarks}>('/api/assistant',{...body,requestId},AbortSignal.any([signal,AbortSignal.timeout(65000)]));
 signal.throwIfAborted();
 if(result.kind!==body.kind||result.requestId!==requestId||result.sourceHash!==asset.sha256)throw Error('SOURCE_MISMATCH');
 const placement=proposeDimensionPlacement(project,result.landmarks);
 if(placement.snapshot!==manualSnapshot(project))throw Error('SOURCE_MISMATCH');
 return placement;
}
