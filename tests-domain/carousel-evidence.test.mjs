import {carouselSkillTransport} from '../server/motion-image-adapter.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {carouselEvidenceSlots,carouselPixelRect,validCarouselRect} from '../src/carousel-evidence-layout.ts';
import {prepareCarouselEvidence,carouselEvidencePrompt,compositeCarouselEvidence,carouselVisualSignature,compareCarouselSignatures} from '../server/carousel-evidence.mjs';
import {carouselSkillSelection,finishedAdSkillBrief} from '../server/automatic-image-skills.mjs';
import {imageRecipes} from '../src/image-skills.ts';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const png=async(width,height,background='#eee')=>sharp({create:{width,height,channels:4,background}}).png().toBuffer();
test('every card uses the same original logo; closing lettering leaves the edges full bleed',async()=>{
  const blue=await png(40,20,'#14245b'),red=await png(13,20,'#ff2100');
  const mark=await sharp(blue).composite([{input:red,left:0,top:0}]).png().toBuffer();
  const poster=await asset(await sharp(await png(200,160)).composite([{input:mark,left:20,top:16}]).png().toBuffer(),'style');
  const base=await png(500,625,'#087f53');
  for(const position of [1,2,3,4]){
    const req=requestFor(poster,{regions:[]});
    req.output={locale:'ko',format:'4:5'};
    Object.assign(req.batchDirection,{position,count:4,reserveOfferSpace:true,body:'배송 안내: 당일로켓배송',referenceIds:[],
      referenceRoles:[{referenceId:poster.sha256,role:'style',summary:'Advertiser logo on poster'}],
      campaignLogo:{referenceId:poster.sha256,crop:{x:100,y:100,width:200,height:125}}});
    const prepared=await prepareCarouselEvidence({request:req,source:poster});
    const result=await compositeCarouselEvidence({request:req,bytes:base,prepared});
    const read=(bytes,rect)=>sharp(bytes).extract(rect).ensureAlpha().raw().toBuffer();
    const expected=await sharp(mark).resize(100,50).ensureAlpha().raw().toBuffer();
    assert.deepEqual(await read(result.bytes,{left:20,top:25,width:100,height:50}),expected);
    for(const left of [0,499]){
      const edge={left,top:0,width:1,height:625};
      assert.deepEqual(await read(result.bytes,edge),await read(base,edge));
    }
    const center={left:100,top:566,width:300,height:59};
    assert.equal((await read(result.bytes,center)).equals(await read(base,center)),position!==4);
  }
});
async function asset(bytes,purpose='subject'){
  const {width,height}=await sharp(bytes).metadata();
  return {bytes,width,height,sha256:hash(bytes),mime:'image/png',purpose};
}
function requestFor(source,{regions,composition='comparison',primary='editorial-spread',accents=['studio-key-fill'],modelPolicy='none'}={}){
  const descriptor=source?{sha256:source.sha256,width:source.width,height:source.height,purpose:source.purpose}:null;
  const protectedRegions=regions??(source?[{referenceId:source.sha256,kind:'before-after',crop:{x:0,y:0,width:1000,height:1000}}]:[]);
  return {subjectType:'service',source:descriptor,references:[],creativeDirection:{additionalInstructions:''},
    batchDirection:{storyVersion:3,position:2,count:8,role:'story',direction:'One original evidence card.',primary,accents,composition,modelPolicy,
      referenceIds:source?[source.sha256]:[],protectedRegions,
      referenceRoles:source?[{referenceId:source.sha256,role:'mixed',summary:'Provided original comparison'}]:[]}};
}

test('evidence boxes are bounded, disjoint and shared by provider reservations and compositing',()=>{
  for(const composition of ['hero','typography','comparison','diagram','editorial','detail','gallery','closing']){
    for(const kind of ['before-after','identity','document']){
      const request=requestFor(null,{composition});
      request.batchDirection.protectedRegions=[{referenceId:'a'.repeat(64),kind,crop:{x:0,y:0,width:1000,height:1000}}];
      const [box]=carouselEvidenceSlots(request.batchDirection);
      assert.ok(validCarouselRect(box));
      assert.ok(box.y>=300);
      assert.ok(box.y+box.height<=900);
      assert.match(carouselEvidencePrompt(request),new RegExp('left '+box.x/10+'%'));
      assert.match(carouselEvidencePrompt(request),/Do not draw placeholder words/);
      if(kind==='before-after')assert.ok(box.width>=840,'comparison pair remains wide');
    }
  }
  const boxes=carouselEvidenceSlots({protectedRegions:[{kind:'before-after'},{kind:'identity'}]});
  assert.ok(boxes[0].y+boxes[0].height<boxes[1].y);
  assert.deepEqual(carouselPixelRect({x:60,y:350,width:880,height:245},500,625),{left:30,top:218,width:440,height:154});
  assert.equal(validCarouselRect({x:0,y:0,width:19,height:1000}),false);
  assert.equal(validCarouselRect({x:0.1,y:0,width:500,height:500}),false);
});

