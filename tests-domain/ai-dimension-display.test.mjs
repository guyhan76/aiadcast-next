import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {starterProject,prepareCampaign,automaticDimensionDraft,creativeCampaignDraft} from '../src/consumer-campaign.ts';
import {buildGenerationRequest,generationIssues} from '../src/generation.ts';
import {generationInputs} from '../src/generation-input.ts';
import {generatedCompatibilityKey,parseGenerated,projectWithGenerated} from '../src/generated.ts';
import {completeAdKey} from '../src/complete-ad.ts';
import {exportErrors} from '../src/model.ts';
import {projectAiDimensionKey,dimensionInputHash} from '../src/ai-dimension-display.ts';
import {GenerationService,normalizeGenerationRequest} from '../server/generation-service.mjs';
import {promptFor,OpenAIImageAdapter} from '../server/openai-image-adapter.mjs';
const bytes=await sharp({create:{width:864,height:1536,channels:4,background:'#cabbaa'}}).png().toBuffer(),hash=createHash('sha256').update(bytes).digest('hex');
const photo={name:'fixture.png',data:'data:image/png;base64,'+bytes.toString('base64'),width:864,height:1536,sha256:hash};
function project(layout='main',specType='rectangular'){const p=starterProject('other');return prepareCampaign({...p,product:photo,productName:'Fixture product',productProfile:{...p.productProfile,specType,material:'Verified input material'},dimensions:{...p.dimensions,width:'300',depth:'200',height:'100',visible:true,lines:false,displayUnit:'mm'},dimensionAnnotation:{method:'ai',mode:layout,snapshot:''}});}
const body=p=>({requestId:randomUUID(),projectId:p.id,request:buildGenerationRequest(p),...generationInputs(p)});
for(const layout of ['main','inset'])for(const shape of ['rectangular','flat','cylindrical'])test(`single generation prompt preserves exact axes and ${layout} layout for ${shape}`,async()=>{const p=project(layout,shape),r=normalizeGenerationRequest(buildGenerationRequest(p)),prompt=promptFor(r);assert.equal(r.dimensionDisplay.inputKey,projectAiDimensionKey(p));assert.equal(r.dimensionDisplay.inputHash,await dimensionInputHash(projectAiDimensionKey(p)));assert.equal(r.output.showDimensions,true);assert.equal(r.output.showDimensionLines,true);assert.match(prompt,/AI DIMENSION DISPLAY/);assert.match(prompt,layout==='main'?/DIRECT layout/:/INSET layout/);assert.doesNotMatch(prompt,/Do NOT add numeric dimensions|No dimension arrows|use a labelled specification panel if/);assert.match(prompt,/not a measured 3D reconstruction/);assert.match(prompt,/300 mm/);assert.match(prompt,/never borrow its facts, price, dimensions/);assert.equal(r.specifications.length,shape==='rectangular'?3:2);if(shape==='cylindrical')assert.equal(r.specifications[0].axis,'diameter');});
test('legacy hidden, plain advertising and located overlay modes retain their prompt behavior',()=>{const p=project();delete p.dimensionAnnotation;const plain=buildGenerationRequest(p);assert.equal(normalizeGenerationRequest(plain).dimensionDisplay,undefined);assert.doesNotMatch(promptFor(normalizeGenerationRequest(plain)),/AI DIMENSION DISPLAY/);p.dimensionAnnotation={mode:'inset',snapshot:''};const located=normalizeGenerationRequest(buildGenerationRequest(p));assert.equal(located.output.showDimensions,false);assert.match(promptFor(located),/Do NOT add numeric dimensions/);p.dimensionAnnotation=undefined;p.dimensions.visible=false;assert.match(promptFor(normalizeGenerationRequest(buildGenerationRequest(p))),/Do NOT add numeric dimensions/);});
test('server rejects unsupported modes, axes, units and source roles; client hash and review claims are not authority',()=>{const p=project(),r=buildGenerationRequest(p);for(const patch of [{dimensionDisplay:{method:'ai',version:1,layout:'guess'}},{dimensionDisplay:{method:'verified',version:1,layout:'main'}},{source:{...r.source,purpose:'style'}},{subjectType:'service'},{mode:'original'},{creativeDirection:null},{specifications:[...r.specifications].reverse()},{specifications:r.specifications.slice(1)},{output:{...r.output,displayUnit:'guess'}},{output:{...r.output,showDimensions:false}},{output:{...r.output,showDimensionLines:false}}])assert.throws(()=>normalizeGenerationRequest({...r,...patch}),/INVALID|SOURCE_REQUIRED/);const trusted=normalizeGenerationRequest({...r,dimensionDisplay:{...r.dimensionDisplay,inputHash:'fake',reviewed:true}});assert.notEqual(trusted.dimensionDisplay.inputHash,'fake');assert.equal(trusted.dimensionDisplay.reviewed,undefined);assert.ok(generationIssues({...p,generation:{...p.generation,mode:'original'}}).length);});
test('measurement/layout/unit/photo changes invalidate the hash, reusable result and human review',async()=>{const p=project(),r=normalizeGenerationRequest(buildGenerationRequest(p)),g={jobId:'fixture-generated',mode:'creative',role:'creative',model:'fixture',sourceHash:hash,createdAt:new Date().toISOString(),specificationKey:generatedCompatibilityKey(p),composition:'complete-ad',compositionKey:completeAdKey(p),asset:photo,dimensionDisplay:r.dimensionDisplay};let q=projectWithGenerated(p,g);assert.ok(exportErrors(q).some(s=>s.includes('직접 확인')));g.dimensionReview={inputHash:r.dimensionDisplay.inputHash,artifactHash:hash,values:true,axes:true,complete:true};q=projectWithGenerated(p,g);assert.deepEqual(exportErrors(q),[]);const parsed=await parseGenerated(JSON.parse(JSON.stringify(g)),async a=>a);assert.deepEqual(parsed.dimensionReview,g.dimensionReview);for(const patch of [{dimensions:{...p.dimensions,width:'301'}},{dimensions:{...p.dimensions,displayUnit:'cm'}},{dimensionAnnotation:{...p.dimensionAnnotation,mode:'inset'}},{product:{...photo,sha256:'a'.repeat(64)}}]){const changed={...q,...patch};assert.notEqual(projectAiDimensionKey(changed),projectAiDimensionKey(p));assert.ok(exportErrors(changed).length);assert.throws(()=>projectWithGenerated(changed,g),/STALE/);}await assert.rejects(parseGenerated({...g,dimensionDisplay:{...g.dimensionDisplay,inputHash:'a'.repeat(64)}},async a=>a),/INVALID_AI/);await assert.rejects(parseGenerated({...g,dimensionReview:{...g.dimensionReview,axes:false}},async a=>a),/INVALID_AI/);});
test('durable reservation and idempotency require artifact-bound review; no repeat call on retry/restart/accept',async t=>{const dir=mkdtempSync(join(tmpdir(),'ai-display-')),path=join(dir,'ledger.sqlite');let calls=0;const options={databasePath:path,enabled:true,providerConfigured:true,budgetMicros:1000000,adapter:{generate:async()=>{calls++;return {bytes,mime:'image/png',width:864,height:1536,sha256:hash,role:'creative',composition:'complete-ad',model:'fixture',usage:{},cost:{microUsd:1}};}}};let s=new GenerationService(options);t.after(async()=>{await s.close();rmSync(dir,{recursive:true,force:true});});const p=project(),input=body(p);const [a,b]=await Promise.all([s.create(input),s.create(input)]);assert.equal(a.job.id,b.job.id);await s.waitForIdle();assert.equal(calls,1);const job=s.job(a.job.id),before=s.wallet();assert.equal(before.reserved,1);assert.throws(()=>s.accept(job.id,hash),/AI_DIMENSION_REVIEW_REQUIRED/);for(const patch of [{axes:false},{inputHash:'a'.repeat(64)},{artifactHash:'b'.repeat(64)}])assert.throws(()=>s.accept(job.id,hash,{inputHash:job.dimensionDisplay.inputHash,artifactHash:hash,values:true,axes:true,complete:true,...patch}),/AI_DIMENSION_REVIEW_REQUIRED/);assert.deepEqual(s.wallet(),before);const review={inputHash:job.dimensionDisplay.inputHash,artifactHash:hash,values:true,axes:true,complete:true};s.accept(job.id,hash,review);s.accept(job.id,hash,review);assert.equal(s.wallet().available,2);assert.equal(s.wallet().reserved,0);await s.close();s=new GenerationService(options);assert.deepEqual(s.job(job.id).dimensionReview,review);assert.equal((await s.create(input)).job.id,job.id);assert.equal(calls,1);await assert.rejects(s.create({...input,request:buildGenerationRequest({...p,dimensionAnnotation:{...p.dimensionAnnotation,mode:'inset'}})}),/IDEMPOTENCY|REQUEST_ID/);});
test('generation budget and member credits remain enforced; administrator exemption never bypasses budget',async t=>{let calls=0;for(const admin of [false,true]){const s=new GenerationService({enabled:true,providerConfigured:true,testCredits:0,budgetMicros:0,adapter:{generate:async()=>{calls++;throw Error('unexpected');}}});t.after(()=>s.close());s.adminTestUnlimited=admin;await assert.rejects(s.create(body(project())),/BUDGET_NOT_AVAILABLE/);assert.equal(s.wallet().reserved,0);}const member=new GenerationService({enabled:true,providerConfigured:true,testCredits:0,budgetMicros:1000000});t.after(()=>member.close());await assert.rejects(member.create(body(project())),/NO_TEST_CREDITS/);assert.equal(calls,0);});
test('adapter makes exactly one image edit and asks it for a clean advertisement without arrows',async()=>{const r=normalizeGenerationRequest(buildGenerationRequest(project('inset'))),calls=[];const adapter=new OpenAIImageAdapter({apiKey:'fixture-not-a-real-key',fetchImpl:async(url,options)=>{calls.push({url,prompt:options.body.get('prompt')});return new Response(JSON.stringify({data:[{b64_json:bytes.toString('base64')}],usage:{input_tokens:1,output_tokens:1}}),{status:200,headers:{'Content-Type':'application/json'}});}});const result=await adapter.generate({request:r,source:{bytes,mime:'image/png',sha256:hash,width:864,height:1536},references:[],attemptId:randomUUID()});assert.equal(calls.length,1);assert.match(calls[0].url,/images\/edits$/);assert.match(calls[0].prompt,/MANUAL DIMENSION BASE/);assert.match(calls[0].prompt,/RESERVED INSET SPACE/);assert.match(calls[0].prompt,/NO PRICE WAS SUPPLIED/);assert.doesNotMatch(calls[0].prompt,/AI DIMENSION DISPLAY|MEASUREMENT SPAN PRIORITY/);assert.equal(result.composition,'complete-ad');});

