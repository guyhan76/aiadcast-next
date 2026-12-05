import type {Project} from './model.ts';
import {loadImage} from './model.ts';
import {approvedReference,registerApprovedReference,refineRegisteredSpans,type GrayRaster} from './reference-span-registration.mjs';
import {proposeDimensionPlacement} from './coordinate-dimension-plan.ts';
import {manualPlan} from './manual-dimensions.ts';

// An explicitly reviewed reference is registered to the actual rendered ad.
// This proposes geometry, not an AI or operator approval. The user still
// checks the original is free of baked-in marks and that copy is unobscured.
function raster(image:HTMLImageElement,max:number):GrayRaster{
 const scale=Math.min(1,max/Math.max(image.naturalWidth,image.naturalHeight)),w=Math.round(image.naturalWidth*scale),h=Math.round(image.naturalHeight*scale);
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('CANVAS_UNAVAILABLE');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,w,h);
 const rgba=ctx.getImageData(0,0,w,h).data,p=new Uint8Array(w*h);
 for(let i=0;i<p.length;i++)p[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);
 return {w,h,p};
}
export async function recoverReferenceDimensions(project:Project,signal:AbortSignal):Promise<Project>{
 const annotation=project.dimensionAnnotation,m=annotation?.manual,source=project.product,asset=project.generated?.asset;
 if(!annotation?.coordinate||annotation.mode!=='main'||!m?.operatorReview||m.confirmed||Object.keys(m.axes).length||!source||!asset||signal.aborted)return project;
 if(!approvedReference(source.sha256,project.productProfile.specType,[project.dimensions.width,project.dimensions.depth,project.dimensions.height],source.width/source.height))return project;
 try{
  const [reference,ad]=await Promise.all([loadImage(source.data),loadImage(asset.data)]);
  if(signal.aborted)return project;
  const target=raster(ad,640),match=registerApprovedReference({source:raster(reference,640),coarseSource:raster(reference,400),target,coarseTarget:raster(ad,400)});
  if(!match||signal.aborted)return project;
  const refined=refineRegisteredSpans(target,match);
  const propose=(m:typeof match)=>proposeDimensionPlacement(project,{located:true,clean:true,outline:m.outline,edges:m.edges,protectedText:[],inset:null});
  let proposed;try{proposed=propose(refined);}catch{proposed=propose(match);}
  const placement={...proposed,operatorReview:true as const,confirmed:false};
  manualPlan(project,placement);
  return {...project,dimensionAnnotation:{...annotation,manual:placement}};
 }catch{return project;}
}