test('a complete original comparison crop is placed intact, with both halves and time-label row',async()=>{
  const base=await png(440,500,'#f0f0f0');
  const left=await png(220,180,'#d08060'),right=await png(220,180,'#c09070'),labels=await png(440,20,'#231b42');
  const bytes=await sharp(base).composite([{input:left,left:0,top:200},{input:right,left:220,top:200},{input:labels,left:0,top:380}]).png().toBuffer();
  const source=await asset(bytes),request=requestFor(source,{regions:[{referenceId:source.sha256,kind:'before-after',crop:{x:0,y:400,width:1000,height:400}}]});
  const prepared=await prepareCarouselEvidence({request,source});
  const canvas=await png(500,625,'#e7dff8');
  const result=await compositeCarouselEvidence({request,bytes:canvas,prepared});
  const placed=result.report.regions[0].placedRect;
  assert.equal(placed.width,440);assert.equal(placed.height,200);
  const actual=await sharp(result.bytes).extract(placed).ensureAlpha().raw().toBuffer();
  const original=await sharp(bytes).extract({left:0,top:200,width:440,height:200}).ensureAlpha().raw().toBuffer();
  assert.deepEqual(actual,original,'all original pixels including both photo halves and the bottomlabel row survive');
  const corner=await sharp(result.bytes).extract({left:0,top:0,width:20,height:20}).raw().toBuffer();
  const canvasCorner=await sharp(canvas).extract({left:0,top:0,width:20,height:20}).raw().toBuffer();
  assert.deepEqual(corner,canvasCorner,'generated design outside evidence is unchanged');
  assert.equal(result.report.outputHash,hash(result.bytes));
  assert.equal(result.report.regions[0].referenceId,source.sha256);
  assert.equal(result.report.review,'source-crop-and-labels-require-human-review');
});

test('two regions retain full aspect ratios and distinct source bindings without stretching',async()=>{
  const source=await asset(await png(600,200,'#a65')),second=await asset(await png(100,300,'#367'));
  const request=requestFor(source,{regions:[
    {referenceId:source.sha256,kind:'before-after',crop:{x:0,y:0,width:1000,height:1000}},
    {referenceId:second.sha256,kind:'identity',crop:{x:0,y:0,width:1000,height:1000}},
  ]});
  request.references=[{sha256:second.sha256,width:second.width,height:second.height,purpose:'subject'}];
  request.batchDirection.referenceIds.push(second.sha256);
  request.batchDirection.referenceRoles.push({referenceId:second.sha256,role:'identity',summary:'Doctor original'});
  const prepared=await prepareCarouselEvidence({request,source,references:[second]});
  const result=await compositeCarouselEvidence({request,bytes:await png(500,625),prepared});
  const [a,b]=result.report.regions;
  assert.ok(Math.abs(a.placedRect.width/a.placedRect.height-3)<0.02);
  assert.ok(Math.abs(b.placedRect.width/b.placedRect.height-1/3)<0.02);
  assert.ok(a.placedRect.top+a.placedRect.height<b.placedRect.top);
  assert.deepEqual(prepared.protectedReferenceIds,[source.sha256,second.sha256]);
});

test('EXIF rotation uses browser-oriented crop coordinates while binding original file bytes',async()=>{
  const pixels=await png(120,80,'#487');
  const bytes=await sharp(pixels).jpeg().withMetadata({orientation:6}).toBuffer();
  const source=await asset(bytes),request=requestFor(source,{regions:[{referenceId:source.sha256,kind:'identity',crop:{x:0,y:0,width:500,height:1000}}]});
  const prepared=await prepareCarouselEvidence({request,source});
  assert.equal(prepared.regions[0].sourceWidth,80);assert.equal(prepared.regions[0].sourceHeight,120);
  assert.deepEqual(prepared.regions[0].sourceRect,{left:0,top:0,width:40,height:120});
  const expected=await sharp(bytes).autoOrient().ensureAlpha().extract({left:0,top:0,width:40,height:120}).raw().toBuffer();
  const actual=await sharp(prepared.regions[0].bytes).raw().toBuffer();
  assert.deepEqual(actual,expected);
});