for(const layout of ['main','inset','none'])for(const dimensionBased of [false,true])test(`customer ${layout} placement wins with dimension reference toggle ${dimensionBased}`,()=>{
 const p=project(layout);p.productName='G형 조립형 골판지박스';p.brief='Use a small dimension inset as a style reference';p.generation.dimensionBased=dimensionBased;p.generation.dimensionBasis='outer-body';
 const request=normalizeGenerationRequest(buildGenerationRequest(p)),prompt=promptFor(request);
 assert.equal(request.dimensionDisplay?.layout,layout==='none'?undefined:layout);
 assert.equal(request.output.showDimensions,layout!=='none');assert.equal(request.output.showDimensionLines,layout!=='none');assert.equal(!!request.dimensionPlan,dimensionBased);
 assert.deepEqual(request.specifications.map(s=>s.value),['300','200','100']);
 const guard=prompt.slice(prompt.lastIndexOf('CUSTOMER DIMENSION PLACEMENT'));
 assert.match(guard,/overrides any conflicting style reference/);
 if(layout==='main'){assert.match(guard,/MAIN ONLY/);assert.match(guard,/never fall back to an inset/);assert.match(guard,/Do not move measurements to a small product photo/);}
 else if(layout==='inset'){assert.match(guard,/INSET ONLY/);assert.match(guard,/SAME product/);assert.match(guard,/open\/closed state/);}
 else {assert.match(guard,/NO DIMENSION ARROWS/);assert.match(guard,/Do not draw measurement arrows/);}
});

