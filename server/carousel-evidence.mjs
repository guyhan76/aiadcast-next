import {isRetailPhotoCard,retailPhotoArtwork} from './retail-photo-artwork.mjs';
import {isOriginalSpread,spreadBackground,spreadLettering} from './carousel-original-spread.mjs';
import {createHash} from 'node:crypto';
import {retailPagePanels,photoCropInPage} from './retail-reference-page.mjs';
import sharp from 'sharp';
import {carouselLettering,typesetCarouselOffers} from './offer-lettering.mjs';
import {carouselEvidenceSlots,carouselPixelRect,validCarouselRect} from '../src/carousel-evidence-layout.ts';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const MAX_PIXELS=30_000_000,MAX_SOURCE_BYTES=10*1024*1024;
const shaPattern=/^[a-f0-9]{64}$/;
const kinds=new Set(['before-after','identity','document','package','product','accessory']);
const fail=()=>{throw Error('INVALID_CAROUSEL_EVIDENCE');};
const binding=request=>hash(Buffer.from(JSON.stringify({
  position:request.batchDirection?.position,count:request.batchDirection?.count,
  composition:request.batchDirection?.composition,
  ...(request.batchDirection?.photoLayout?{photoLayout:request.batchDirection.photoLayout}:{}),
  referenceIds:request.batchDirection?.referenceIds,
  protectedRegions:request.batchDirection?.protectedRegions,
  referenceRoles:request.batchDirection?.referenceRoles,
  ...(request.batchDirection?.campaignLogo?{campaignLogo:request.batchDirection.campaignLogo}:{}),
  sources:[request.source,...request.references??[]].filter(Boolean).map(({sha256,purpose})=>({sha256,purpose:purpose??'subject'})),
})));

function regionsFor(request){
  if(request.batchDirection?.storyVersion!==3)return [];
  const regions=request.batchDirection.protectedRegions;
  const layout=request.batchDirection.photoLayout;
  const original=layout==='original'||layout==='silent';
  if(!Array.isArray(regions)||regions.length>(original?4:2))fail();
  if(layout&&(request.subjectType!=='physical-product'||!['original','silent','type','scene'].includes(layout)||
     layout==='scene'&&request.batchDirection.position===request.batchDirection.count||
     layout==='type'&&regions.length))fail();
  if(original&&(!regions.length||!regions.every(region=>['product','accessory'].includes(region?.kind))))fail();
  if(!original&&regions.some(region=>['product','accessory'].includes(region?.kind)))fail();
  for(const region of regions){
    if(!region||typeof region!=='object'||Array.isArray(region)||Object.keys(region).length!==3||
       !shaPattern.test(region.referenceId)||!kinds.has(region.kind)||!validCarouselRect(region.crop))fail();
  }
  return regions;
}

/** Validate and decode original source crops before making a paid provider call.
 * Crops refer to the same EXIF-oriented image shown in the browser preview.
 * This checks asset binding and geometry, not medical truth or crop semantics.
 */