test('invalid evidence source, purpose, membership and geometry fail before generation',async()=>{
  const source=await asset(await png(100,80));
  for(const mutate of [
    r=>{r.source.sha256='b'.repeat(64);},
    r=>{r.source.purpose='style';},
    r=>{r.source.width=99;},
    r=>{r.batchDirection.referenceIds=[];},
    r=>{r.batchDirection.referenceRoles[0].role='model';},
    r=>{r.batchDirection.protectedRegions[0].referenceId='c'.repeat(64);},
    r=>{r.batchDirection.protectedRegions[0].crop={x:900,y:0,width:200,height:500};},
    r=>{r.batchDirection.protectedRegions[0].crop.width=0;},
    r=>{r.batchDirection.protectedRegions[0].crop.x=0.5;},
  ]){
    const request=requestFor(source);mutate(request);
    await assert.rejects(prepareCarouselEvidence({request,source}),/INVALID_CAROUSEL_EVIDENCE/);
  }
  await assert.rejects(prepareCarouselEvidence({request:requestFor(source),source:null}),/INVALID_CAROUSEL_EVIDENCE/);
  const changed={...source,bytes:await png(100,80,'#154')};
  await assert.rejects(prepareCarouselEvidence({request:requestFor(source),source:changed}),/INVALID_CAROUSEL_EVIDENCE/);
});

test('v3 reference binding remains enforced on cards without protected regions',async()=>{
  const source=await asset(await png(100,80));
  const request=requestFor(source,{regions:[]});
  assert.equal(await prepareCarouselEvidence({request,source}),null);
  await assert.rejects(prepareCarouselEvidence({request,source:null}),/INVALID_CAROUSEL_EVIDENCE/);
  request.batchDirection.referenceIds=['d'.repeat(64)];
  await assert.rejects(prepareCarouselEvidence({request,source}),/INVALID_CAROUSEL_EVIDENCE/);
  assert.equal(await prepareCarouselEvidence({request:requestFor(null),source:null}),null);
});

test('real generation descriptors omit dimensions while decoded source dimensions stay authoritative',async()=>{
  const source=await asset(await png(120,80));
  const request=requestFor(source);
  request.source={sha256:source.sha256,role:'visual-reference',purpose:'subject'};
  const prepared=await prepareCarouselEvidence({request,source});
  assert.equal(prepared.regions[0].sourceWidth,120);
  assert.equal(prepared.regions[0].sourceHeight,80);
  request.batchDirection.protectedRegions=[];
  assert.equal(await prepareCarouselEvidence({request,source}),null);
  await assert.rejects(prepareCarouselEvidence({request,source:{...source,width:121}}),/INVALID_CAROUSEL_EVIDENCE/);
  const invalid={bytes:Buffer.from('Not an image'),width:120,height:80};
  invalid.sha256=hash(invalid.bytes);
  request.source.sha256=invalid.sha256;
  request.batchDirection.referenceIds=[invalid.sha256];
  await assert.rejects(prepareCarouselEvidence({request,source:invalid}),/INVALID_CAROUSEL_EVIDENCE/);
});

test('prepared evidence cannot be swapped between cards or silently omitted after provider output',async()=>{
  const source=await asset(await png(100,80)),request=requestFor(source);
  const prepared=await prepareCarouselEvidence({request,source}),bytes=await png(500,625);
  const other=structuredClone(request);other.batchDirection.position=3;
  await assert.rejects(compositeCarouselEvidence({request:other,bytes,prepared}),/INVALID_CAROUSEL_EVIDENCE/);
  const reclassified=structuredClone(request);reclassified.source.purpose='style';
  await assert.rejects(compositeCarouselEvidence({request:reclassified,bytes,prepared}),/INVALID_CAROUSEL_EVIDENCE/);
  await assert.rejects(compositeCarouselEvidence({request,bytes,prepared:null}),/INVALID_CAROUSEL_EVIDENCE/);
  prepared.regions[0].bytes=await png(100,80,'#123');
  await assert.rejects(compositeCarouselEvidence({request,bytes,prepared}),/INVALID_CAROUSEL_EVIDENCE/);
});