for(const layout of ['main','inset','none'])test(`photo shape is preserved independently of ${layout} dimension labels`,()=>{
 const p=project(layout);p.dimensions.height='250';const r=normalizeGenerationRequest(buildGenerationRequest(p)),prompt=promptFor(r);
 assert.match(prompt,/PHOTO SHAPE PRIORITY/);assert.match(prompt,/Do not make the body taller, deeper, wider or thinner/);assert.match(prompt,/not a guarantee of identity, physical accuracy or arrow placement/);assert.doesNotMatch(prompt,/Reconcile named width|internal dimensions are for proportions|supplied size is guidance for generation/);
 assert.equal(r.dimensionPlan,undefined);assert.equal(r.dimensionDisplay?.layout,layout==='none'?undefined:layout);assert.match(prompt,/FINISHED premium advertising/);
});

test('historical original-photo background requests retain their empty-background prompt',()=>{const p=project('none');p.generation.mode='original';const r=normalizeGenerationRequest(buildGenerationRequest(p)),prompt=promptFor(r);assert.doesNotMatch(prompt,/PHOTO SHAPE PRIORITY/);assert.match(prompt,/Empty scene\/background only/);});

for(const locale of ['ko','en'])for(const layout of ['main','inset'])test(`reference span preserves full measured interval, numbers and photo order (${locale}/${layout})`,async()=>{
 const {dimensionReferenceSpanContract,displayedSpecifications}=await import('../server/openai-image-adapter.mjs');
 const p=project(layout);p.locale=locale;p.dimensions={...p.dimensions,width:'364',depth:'266',height:'30.23'};
 p.references=[{...photo,sha256:'b'.repeat(64)},{...photo,sha256:'c'.repeat(64)}];
 const r=normalizeGenerationRequest(buildGenerationRequest(p));r.references[1].purpose='style';const before=JSON.stringify(r),prompt=promptFor(r),c=dimensionReferenceSpanContract(r);
 assert.deepEqual(c.numericAuthority,displayedSpecifications(r));assert.deepEqual(c.references.map(x=>[x.image,x.mayEstablishMeasuredSpan]),[[1,true],[2,true],[3,false]]);
 assert.equal(c.numericAuthority.find(x=>x.axis==='depth').value,'266 mm');assert.match(prompt,/BOTH physical endpoints and the ENTIRE interval/);assert.match(prompt,/not a short adjacent segment/);assert.match(prompt,/after unit conversion/);assert.match(prompt,/Leave the unresolved arrow\/label unrendered/);assert.match(prompt,/not automatically verified/);assert.doesNotMatch(prompt,/notebook|laptop/i);assert.equal(JSON.stringify(r),before);
 const changed=normalizeGenerationRequest(buildGenerationRequest({...p,dimensions:{...p.dimensions,depth:'267'}}));assert.notEqual(changed.dimensionDisplay.inputHash,r.dimensionDisplay.inputHash);assert.equal(dimensionReferenceSpanContract(changed).numericAuthority.find(x=>x.axis==='depth').value,'267 mm');
});
test('span policy never creates annotations for hidden dimensions or legacy overlay',async()=>{
 const {dimensionReferenceSpanContract}=await import('../server/openai-image-adapter.mjs');
 for(const p of [project('none'),{...project(),dimensions:{...project().dimensions,visible:false},dimensionAnnotation:undefined},{...project(),dimensionAnnotation:{mode:'main',snapshot:''}}]){
 const r=normalizeGenerationRequest(buildGenerationRequest(p));assert.equal(dimensionReferenceSpanContract(r),null);assert.doesNotMatch(promptFor(r),/MEASUREMENT SPAN PRIORITY/);
 }
});
test('all ten product/reference images reach one mocked edit request in order',async()=>{
 const p=project('main');const refs=[];for(let i=0;i<9;i++){const b=await sharp({create:{width:12,height:12,channels:3,background:{r:i*20,g:50,b:90}}}).png().toBuffer();refs.push({name:`ref-${i}.png`,data:'data:image/png;base64,'+b.toString('base64'),sha256:createHash('sha256').update(b).digest('hex'),width:12,height:12});}p.references=refs;
 const r=normalizeGenerationRequest(buildGenerationRequest(p)),input=generationInputs(p);assert.equal(input.references.length,9);assert.deepEqual(r.references.map(x=>x.sha256),refs.map(x=>x.sha256));let calls=0;
 const adapter=new OpenAIImageAdapter({apiKey:'fixture-not-a-real-key',fetchImpl:async(url,options)=>{calls++;assert.match(url,/images\/edits$/);const images=options.body.getAll('image[]');assert.equal(images.length,10);for(let i=0;i<images.length;i++){const value=Buffer.from(await images[i].arrayBuffer());assert.equal(createHash('sha256').update(value).digest('hex'),[photo,...refs][i].sha256);}assert.match(options.body.get('prompt'),/RESERVED ARROW SPACE/);return Response.json({data:[{b64_json:bytes.toString('base64')}],usage:{input_tokens:1,output_tokens:1}});}});
 await adapter.generate({request:r,source:{bytes,mime:'image/png'},references:refs.map(x=>({bytes:Buffer.from(x.data.split(',')[1],'base64'),mime:'image/png'})),attemptId:randomUUID()});assert.equal(calls,1);
});

