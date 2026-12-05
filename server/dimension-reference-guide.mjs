import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {approvedReferenceSpans} from '../src/reference-span-registration.mjs';
import {dimensionLabel,dimensionUnit} from '../src/dimension-units.ts';
import {vectorDimensionPlan,vectorDimensionSvg} from './dimension-vector-overlay.mjs';
export async function dimensionReferenceGuide(request,source,referenceCount){
 if(request.dimensionDisplay?.method!=='ai'||!request.output?.showDimensions||request.proportionControl||request.batchDirection?.storyVersion||referenceCount>=9||!source?.bytes||request.source?.purpose==='style')return null;
 const hash=createHash('sha256').update(source.bytes).digest('hex');
 if(hash!==source.sha256||hash!==request.source?.sha256)return null;
 const values=['width','depth','height'].map(a=>request.specifications?.find(s=>s.axis===a&&s.unit==='mm')?.value);
 const spans=approvedReferenceSpans(hash,request.productProfile?.specType,values,source.width/source.height);
 if(!spans)return null;
 // Use the exact original photo and uniform scaling. Add margin, not a
 // geometric deformation; the visual guide is never the exported ad.
 const original=await sharp(source.bytes,{limitInputPixels:30000000}).rotate().flatten({background:'#fff'}).resize({width:740,height:740,fit:'inside',withoutEnlargement:true}).png().toBuffer({resolveWithObject:true});
 const pad=Math.round(Math.max(original.info.width,original.info.height)*.22),width=original.info.width+pad*2,height=original.info.height+pad*2;
 const map=([x,y])=>[(x*original.info.width+pad)/width,(y*original.info.height+pad)/height];
 const landmarks={located:true,clean:true,outline:spans.outline.map(map),edges:spans.edges.map(e=>({...e,start:map(e.start),end:map(e.end)})),protectedText:[],inset:null};
 const unit=dimensionUnit(request.output.displayUnit),names=request.output.locale==='en'?['Width','Depth','Height']:['가로','세로','높이'];
 const contract={measurements:['width','depth','height'].map((axis,i)=>({axis,label:names[i],value:dimensionLabel(values[i],unit).split(' ')[0],unit}))};
 const plan=vectorDimensionPlan(landmarks,contract,width,height);
 if(!plan)return null;
 const bytes=await sharp(original.data).extend({top:pad,bottom:pad,left:pad,right:pad,background:'#fff'}).composite([{input:Buffer.from(vectorDimensionSvg(plan))}]).png().toBuffer();
 return {bytes,mime:'image/png',width,height};
}