test('legacy and zero-evidence generation remains a byte-for-byte passthrough',async()=>{
  const bytes=await png(100,125),legacy={batchDirection:{storyVersion:2}};
  assert.equal(await prepareCarouselEvidence({request:legacy}),null);
  assert.equal(carouselEvidencePrompt(legacy),'');
  const result=await compositeCarouselEvidence({request:legacy,bytes,prepared:null});
  assert.equal(result.bytes,bytes);assert.equal(result.report,null);
});

test('per-card selected recipes send their full instructions without an ambiguous 180-name menu',()=>{
  const request=requestFor(null,{primary:'magazine-cover',accents:['rim-light','natural-window-light'],modelPolicy:'new',composition:'hero'});
  // Use catalog IDs that are present in this deployed recipe list.
  request.batchDirection.accents=['studio-key-fill','abstract-geometry'];
  const selected=carouselSkillSelection(request),prompt=finishedAdSkillBrief(request);
  assert.deepEqual(selected.primary,'magazine-cover');
  for(const id of [selected.primary,...selected.accents])assert.ok(prompt.includes(imageRecipes.find(r=>r.id===id).instruction));
  assert.match(prompt,/fictional adult advertising model/);
  assert.match(prompt,/Do not copy the marketing model/);
  assert.match(prompt,/Protected evidence is composited from the original/);
  assert.doesNotMatch(prompt,/Catalog:\n/);
  request.batchDirection.modelPolicy='none';
  assert.match(finishedAdSkillBrief(request),/Do not generate decorative people/);
  assert.match(finishedAdSkillBrief(request),/diagram is allowed only when the approved scene explicitly calls/);
  assert.match(finishedAdSkillBrief(request),/customer ban on people, faces or body parts also forbids those diagrams/);
  request.batchDirection.primary='not-a-recipe';
  assert.throws(()=>finishedAdSkillBrief(request),/INVALID_CAROUSEL_SKILL/);
});

test('explicit recipe choice and exclusions win over the planned primary and accents',()=>{
  const request=requestFor(null,{primary:'natural-window-light',accents:['macro']});
  request.creativeDirection.additionalInstructions='자연광 말고 /watercolor';
  const selected=carouselSkillSelection(request),prompt=finishedAdSkillBrief(request);
  assert.equal(selected.primary,'watercolor');
  assert.doesNotMatch(prompt,/\[natural-window-light\]/);
  assert.match(prompt,/\[watercolor\]/);
  request.creativeDirection.additionalInstructions='without /macro';
  assert.ok(!carouselSkillSelection(request).accents.includes('macro'));
  request.creativeDirection.additionalInstructions='avoid /macro';
  assert.doesNotMatch(finishedAdSkillBrief(request),/\[macro\]/);
});

test('visual signatures flag exact or near-duplicate images as advisory and distinguish different layouts',async()=>{
  const base=await png(320,400,'#fff'),bar=await png(90,300,'#111');
  const left=await sharp(base).composite([{input:bar,left:20,top:50}]).png().toBuffer();
  const right=await sharp(base).composite([{input:bar,left:210,top:50}]).png().toBuffer();
  const a=await carouselVisualSignature(left),b=await carouselVisualSignature(right);
  assert.equal(compareCarouselSignatures(a,a).exactDuplicate,true);
  assert.equal(compareCarouselSignatures(a,b).nearDuplicate,false);
  const changed=await sharp(left).png({compressionLevel:1}).toBuffer(),c=await carouselVisualSignature(changed);
  assert.equal(compareCarouselSignatures(a,c).nearDuplicate,true);
  assert.equal(compareCarouselSignatures({...a,luma:'invalid'},b).nearDuplicate,false);
});