test('new submission from an old coordinate pilot draft restores the same original one-pass AI path',()=>{
 for(const layout of ['main','inset','none']){
  const old=project(layout);old.dimensionAnnotation={method:'manual',mode:layout,snapshot:'old',...(layout==='none'?{}:{coordinate:true})};
  const p=prepareCampaign(automaticDimensionDraft(old)),r=normalizeGenerationRequest(buildGenerationRequest(p));
  assert.equal(p.dimensionAnnotation.method,'ai');assert.equal(p.dimensionAnnotation.coordinate,undefined);
  assert.equal(old.dimensionAnnotation.method,'manual');
  assert.equal(r.output.manualDimensionBase,undefined);assert.equal(r.output.coordinateDimensionLayout,undefined);
  assert.equal(r.dimensionDisplay?.layout,layout==='none'?undefined:layout);
  assert.equal(r.output.showDimensionLines,layout!=='none');
  assert.equal(creativeCampaignDraft(old).dimensionAnnotation.method,'ai');
 }
});
test('MiniPC named dimensions retain mm versus cm display; no silent unit reinterpretation',()=>{
 const p=project('main');p.dimensions={...p.dimensions,width:'206.3',depth:'77.1',height:'222.1',displayUnit:'mm'};
 const mm=normalizeGenerationRequest(buildGenerationRequest(p)),cm=normalizeGenerationRequest(buildGenerationRequest({...p,dimensions:{...p.dimensions,displayUnit:'cm'}}));
 assert.deepEqual(mm.specifications,cm.specifications);
 const a=promptFor(mm),b=promptFor(cm);
 for(const v of ['206.3 mm','77.1 mm','222.1 mm'])assert.ok(a.includes(v));
 for(const v of ['20.63 cm','7.71 cm','22.21 cm'])assert.ok(b.includes(v));
 assert.match(a,/parallel to each actual projected edge/);
 assert.doesNotMatch(a,/MANUAL DIMENSION BASE:/);
});