export async function prepareCarouselEvidence({request,source,references=[]}){
  if(request.batchDirection?.storyVersion!==3)return null;
  const regions=regionsFor(request);
  const descriptors=[request.source,...request.references??[]].filter(Boolean);
  const inputs=[source,...references].filter(Boolean);
  if(descriptors.length>10||inputs.length>10||inputs.reduce((sum,a)=>sum+(a?.bytes?.length??0),0)>MAX_SOURCE_BYTES)fail();
  const expected=new Map(),assets=new Map();
  for(const descriptor of descriptors){
    if(!shaPattern.test(descriptor.sha256)||expected.has(descriptor.sha256)||
       ![descriptor.width,descriptor.height].every(n=>n===undefined||(Number.isSafeInteger(n)&&n>0))||descriptor.width*descriptor.height>MAX_PIXELS||
       (descriptor.purpose!==undefined&&!['subject','style'].includes(descriptor.purpose)))fail();
    expected.set(descriptor.sha256,descriptor);
  }
  for(const asset of inputs){
    if(!asset||!Buffer.isBuffer(asset.bytes)||!asset.bytes.length||asset.bytes.length>MAX_SOURCE_BYTES||
       ![asset.width,asset.height].every(n=>Number.isSafeInteger(n)&&n>0)||asset.width*asset.height>MAX_PIXELS)fail();
    const bytes=Buffer.from(asset.bytes),sha256=hash(bytes);
    if(!shaPattern.test(asset.sha256)||asset.sha256!==sha256||assets.has(sha256)||!expected.has(sha256))fail();
    // Generation request descriptors deliberately omit dimensions. The decoded
    // original file is authoritative; supplied asset dimensions must agree.
    const descriptor=expected.get(sha256);
    try{
      const decoder=sharp(bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning'}),metadata=await decoder.metadata();
      if(!metadata.width||!metadata.height||(metadata.pages??1)!==1||metadata.width*metadata.height>MAX_PIXELS||
         asset.width!==metadata.width||asset.height!==metadata.height||
         (descriptor.width!==undefined&&descriptor.width!==metadata.width)||
         (descriptor.height!==undefined&&descriptor.height!==metadata.height))fail();
      await decoder.stats();
    }catch{fail();}
    assets.set(sha256,{...asset,bytes});
  }
  const selected=request.batchDirection.referenceIds;
  if(expected.size!==assets.size||!Array.isArray(selected)||selected.length>10||new Set(selected).size!==selected.length||selected.some(id=>!expected.has(id)))fail();
  const logo=request.batchDirection.campaignLogo;
  let logoPixels;
  if(logo){
    const asset=assets.get(logo.referenceId);
    if(!asset||!validCarouselRect(logo.crop)||!request.batchDirection.referenceRoles?.some(
      ref=>ref.referenceId===logo.referenceId&&['subject','style','mixed'].includes(ref.role)))fail();
    const oriented=await sharp(asset.bytes,{limitInputPixels:MAX_PIXELS}).autoOrient().png().toBuffer({resolveWithObject:true});
    const crop=carouselPixelRect(logo.crop,oriented.info.width,oriented.info.height);
    logoPixels=await sharp(oriented.data).extract(crop).png().toBuffer();
  }
  if(!regions.length&&!logoPixels)return null;
  const decoded=new Map(),prepared=[];
  for(const region of regions){
    const descriptor=expected.get(region.referenceId),asset=assets.get(region.referenceId);
    if(!descriptor||descriptor.purpose==='style'||!asset||asset.purpose==='style'||!selected.includes(region.referenceId))fail();
    const reference=request.batchDirection.referenceRoles?.find(r=>r.referenceId===region.referenceId);
    const role=reference?.role;
    if(isRetailPhotoCard(request)){
      const allowed=region.kind==='accessory'?['accessory']:['product','page','contents','lifestyle'];
      if(!allowed.includes(reference?.photoUse))fail();
    }
    if(!['subject','identity','before-after','mixed'].includes(role))fail();
    if(['product','accessory'].includes(region.kind)&&!['subject','mixed'].includes(role))fail();
    if(region.kind==='package'&&(request.subjectType!=='physical-product'||regions.length!==1||!['subject','mixed'].includes(role)))fail();
    let oriented=decoded.get(region.referenceId);
    if(!oriented){
      try{
        const decoder=sharp(asset.bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning'});
        const result=await decoder.autoOrient().ensureAlpha().raw().toBuffer({resolveWithObject:true});
        oriented={bytes:result.data,width:result.info.width,height:result.info.height,channels:4};
      }catch{fail();}
      decoded.set(region.referenceId,oriented);
    }
    let selectedCrop=region.crop;
    if (['product','package','accessory'].includes(region.kind)) {
      if (!('pagePanels' in oriented)) oriented.pagePanels=await retailPagePanels(asset.bytes);
      if(isRetailPhotoCard(request)&&reference.photoUse==='page'&&!oriented.pagePanels?.length)fail();
      selectedCrop=photoCropInPage(region.crop,oriented.pagePanels);
      if (!selectedCrop) fail();
    }
    const crop=carouselPixelRect(selectedCrop,oriented.width,oriented.height);
    let patch;
    try{
      patch=await sharp(oriented.bytes,{raw:{width:oriented.width,height:oriented.height,channels:4}})
        .extract(crop).png().toBuffer();
    }catch{fail();}
    prepared.push({
      referenceId:region.referenceId,kind:region.kind,crop:{...region.crop},sourceRect:crop,
      fromRetailPage:Array.isArray(oriented.pagePanels),
      sourceWidth:oriented.width,sourceHeight:oriented.height,
      bytes:patch,patchHash:hash(patch),
    });
  }
  return {version:1,binding:binding(request),regions:prepared,logoPixels,
    protectedReferenceIds:[...new Set(prepared.map(region=>region.referenceId))]};
}

export function carouselEvidencePrompt(request){
  const absent=request.copy?['company','contact','email','website'].filter(field=>!request.copy[field]?.trim()):[];
  const business=absent.length?'\nUnfilled advertiser fields: '+absent.join(', ')+'. Omit these footer entries and their icons entirely. Never infer them from a reference, the brand name, an example, or prior artwork. Customer-written contact instructions in the approved ad copy can appear on their assigned page.':'';
  const logo=request.batchDirection?.campaignLogo
    ? '\nThe compositor places the supplied brand mark at x=4%, y=4%, within 20% width and 8% height of this canvas. Reserve this upper-left area as quiet background. Start the headline below it or to its right. Do not draw a second standalone mark. Preserve genuine markings on the depicted product.'
    : Object.hasOwn(request.batchDirection??{},'campaignLogo')?'\nNo separate campaign logo was selected. Omit corner logos and floating marks on every card, including the closing card. Retain the markings physically visible on the product.':'';
  return business+logo+evidenceLayoutPrompt(request);
}
function evidenceLayoutPrompt(request){
  const regions=regionsFor(request);
  if(isOriginalSpread(request.batchDirection))return '\nSupply only an abstract full-bleed background color and lighting study following the approved art direction. The compositor draws all approved lettering, original subjects, accessories and logo.';
  if(regions.some(region=>region.kind==='product'||region.kind==='accessory')){
    return offerLayoutPrompt(request)+originalEvidencePrompt(request,regions)+' Leave all photographed products, packaging, certificates and accessories to the original-source compositor. Do not draw any others. Use the approved design and feature callouts around the reserved subjects.';
  }
  if(!regions.length)return offerLayoutPrompt(request);
  if(regions.length===1&&regions[0].kind==='package'){
    const [slot]=carouselEvidenceSlots(request.batchDirection);
    return offerLayoutPrompt(request)+"\nThe application places the original package photograph at left "+slot.x/10+'%, top '+slot.y/10+'%, width '+slot.width/10+'%, height '+slot.height/10+'%. Leave this area clear. Compose the photograph, typography and feature callouts around it. Do not draw any package, brand label, placeholder or second product in the generated background.';
  }
  return originalEvidencePrompt(request,regions);
}
function offerLayoutPrompt(request){
  const lines=carouselLettering(request);
  if(!lines.length)return '';
  if(!request.batchDirection.reserveOfferSpace)return '\nThe application adds a separate footer for '+JSON.stringify(lines)+' outside the artwork. Do not draw those exact lines.';
  return '\nThe application typesets '+JSON.stringify(lines)+' inside the bottom of this canvas. Extend the photographed background all the way to every edge. Reserve the bottom '+(request.output.format==='9:16'?34:25)+'% as quiet background. Place the product, face and approved non-reserved copy above it. The application handles the reserved terms. Do not draw their amounts anywhere else, add an offer badge, or draw an empty footer bar.';
}
function originalEvidencePrompt(request,regions){
  const slots=carouselEvidenceSlots(request.batchDirection);
  const boxes=slots.map((slot,i)=>`Region ${i+1}: left ${slot.x/10}%, top ${slot.y/10}%, width ${slot.width/10}%, height ${slot.height/10}% (${regions[i].kind}).`).join(' ');
  return '\nORIGINAL SOURCE COMPOSITING: The application will place the approved original photographs into these reserved canvas rectangles AFTER generation. '+
    boxes+' Leave each entire rectangle as a quiet, empty, unobstructed part of the designed background. '+
    'Place all headline, body, brand, contacts, figures and new graphics OUTSIDE those rectangles; do not let faces or decorative objects cross them. '+
    'Do not draw placeholder words, frames with fake photos, duplicate evidence, before/after faces, altered patient skin, outcome labels or substitute doctor portraits. '+
    'The original crop already contains its source evidence and any original time labels. Do not retype or invent them. '+
    'A before/after region will contain the COMPLETE supplied photo pair, with both sides and original labels kept together. '+
    'Generate only the new advertising design around the reserved original content. Protected source identity takes precedence over every stylistic effect.\n';
}

// Check the exported pixels after lettering and offers have also been painted.
async function verifyRetailPhoto(output,overlay,placedRect) {
  const [actual,expected]=await Promise.all([
    sharp(output).extract(placedRect).ensureAlpha().raw().toBuffer(),
    sharp(overlay.input).ensureAlpha().raw().toBuffer(),
  ]);
  if(actual.equals(expected))return;
  // Transparent edges blend with the canvas. Every opaque source pixel is invariant.
  for(let i=0;i<expected.length;i+=4){
    if(expected[i+3]===255 && (actual[i]!==expected[i] || actual[i+1]!==expected[i+1] ||
        actual[i+2]!==expected[i+2] || actual[i+3]!==255))fail();
  }
}

export async function compositeCarouselEvidence({request,bytes,prepared}){
  if(!Buffer.isBuffer(bytes)||!bytes.length)fail();
  let canvas;
  try{
    canvas=await sharp(bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning'}).metadata();
    if(!canvas.width||!canvas.height||(canvas.pages??1)!==1||canvas.width*canvas.height>MAX_PIXELS)fail();
  }catch{fail();}
  const width=canvas.width,height=canvas.height,regions=regionsFor(request);
  if(isRetailPhotoCard(request)){
    if(prepared?.binding!==binding(request))fail();
    return retailPhotoArtwork(request,prepared,width,height,bytes);
  }
  const spread=isOriginalSpread(request.batchDirection,prepared);
  if(spread)bytes=await spreadBackground(bytes,width,height,prepared?.regions?.[0]);
  if(request.batchDirection.campaignLogo){
    if(!prepared?.logoPixels||prepared.binding!==binding(request))fail();
    const logo=await sharp(prepared.logoPixels).resize(Math.round(width*.20),Math.round(height*.08),{fit:'inside'}).png().toBuffer();
    bytes=await sharp(bytes).composite([{input:logo,left:Math.round(width*.04),top:Math.round(height*.04)}]).png().toBuffer();
  }
  if(!regions.length){
    if(prepared&&!request.batchDirection.campaignLogo)fail();
    return {bytes:spread?await spreadLettering(request,bytes,width,height):await typesetCarouselOffers(request,bytes),width,height,report:null};
  }
  if(!prepared||prepared.version!==1||prepared.binding!==binding(request)||prepared.regions?.length!==regions.length)fail();
  const slots=carouselEvidenceSlots(request.batchDirection),overlays=[],reports=[];
  for(const [index,region] of prepared.regions.entries()){
    const declared=regions[index];
    if(region.referenceId!==declared.referenceId||region.kind!==declared.kind||JSON.stringify(region.crop)!==JSON.stringify(declared.crop)||
       !Buffer.isBuffer(region.bytes)||hash(region.bytes)!==region.patchHash)fail();
    const box=carouselPixelRect(slots[index],width,height);
    let rendered;
    try{
      // Fit inside the box; never fill-crop, stretch, retouch, relight or regenerate.
      rendered=await sharp(region.bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning'})
        .resize(box.width,box.height,{fit:'inside',withoutEnlargement:false})
        .png().toBuffer({resolveWithObject:true});
    }catch{fail();}
    const left=box.left+Math.floor((box.width-rendered.info.width)/2);
    const top=box.top+Math.floor((box.height-rendered.info.height)/2);
    overlays.push({input:rendered.data,left,top});
    reports.push({
      referenceId:region.referenceId,kind:region.kind,sourceRect:region.sourceRect,
      sourceSize:{width:region.sourceWidth,height:region.sourceHeight},sourceCropHash:region.patchHash,
      reservedRect:box,placedRect:{left,top,width:rendered.info.width,height:rendered.info.height},
      renderedCropHash:hash(rendered.data),method:'original-crop-contain',
    });
  }
  let output;
  try{output=await sharp(bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning'}).ensureAlpha().composite(overlays).png().toBuffer();}catch{fail();}
  if(spread)output=await spreadLettering(request,output,width,height);
  else if(['package','product','accessory'].includes(regions[0].kind))output=await typesetCarouselOffers(request,output);
  if(spread && prepared.regions.some(region=>region.fromRetailPage)){
    for(const [index,overlay] of overlays.entries())await verifyRetailPhoto(output,overlay,reports[index].placedRect);
  }
  return {bytes:output,width,height,report:{version:1,method:'original-crop-contain',
    binding:prepared.binding,regions:reports,outputHash:hash(output),review:'source-crop-and-labels-require-human-review'}};
}

/** Cheap advisory comparison, not a semantic or advertising-quality assessment. */
export async function carouselVisualSignature(bytes){
  if(!Buffer.isBuffer(bytes)||!bytes.length)fail();
  const input=sharp(bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning'}),metadata=await input.metadata();
  if(!metadata.width||!metadata.height||(metadata.pages??1)!==1)fail();
  const pixels=await input.autoOrient().resize(16,20,{fit:'fill'}).flatten({background:'#fff'}).greyscale().raw().toBuffer();
  return {version:1,sha256:hash(bytes),width:metadata.width,height:metadata.height,luma:pixels.toString('base64')};
}

export function compareCarouselSignatures(a,b){
  const result={version:1,exactDuplicate:false,nearDuplicate:false,difference:null};
  if(a?.version!==1||b?.version!==1||!shaPattern.test(a.sha256)||!shaPattern.test(b.sha256)||
     ![a.width,a.height,b.width,b.height].every(n=>Number.isSafeInteger(n)&&n>0)||
     typeof a.luma!=='string'||typeof b.luma!=='string'||a.luma.length>500||b.luma.length>500)return result;
  const left=Buffer.from(a.luma,'base64'),right=Buffer.from(b.luma,'base64');
  if(left.length!==320||right.length!==320||left.toString('base64')!==a.luma||right.toString('base64')!==b.luma)return result;
  if(Math.abs(a.width/a.height-b.width/b.height)>0.02)return result;
  let distance=0;
  for(let i=0;i<left.length;i++)distance+=Math.abs(left[i]-right[i]);
  const difference=distance/(left.length*255),exactDuplicate=a.sha256===b.sha256;
  return {version:1,exactDuplicate,nearDuplicate:exactDuplicate||difference<0.025,difference:Number(difference.toFixed(5))};
}