test('the outbound image request carries each resolved treatment even when an upstream prompt omitted one',async()=>{
  const request=requestFor(null,{primary:'editorial-spread',accents:['natural-wood','calm-serene']});
  request.output={format:'4:5'};
  const entries=[request.batchDirection.primary,...request.batchDirection.accents]
    .map(id=>'['+id+'] '+imageRecipes.find(recipe=>recipe.id===id).instruction);
  const sent=[];
  const dispatch=carouselSkillTransport(async(url,init)=>sent.push(init.body),request);
  const original='Original approved prompt.\n'+entries[0];
  await dispatch('https://api.openai.com/v1/images/generations',{body:JSON.stringify({prompt:original,n:1})});
  const first=JSON.parse(sent[0]);
  assert.equal(first.n,1);
  const upload=new FormData();
  upload.set('prompt',original);upload.set('image',new Blob(['photo']),'original.png');
  await dispatch('https://api.openai.com/v1/images/edits',{body:upload});
  assert.equal(sent[1].get('image').name,'original.png');
  for(const prompt of [first.prompt,sent[1].get('prompt')]){
    assert.ok(prompt.startsWith(original));
    for(const line of entries)assert.equal(prompt.split(line).length,2);
  }
  await dispatch('https://api.openai.com/v1/images/generations',{body:JSON.stringify(first)});
  assert.equal(JSON.parse(sent[2]).prompt,first.prompt);
  assert.throws(()=>dispatch('https://api.openai.com/v1/images/generations',{body:'{}'}),/INVALID_CAROUSEL_SKILL_PROMPT/);
  assert.equal(sent.length,3);
});

test('a retail closing uses only the approved original pixels for the item and its three accessories',async()=>{
  const assets=[];
  for(const [index,base] of ['#dab45a','#b7b7bc','#684336','#ecece8'].entries()){
    // Asymmetric marks stand in for a date window, directional logos and seals.
    const bytes=await sharp(await png(90,130,base)).composite([{input:await png(14,8,'#282525'),left:15+index,top:105}]).png().toBuffer();
    assets.push(await asset(bytes));
  }
  const regions=assets.map((a,index)=>({referenceId:a.sha256,kind:index?'accessory':'product',crop:{x:0,y:0,width:1000,height:1000}}));
  const request=requestFor(assets[0],{regions});
  request.subjectType='physical-product';
  request.references=assets.slice(1).map(a=>({sha256:a.sha256,purpose:'subject'}));
  request.output={format:'4:5',locale:'ko'};
  Object.assign(request.batchDirection,{count:4,position:4,photoLayout:'original',caption:'시계 구매하기',body:'판매가 1,511,190원',
    referenceIds:assets.map(a=>a.sha256),referenceRoles:assets.map(a=>({referenceId:a.sha256,role:'subject',summary:'Original photo'}))});
  const prepared=await prepareCarouselEvidence({request,source:assets[0],references:assets.slice(1)});
  const background=await sharp(await png(600,750)).composite([{input:await png(30,30,'#030000'),left:560,top:125}]).png().toBuffer();
  const result=await compositeCarouselEvidence({request,prepared,bytes:background});
  assert.equal(result.report.regions.length,4);
  for(const [index,report] of result.report.regions.entries()){
    const rect=report.placedRect;
    const actual=await sharp(result.bytes).extract(rect).ensureAlpha().raw().toBuffer();
    const expected=await sharp(assets[index].bytes).resize(report.reservedRect.width,report.reservedRect.height,{fit:'inside'}).ensureAlpha().raw().toBuffer();
    assert.ok(actual.equals(expected),'photographed identifying marks survive the final export');
  }
  const leaked=await sharp(result.bytes).extract({left:560,top:125,width:30,height:30}).removeAlpha().raw().toBuffer();
  assert.ok(Math.min(...leaked)>100,'a generated phantom object cannot survive the color background');
  const zone={left:30,top:600,width:540,height:65};
  const withCTA=await sharp(result.bytes).extract(zone).png().toBuffer();
  const alternate=await compositeCarouselEvidence({request:{...request,batchDirection:{...request.batchDirection,caption:'전시 일정 확인하기'}},prepared,bytes:background});
  assert.equal(withCTA.equals(await sharp(alternate.bytes).extract(zone).png().toBuffer()),false,'edited approved CTA changes the visible text');
  await assert.rejects(prepareCarouselEvidence({request:{...request,batchDirection:{...request.batchDirection,protectedRegions:[]}},source:assets[0],references:assets.slice(1)}),/INVALID_CAROUSEL_EVIDENCE/);
});