test('projection contract is attached only to requested dimension arrows, without a second paid generation',async()=>{
 for(const layout of ['main','inset','none']){
  const r=normalizeGenerationRequest(buildGenerationRequest(project(layout))),p=promptFor(r);
  assert.equal(p.includes('PROJECTED DIMENSION GEOMETRY'),layout!=='none');
  if(layout!=='none'){
   assert.match(p,/A \+ d\*n and B \+ d\*n/);
   assert.match(p,/gap at both ends identical/);
   assert.match(p,/same physical shared corner/);
   assert.match(p,/sloping bottom edge gets a parallel sloping dimension arrow/);
   assert.match(p,/not by the screen left\/right/);
  }
 }
});
test('precision edit recognizes misplaced dimension arrows and protects other artwork',async()=>{
 const {dimensionGeometryRepairRequested,dimensionRepairMaskRule}=await import('../server/dimension-geometry-guidance.mjs');
 const {selectiveEditPrompt}=await import('../server/selective-image-edit.mjs');
 for(const text of ['가로, 세로의 화살표 끝지점 위치와 화살표의 기울기가 맞지 않아. 제품 모서리와 맞춰줘.','규격선 기울기와 끝점 수정','Align the dimension arrows with the actual product edges']){
  assert.ok(dimensionGeometryRepairRequested(text));
  assert.match(selectiveEditPrompt(text),/DIMENSION POSITION REPAIR/);
  assert.match(selectiveEditPrompt(text),/Preserve all existing exact values, units and axis names/);
  assert.match(dimensionRepairMaskRule(text),/narrow corridors/);
  assert.match(dimensionRepairMaskRule(text),/protect the product silhouette/);
 }
 for(const text of ['가격을 39900원으로 수정','하늘을 화창하게 변경','규격선 위치는 그대로 유지하고 가격을 변경','Change the price but keep the dimension lines unchanged.']){
  assert.equal(dimensionGeometryRepairRequested(text),false);
  assert.doesNotMatch(selectiveEditPrompt(text),/DIMENSION POSITION REPAIR/);
  assert.equal(dimensionRepairMaskRule(text),'');
 }
});

import {buildVectorRepairPrompt,parseVectorRepairPrompt} from '../src/dimension-vector-request.mjs';
import {normalizeVectorRepair,vectorDimensionPlan,vectorDimensionSvg,composeVectorRepair} from '../server/dimension-vector-overlay.mjs';
import {approvedReferenceSpans} from '../src/reference-span-registration.mjs';
import {markedSpans} from '../src/dimension-axis-binding.mjs';
import {prepareSelectiveEdit,compositeSelectiveEdit} from '../server/selective-image-edit.mjs';

const vectorPrompt=buildVectorRepairPrompt('ko',[{axis:'width',value:'206.3',unit:'mm'},{axis:'depth',value:'77.1',unit:'mm'},{axis:'height',value:'222.1',unit:'mm'}],true);
const vectorContract=parseVectorRepairPrompt(vectorPrompt);
// Manually selected approximate landmarks from the visible advertisement
// in the 11/30 12:16 screenshot. This tests projected geometry, not live AI.
function reportedVectorFixture(){
 const p=([x,y])=>[Math.round(x/578*1000),Math.round(y/841*1000)];
 const outline=[[250,187],[380,144],[500,153],[500,517],[380,525],[250,506]].map(p);
 return {located:true,outline,edges:[{axis:'width',start:outline[5],end:outline[4]},{axis:'depth',start:outline[4],end:outline[3]},{axis:'height',start:outline[2],end:outline[3]}],erase:[[[240,70],[550,70],[550,130],[240,130]].map(p)],protected:[[15,90,215,515],[0,585,578,825]].map(([x,y,u,v])=>[...p([x,y]),...p([u,v])])};
}
test('reported MiniPC projected edges: shared real corner, distinct slopes, equal perpendicular gaps and exact labels',()=>{
 const normalized=normalizeVectorRepair(reportedVectorFixture(),vectorContract);assert.ok(normalized);
 const plan=vectorDimensionPlan(normalized.landmarks,vectorContract,578,841);assert.ok(plan);
 const [w,d,h]=plan.planned;
 assert.deepEqual(w.end,d.start);assert.deepEqual(d.end,h.end);
 assert.ok(w.b[1]-w.a[1]>10);assert.ok(d.b[1]-d.a[1]<-5);
 for(const e of plan.planned){
  assert.ok(Math.abs(e.b[0]-e.a[0]-(e.end[0]-e.start[0]))<1e-7);
  assert.ok(Math.abs(e.b[1]-e.a[1]-(e.end[1]-e.start[1]))<1e-7);
  assert.ok(Math.abs(Math.hypot(e.a[0]-e.start[0],e.a[1]-e.start[1])-w.gap)<1e-7);
  assert.ok(Math.abs(Math.hypot(e.b[0]-e.end[0],e.b[1]-e.end[1])-w.gap)<1e-7);
 }
 const svg=vectorDimensionSvg(plan);
 for(const text of ['가로','206.3','세로','77.1','높이','222.1','mm'])assert.ok(svg.includes(text));
 assert.equal(parseVectorRepairPrompt(vectorPrompt+'\n가격도 변경'),null);
 const bad=reportedVectorFixture();bad.edges[1].start=bad.outline[2];assert.equal(normalizeVectorRepair(bad,vectorContract),null);
});
test('reference guide geometry is tied to exact reviewed photo and dimensions only',()=>{
 const hash='36dbfc654f6b0e433074b0f473b9d6055b256db5a05c13059b0ec926f10105b1';
 const spans=approvedReferenceSpans(hash,'rectangular',['206.3','77.1','222.1'],1858/1928);assert.ok(spans);
 assert.equal(approvedReferenceSpans(hash,'rectangular',['77.1','206.3','222.1'],1858/1928),null);
 assert.equal(approvedReferenceSpans('a'.repeat(64),'rectangular',['206.3','77.1','222.1'],1858/1928),null);
 const w=713,h=740,pad=163,W=w+pad*2,H=h+pad*2,map=([x,y])=>[(x*w+pad)/W,(y*h+pad)/H];
 const l={located:true,clean:true,outline:spans.outline.map(map),edges:spans.edges.map(e=>({...e,start:map(e.start),end:map(e.end)})),protectedText:[],inset:null};
 assert.ok(vectorDimensionPlan(l,vectorContract,W,H));
});
test('position-only precision edit erases old marks with one mocked image edit and overlays computed arrows; outside pixels remain identical',async()=>{
 const width=1024,height=1536,raw=reportedVectorFixture(),normalized=normalizeVectorRepair(raw,vectorContract);
 const point=p=>p.map((v,i)=>v/1000*(i?height:width));
 const polygon=raw.outline.map(p=>point(p).join(',')).join(' ');
 const artwork=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="#14304e"/><polygon points="'+polygon+'" fill="#1c2129"/><rect x="30" y="180" width="200" height="400" fill="#334f66"/><rect x="450" y="150" width="280" height="30" fill="white"/></svg>')).png().toBuffer();
 const clean=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="#14304e"/><polygon points="'+polygon+'" fill="#1c2129"/><rect x="30" y="180" width="200" height="400" fill="#334f66"/></svg>')).png().toBuffer();
 const original={dataUrl:'data:image/png;base64,'+artwork.toString('base64'),sha256:createHash('sha256').update(artwork).digest('hex'),width,height};
 const prepared=await prepareSelectiveEdit(original,{mode:'instruction'},false);
 const calls=[];
 const adapter=new OpenAIImageAdapter({apiKey:'fixture-not-real',enableEdits:true,fetchImpl:async(url,opts)=>{
  calls.push(url);
  if(url.endsWith('/chat/completions')){
   const p=JSON.parse(opts.body),name=p.response_format.json_schema.name;
   const proposal=name==='dimension_position_plan'?raw:{certain:true,assignments:markedSpans(normalized.landmarks.edges).map(e=>({span:e.id,axis:e.axis}))};
   return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(proposal)}}],usage:{prompt_tokens:100,completion_tokens:100}});
  }
  assert.match(url,/images\/edits$/);assert.ok(opts.body.get('mask'));
  assert.match(opts.body.get('prompt'),/Erase ONLY the old dimension annotations/);
  return Response.json({data:[{b64_json:clean.toString('base64')}],usage:{input_tokens:1,output_tokens:1}});
 }});
 const generated=await adapter.editRegion({...prepared,prompt:vectorPrompt,attemptId:'vector-regression'});
 const final=await compositeSelectiveEdit(prepared.source,prepared.mask,generated,original.sha256);
 assert.equal(calls.filter(u=>u.endsWith('/images/edits')).length,1);
 assert.equal(calls.filter(u=>u.endsWith('/chat/completions')).length,2);
 assert.equal(final.preservation.changedOutsidePixels,0);assert.ok(final.preservation.changedSelectedPixels>0);
 const old=await sharp(artwork).ensureAlpha().raw().toBuffer(),next=await sharp(final.bytes).ensureAlpha().raw().toBuffer();
 const pixel=(b,x,y)=>b.subarray((y*width+x)*4,(y*width+x)*4+4);
 assert.deepEqual(pixel(next,700,600),pixel(old,700,600)); // actual product
 assert.deepEqual(pixel(next,100,350),pixel(old,100,350)); // protected advertising copy
 assert.notDeepEqual(pixel(next,500,160),pixel(old,500,160)); // erased old mark
});