test('retail page screenshots contribute a photo panel once and never put navigation or pagination on the ad',async()=>{
  const {retailPagePanels}=await import('../server/retail-reference-page.mjs');
  const {protectRetailPagePlan}=await import('../src/retail-reference-page.ts');
  // Simulated shop page with separate left/center/right masthead controls.
  const box=(x,y,w,h,fill)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'"/>';
  const header=box(8,12,20,9,'black')+box(90,11,68,11,'black')+box(216,11,17,10,'black');
  const product=box(50,100,142,130,'#ce9331')+box(96,146,51,32,'#fff');
  const tail=box(115,263,6,6,'#555')+box(20,330,210,5,'#333')+box(90,354,60,7,'#444');
  const screenshot=content=>sharp(Buffer.from('<svg width="240" height="420"><rect width="240" height="420" fill="white"/>'+header+content+tail+'</svg>')).png().toBuffer();
  const photo=await asset(await screenshot(product)), info=await asset(await screenshot(Array.from({length:9},(_,i)=>box(15,70+i*16,205,5,'#333')).join('')));
  assert.equal((await retailPagePanels(photo.bytes)).length,1);
  assert.deepEqual(await retailPagePanels(info.bytes),[]);
  const region=a=>({referenceId:a.sha256,kind:'product',crop:{x:0,y:0,width:1000,height:1000}});
  const card=a=>({photoLayout:'original',referenceIds:[a.sha256],protectedRegions:[region(a)]});
  const roles=[photo,info].map(a=>({referenceId:a.sha256,role:'subject',productGroup:1}));
  const previews=new Map(await Promise.all([photo,info].map(async a=>[a.sha256,await retailPagePanels(await sharp(a.bytes).jpeg().toBuffer())])));
  const plan={referenceRoles:roles,cards:[card(photo),card(info)]};
  const safe=await protectRetailPagePlan(plan,previews);
  assert.equal(safe.cards[1].protectedRegions[0].referenceId,photo.sha256);
  const separate=await protectRetailPagePlan({...plan,referenceRoles:[roles[0],{...roles[1],productGroup:2}]},previews);
  assert.equal(separate.cards[1].photoLayout,'type');
  const request=requestFor(photo,{regions:[region(photo)]});
  Object.assign(request,{subjectType:'physical-product',output:{locale:'ko',format:'4:5'}});
  Object.assign(request.batchDirection,{photoLayout:'original',position:1,count:5,caption:'Winter edition',body:'An amber floral bouquet'});
  const prepared=await prepareCarouselEvidence({request,source:photo});
  const r=prepared.regions[0].sourceRect;
  assert.ok(r.top>21 && r.top<=100 && r.top+r.height>=230 && r.top+r.height<263);
  assert.match(carouselEvidencePrompt(request),/Do not draw any others/);
  const generated=await sharp(await png(500,625)).composite([{input:await png(48,50,'#d50000'),left:0,top:220}]).png().toBuffer();
  const ad=await compositeCarouselEvidence({request,prepared,bytes:generated});
  const actual=await sharp(ad.bytes).extract(ad.report.regions[0].placedRect).ensureAlpha().raw().toBuffer();
  const reserved=ad.report.regions[0].reservedRect;
  const expected=await sharp(prepared.regions[0].bytes).resize(reserved.width,reserved.height,{fit:'inside'}).ensureAlpha().raw().toBuffer();
  assert.ok(actual.equals(expected),'neither generated objects nor approved lettering overwrite the product');
  const outside=await sharp(ad.bytes).extract({left:0,top:220,width:20,height:30}).removeAlpha().raw().toBuffer();
  assert.ok(Math.min(...outside)>100,'a second generated product is removed from the surround');
  const legacy=requestFor(info,{regions:[region(info)]});
  Object.assign(legacy,{subjectType:'physical-product'});legacy.batchDirection.photoLayout='original';
  await assert.rejects(prepareCarouselEvidence({request:legacy,source:info}),/INVALID_CAROUSEL_EVIDENCE/);
});