import {resolveDimensionEditPrompt} from '../src/dimension-vector-request.mjs';
import {changedDimensionLabels,planDimensionLabels,dimensionLabelSvg} from '../server/dimension-label-repair.mjs';

const tomatoOriginal=buildVectorRepairPrompt('ko',[{axis:'width',value:'350',unit:'mm'},{axis:'depth',value:'250',unit:'mm'},{axis:'height',value:'300',unit:'mm'}]);
const tomatoRequested=tomatoOriginal.replace('350 mm','400 mm').replace('250 mm','300 mm');
const tomatoPrompt=resolveDimensionEditPrompt(tomatoOriginal,tomatoRequested);
const tomatoContract=parseVectorRepairPrompt(tomatoPrompt);
const tomatoLabels={located:true,labels:[
 {axis:'width',oldValue:'350',oldUnit:'mm',box:[480,609,780,640],layout:'axis-value',ink:'light'},
 {axis:'depth',oldValue:'250',oldUnit:'mm',box:[88,570,260,624],layout:'value',ink:'light'}
]};
test('reported tomato-box 350/250/300 -> 400/300/300 routes only the two changed values and retains the existing arrows',()=>{
 assert.equal(tomatoContract.mode,'labels');
 assert.deepEqual(tomatoContract.previous.map(m=>m.value),['350','250','300']);
 assert.deepEqual(tomatoContract.measurements.map(m=>m.value),['400','300','300']);
 assert.deepEqual(changedDimensionLabels(tomatoContract).map(m=>m.next.axis),['width','depth']);
 const legacy=tomatoOriginal.replace('규격을 수정해주세요. 상품과 나머지 광고는 그대로 유지해주세요.','규격선 위치만 수정해주세요. 제품 모서리 양 끝과 평행하게 배치하고 상품과 나머지 광고는 그대로 유지해주세요.');
 assert.equal(parseVectorRepairPrompt(resolveDimensionEditPrompt(legacy,legacy.replace('350 mm','400 mm').replace('250 mm','300 mm'))).mode,'labels');
 const partial=parseVectorRepairPrompt(resolveDimensionEditPrompt(tomatoOriginal,'가로 400mm로 변경'));
 assert.deepEqual(partial.measurements.map(m=>m.value),['400','250','300']);
 assert.equal(changedDimensionLabels(partial).length,1);
 assert.equal(parseVectorRepairPrompt(resolveDimensionEditPrompt(tomatoOriginal,'규격선 위치를 제품 모서리에 맞춰줘')).mode,undefined);
 const combined='가로 400mm로 변경하고 가격도 바꿔줘';
 assert.equal(resolveDimensionEditPrompt(tomatoOriginal,combined),combined);
 assert.equal(resolveDimensionEditPrompt(tomatoOriginal,'하늘을 맑게 변경'),'하늘을 맑게 변경');
});
test('label-only geometry accepts safe compact text boxes, not old-value mismatches, overlap, missing axes or oversized masks',()=>{
 const plan=planDimensionLabels(tomatoLabels,tomatoContract,1024,1536);
 assert.ok(plan);
 assert.deepEqual(plan.rows.map(r=>r.lines),[['가로 400 mm'],['300 mm']]);
 const svg=dimensionLabelSvg(plan);assert.match(svg,/400 mm/);assert.match(svg,/300 mm/);assert.doesNotMatch(svg,/350 mm|250 mm|높이/);
 for(const labels of [[{...tomatoLabels.labels[0],oldValue:'400'},tomatoLabels.labels[1]],[tomatoLabels.labels[0]],[tomatoLabels.labels[0],{...tomatoLabels.labels[1],box:tomatoLabels.labels[0].box}],[{...tomatoLabels.labels[0],box:[0,0,900,900]},tomatoLabels.labels[1]]])assert.equal(planDimensionLabels({located:true,labels},tomatoContract,1024,1536),null);
});
test('label edit uses one localization and one masked cleanup; old arrows, height, product and price remain byte-identical',async()=>{
 const width=1024,height=1536;
 // The mock boxes follow the layout of the reported open-carton ad, not a live vision result.
 const scene='<rect width="1024" height="1536" fill="#293b27"/><path d="M170 640 L320 720 L815 660 L800 900 L320 980 L170 850 Z" fill="#b3a18a"/><path d="M310 1000 L820 940 M140 860 L285 990 M850 660 L850 900" stroke="white" stroke-width="7"/><rect x="35" y="1200" width="950" height="150" fill="#d40000"/><rect x="860" y="760" width="100" height="22" fill="white"/>';
 const svg=body=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536">'+body+'</svg>');
 const oldMarks='<rect x="515" y="944" width="205" height="20" fill="white"/><rect x="110" y="894" width="120" height="20" fill="white"/>';
 const artwork=await sharp(svg(scene+oldMarks)).png().toBuffer(),clean=await sharp(svg(scene)).png().toBuffer();
 const original={dataUrl:'data:image/png;base64,'+artwork.toString('base64'),sha256:createHash('sha256').update(artwork).digest('hex'),width,height};
 const prepared=await prepareSelectiveEdit(original,{mode:'instruction'},false),calls=[];
 const adapter=new OpenAIImageAdapter({apiKey:'fixture-not-real',enableEdits:true,fetchImpl:async(url,opts)=>{
  calls.push(url);
  if(url.endsWith('/chat/completions')){
   const payload=JSON.parse(opts.body);assert.equal(payload.response_format.json_schema.name,'dimension_label_plan');
   assert.match(payload.messages[1].content[0].text,/350 mm/);assert.match(payload.messages[1].content[0].text,/400 mm/);
   return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(tomatoLabels)}}],usage:{prompt_tokens:100,completion_tokens:100}});
  }
  assert.match(url,/images\/edits$/);assert.ok(opts.body.get('mask'));assert.match(opts.body.get('prompt'),/Erase ONLY the dimension text/);
  return Response.json({data:[{b64_json:clean.toString('base64')}],usage:{input_tokens:10,input_tokens_details:{text_tokens:4,image_tokens:6},output_tokens:5}});
 }});
 const generated=await adapter.editRegion({...prepared,prompt:tomatoPrompt,attemptId:'tomato-label-regression'});
 const final=await compositeSelectiveEdit(prepared.source,prepared.mask,generated,original.sha256);
 assert.equal(calls.filter(u=>u.endsWith('/chat/completions')).length,1);assert.equal(calls.filter(u=>u.endsWith('/images/edits')).length,1);
 assert.equal(final.preservation.changedOutsidePixels,0);assert.ok(final.preservation.changedSelectedPixels>0);assert.ok(final.cost.microUsd>0);
 const old=await sharp(artwork).ensureAlpha().raw().toBuffer(),next=await sharp(final.bytes).ensureAlpha().raw().toBuffer();
 const pixel=(b,x,y)=>b.subarray((y*width+x)*4,(y*width+x)*4+4);
 for(const p of [[850,800],[900,770],[600,800],[50,1250],[310,1000]])assert.deepEqual(pixel(next,...p),pixel(old,...p));
 assert.notDeepEqual(pixel(next,516,945),pixel(old,516,945));
});
test('unlocated numeric text stops before paid image editing with a dimension-specific error and known localization usage',async()=>{
 const original={dataUrl:'data:image/png;base64,'+bytes.toString('base64'),sha256:hash,width:864,height:1536};
 const prepared=await prepareSelectiveEdit(original,{mode:'instruction'},false);let imageCalls=0;
 const adapter=new OpenAIImageAdapter({apiKey:'fixture-not-real',enableEdits:true,fetchImpl:async(url)=>{
  if(!url.endsWith('/chat/completions')){imageCalls++;throw Error('unexpected paid image edit');}
  return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({located:false,labels:[]})}}],usage:{prompt_tokens:100,completion_tokens:100}});
 }});
 await assert.rejects(adapter.editRegion({...prepared,prompt:tomatoPrompt,attemptId:'tomato-label-unlocated'}),e=>e.code==='DIMENSION_LABEL_UNCLEAR'&&!e.uncertain&&e.knownCostMicros>0);
 assert.equal(imageCalls,0);
});

test('hidden dimension context does not override independently typed precision edits',()=>{
 const context=buildVectorRepairPrompt('ko',[{axis:'width',value:'206.3',unit:'mm'},{axis:'depth',value:'77.1',unit:'mm'},{axis:'height',value:'222.1',unit:'mm'}],true);
 for(const input of ['', '가격을 599,000원으로 변경', '상세 문구 수정', '무료배송 삭제', '가로 400mm로 변경하고 가격도 바꿔줘']){
  assert.equal(resolveDimensionEditPrompt(context,input),input);
 }
 const change=parseVectorRepairPrompt(resolveDimensionEditPrompt(context,'가로 400mm로 변경'));
 assert.equal(change.mode,'labels');
 assert.deepEqual(change.measurements.map(m=>m.value),['400','77.1','222.1']);
 assert.deepEqual(change.previous.map(m=>m.value),['206.3','77.1','222.1']);
 const position=parseVectorRepairPrompt(resolveDimensionEditPrompt(context,'규격선 위치를 제품 모서리에 맞춰줘'));
 assert.equal(position.knownView,true);assert.deepEqual(position.measurements.map(m=>m.value),['206.3','77.1','222.1']);
});