test('automatic retail cards remove a duplicate generated pack and keep the original front artwork',async()=>{
  const original=await asset(await sharp(await png(180,220,'#ffffff')).composite([
    {input:await png(100,140,'#dfb12a'),left:40,top:40},
    {input:await png(20,40,'#70192c'),left:105,top:124},
  ]).png().toBuffer());
  const request=requestFor(original,{composition:'hero',regions:[{referenceId:original.sha256,kind:'product',crop:{x:0,y:0,width:1000,height:1000}}]});
  request.subjectType='physical-product';
  Object.assign(request.batchDirection,{photoLayout:'original',purpose:'hook',position:1,caption:'실물 그대로',body:'12kg'});
  request.batchDirection.referenceRoles[0].photoUse='product';
  const prepared=await prepareCarouselEvidence({request,source:original});
  const poisoned=await sharp(await png(480,600,'#ffffff')).composite([{input:await png(120,280,'#004488'),left:100,top:100}]).png().toBuffer();
  const art=await compositeCarouselEvidence({request,prepared,bytes:poisoned});
  assert.equal(art.report.backdrop,'source-studio');
  assert.equal(art.report.regions.length,1);
  const {sourceRect,placedRect,reservedRect}=art.report.regions[0];
  const expected=await sharp(original.bytes).extract(sourceRect).resize(reservedRect.width,reservedRect.height,{fit:'inside'}).removeAlpha().raw().toBuffer();
  const actual=await sharp(art.bytes).extract(placedRect).removeAlpha().raw().toBuffer();
  // Exterior pure white can be transparent on a studio ground. Only the
  // enclosed printed area is compared against the independently resized source.
  const x0=Math.floor(placedRect.width*.20),x1=Math.ceil(placedRect.width*.80);
  for(let y=Math.floor(placedRect.height*.2);y<placedRect.height*.8;y++){
    const row=y*placedRect.width;
    assert.deepEqual(actual.subarray(3*(row+x0),3*(row+x1)),expected.subarray(3*(row+x0),3*(row+x1)));
  }
  const clean=await compositeCarouselEvidence({request,prepared,bytes:await png(480,600,'#ffffff')});
  assert.equal(clean.report.backdrop,'studio');
  const secondBackdrop=await sharp(await png(480,600,'#2751af')).composite([{input:await png(50,50,'#ffffff'),left:50,top:250}]).png().toBuffer();
  const other=await compositeCarouselEvidence({request,prepared,bytes:secondBackdrop});
  assert.equal(other.report.outputHash,art.report.outputHash,'rejected synthetic foregrounds never reach the delivered source-only studio');
  const gradient=Buffer.from('<svg width="480" height="600" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop stop-color="#504033"/><stop offset="1" stop-color="#f8f1da"/></linearGradient></defs><rect width="480" height="600" fill="url(#g)"/></svg>');
  const shaded=await compositeCarouselEvidence({request,prepared,bytes:await sharp(gradient).png().toBuffer()});
  assert.equal(shaded.report.backdrop,'studio','an empty set with dark but gradual light survives');
  request.batchDirection.referenceRoles[0].photoUse='information';
  await assert.rejects(prepareCarouselEvidence({request,source:original}),/INVALID_CAROUSEL_EVIDENCE/);
});

test('a screenshot contributes the whole selected photograph and a sales sheet cannot replace the pack',async()=>{
  const {bindRetailPhotoCards}=await import('../src/retail-photo-cards.ts');
  const ids=['1','2','3'].map(c=>c.repeat(64));
  const referenceRoles=ids.map((referenceId,i)=>({referenceId,role:'subject',photoUse:['page','information','contents'][i],productGroup:1}));
  const inputs=ids.map(id=>({id,purpose:'subject'}));
  const panel={x:0,y:190,width:1000,height:440};
  const crop={x:120,y:230,width:250,height:285};
  const cards=['hook','benefit','cta'].map((purpose,i)=>({purpose,composition:'detail',referenceIds:[ids[[0,2,1][i]]],protectedRegions:[{kind:'product',referenceId:ids[[0,2,1][i]],crop}]}));
  const plan=bindRetailPhotoCards({referenceRoles,cards},inputs,new Map([[ids[0],[panel]]]));
  assert.deepEqual(plan.cards.map(c=>c.referenceIds),[[ids[0]],[ids[2]],[ids[0]]]);
  assert.deepEqual(plan.cards[0].protectedRegions[0].crop,panel);
  assert.deepEqual(plan.cards[2].protectedRegions[0].crop,panel);
  const both={...cards[1],referenceIds:[ids[0],ids[2]],protectedRegions:[{referenceId:ids[0],kind:'product',crop},{referenceId:ids[2],kind:'product',crop}]};
  assert.deepEqual(bindRetailPhotoCards({referenceRoles,cards:[cards[0],both,cards[2]]},inputs,new Map([[ids[0],[panel]]])).cards[1].referenceIds,[ids[2]]);
  assert.throws(()=>bindRetailPhotoCards({referenceRoles,cards},inputs,new Map()),/INVALID_CAROUSEL_EVIDENCE/);
});
