import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {manualPlan,manualIncomplete} from '../src/manual-dimensions.ts';
import {proposeDimensionPlacement,withCoordinatePlacement,coordinatePreview,coordinateReview} from '../src/coordinate-dimension-plan.ts';
import {analyzeCoordinateResult,validateCoordinateReview} from '../server/coordinate-dimension-generation.mjs';
import {approvedReference,registerApprovedReference,refineRegisteredSpans} from '../src/reference-span-registration.mjs';
import {markedSpans} from '../src/dimension-axis-binding.mjs';
import {ProviderFailure,hashBytes} from '../server/openai-image-adapter.mjs';
const landmarks={located:true,clean:true,outline:[[.26,.30],[.51,.22],[.67,.27],[.67,.60],[.51,.65],[.26,.62]],edges:[{axis:'width',start:[.26,.62],end:[.51,.65]},{axis:'depth',start:[.51,.65],end:[.67,.60]},{axis:'height',start:[.67,.27],end:[.67,.60]}],protectedText:[[.05,.03,.9,.1],[.04,.84,.92,.1]],inset:null};
const compositionKey=JSON.stringify({manualDimensionBase:true,coordinateDimensionLayout:'main'});
const dimensions={width:'206.3',depth:'77.1',height:'222.1',displayUnit:'mm'};
const request={output:{coordinateDimensionLayout:'main',locale:'ko',format:'4:5',displayUnit:'mm',compositionKey},productProfile:{specType:'rectangular'},productName:'MiniPC',specifications:[{axis:'width',value:dimensions.width,unit:'mm'},{axis:'depth',value:dimensions.depth,unit:'mm'},{axis:'height',value:dimensions.height,unit:'mm'}]};
const bytes=await sharp({create:{width:720,height:900,channels:3,background:'#f4f5f6'}}).png().toBuffer();
const asset={sha256:hashBytes(bytes),width:720,height:900,bytes,cost:{microUsd:120000,usd:.12}};
const axisAudit={certain:true,assignments:markedSpans(landmarks.edges).map(e=>({span:e.id,axis:e.axis}))};
const evidence={version:1,artifactHash:asset.sha256,landmarks,axisAudit};
const fixture=()=>({format:'4:5',locale:'ko',generation:{mode:'creative'},productProfile:request.productProfile,dimensions:{...dimensions},dimensionAnnotation:{method:'manual',mode:'main',coordinate:true,snapshot:''},generated:{composition:'complete-ad',compositionKey,asset}});
const job={artifactId:asset.sha256,artifact:asset,dimensionLandmarks:evidence};
test('MiniPC clean-base fixture: complete auto placement keeps exact dimensions and common pixel clearance',()=>{
 const p=withCoordinatePlacement(fixture(),evidence);
 assert.equal(p.dimensionAnnotation.manual.confirmed,false);
 assert.ok(manualIncomplete(p));
 const preview=coordinatePreview(p),plan=manualPlan(preview,preview.dimensionAnnotation.manual);
 assert.deepEqual(plan.planned.map(e=>e.text),['206.3 mm','77.1 mm','222.1 mm']);
 assert.ok(plan.planned.every(e=>Math.abs(Math.hypot(e.a[0]-e.start[0],e.a[1]-e.start[1])-27)<1e-8));
 assert.equal(p.dimensionAnnotation.manual.confirmed,false);
 assert.throws(()=>coordinateReview(p),/REVIEW_REQUIRED/);
 assert.ok(validateCoordinateReview(request,job,coordinateReview(preview)));
});
test('missing or stale evidence, unconfirmed review, already drawn arrows and unavailable space fail closed',()=>{
 const p=fixture();
 assert.throws(()=>withCoordinatePlacement(p,{...evidence,artifactHash:'b'.repeat(64)}),/INVALID_DIMENSION_EVIDENCE/);
 assert.throws(()=>proposeDimensionPlacement(p,{...landmarks,clean:false,outline:[],edges:[]}),/UNCERTAIN/);
 assert.throws(()=>proposeDimensionPlacement(p,{...landmarks,protectedText:[[0,0,1,1]]}),/NO_SAFE_SPACE/);
 const placed=coordinatePreview(withCoordinatePlacement(p,evidence)),review=coordinateReview(placed);
 assert.equal(validateCoordinateReview(request,job,{...review,artifactHash:'b'.repeat(64)}),null);
 assert.equal(validateCoordinateReview(request,job,{...review,placement:{...review.placement,confirmed:false}}),null);
 assert.equal(validateCoordinateReview(request,job,{...review,placement:{...review.placement,snapshot:'stale'}}),null);
});
test('two independent mocked checks share original image job cost; image bytes unchanged',async()=>{
 let calls=0;
 const result=await analyzeCoordinateResult({request,result:asset,attemptId:'fixture-attempt',Failure:ProviderFailure,assist:async body=>{
  calls++;assert.equal(body.sourceHash,asset.sha256);assert.match(body.image,/^data:image\/jpeg;base64,/);
  return {kind:body.kind,requestId:body.requestId,sourceHash:body.sourceHash,...(body.kind==='dimension-axis-audit'?{audit:axisAudit}:{landmarks}),cost:{microUsd:3500}};
 }});
 assert.equal(calls,2);assert.equal(result.bytes,bytes);assert.equal(result.cost.microUsd,127000);
 assert.deepEqual(result.dimensionLandmarks,evidence);
 const ordinary={...request,output:{...request.output,coordinateDimensionLayout:undefined}};
 assert.equal(await analyzeCoordinateResult({request:ordinary,result:asset,assist:()=>{throw Error('Unexpected call');}}),asset);
});
test('existing marks: keep paid base for preview only, not a completed ad',async()=>{
 const result=await analyzeCoordinateResult({request,result:asset,attemptId:'fixture-attempt',Failure:ProviderFailure,assist:async body=>({kind:body.kind,requestId:body.requestId,sourceHash:body.sourceHash,landmarks:{...landmarks,clean:false,outline:[],edges:[]},cost:{microUsd:3500}})});
 assert.equal(result.bytes,bytes);assert.equal(result.cost.microUsd,123500);
 assert.equal(result.dimensionLandmarks.status,'review-required');assert.equal(result.dimensionLandmarks.reason,'DIMENSION_EXISTING_MARKS');assert.equal(result.dimensionLandmarks.manualAllowed,false);
 const p=withCoordinatePlacement(fixture(),result.dimensionLandmarks);assert.ok(manualIncomplete(p));assert.equal(coordinatePreview(p),p);
 const approved=coordinateReview(coordinatePreview(withCoordinatePlacement(fixture(),evidence)));
 assert.equal(validateCoordinateReview(request,{...job,dimensionLandmarks:result.dimensionLandmarks},approved),null);
});
test('uncertain axes retain original with explicit admin-only manual review; no false AI confirmation',async()=>{
 const result=await analyzeCoordinateResult({request,result:asset,attemptId:'fixture-unclear',Failure:ProviderFailure,assist:async body=>({kind:body.kind,requestId:body.requestId,sourceHash:body.sourceHash,landmarks:{...landmarks,located:false,outline:[],edges:[]},cost:{microUsd:3500}})});
 assert.equal(result.bytes,bytes);assert.equal(result.cost.microUsd,123500);
 assert.equal(result.dimensionLandmarks.status,'review-required');assert.equal(result.dimensionLandmarks.manualAllowed,true);
 const p=withCoordinatePlacement(fixture(),result.dimensionLandmarks),reviewJob={...job,dimensionLandmarks:result.dimensionLandmarks};
 assert.equal(p.dimensionAnnotation.manual.operatorReview,true);assert.equal(p.dimensionAnnotation.manual.confirmed,false);
 assert.equal(coordinatePreview(p),p);assert.throws(()=>coordinateReview(p),/REVIEW_REQUIRED/);
 const normal=coordinateReview(coordinatePreview(withCoordinatePlacement(fixture(),evidence)));
 assert.equal(validateCoordinateReview(request,reviewJob,normal),null);
 const placement={...p.dimensionAnnotation.manual,axes:normal.placement.axes,clearBase:true,confirmed:true};
 const edited={...p,dimensionAnnotation:{...p.dimensionAnnotation,manual:placement}};
 const review=coordinateReview(edited);
 assert.ok(validateCoordinateReview(request,reviewJob,review));assert.equal(validateCoordinateReview(request,reviewJob,{...review,placement:{...placement,confirmed:false}}),null);
});
test('independent reviewer rejects width/depth reversal but preserves the original for operator review',async()=>{
 const swapped={certain:true,assignments:axisAudit.assignments.map(a=>({...a,axis:a.axis==='width'?'depth':a.axis==='depth'?'width':a.axis}))};
 let calls=0;
 const result=await analyzeCoordinateResult({request,result:asset,attemptId:'fixture-swap',Failure:ProviderFailure,assist:async body=>{
  calls++;return {kind:body.kind,requestId:body.requestId,sourceHash:body.sourceHash,...(body.kind==='dimension-axis-audit'?{audit:swapped}:{landmarks}),cost:{microUsd:3500}};
 }});
 assert.equal(calls,2);assert.equal(result.bytes,bytes);assert.equal(result.cost.microUsd,127000);
 assert.equal(result.dimensionLandmarks.reason,'DIMENSION_AXIS_AUDIT_FAILED');assert.equal(result.dimensionLandmarks.manualAllowed,true);
 const pending=withCoordinatePlacement(fixture(),result.dimensionLandmarks);assert.ok(manualIncomplete(pending));assert.equal(coordinatePreview(pending),pending);
 assert.throws(()=>withCoordinatePlacement(fixture(),{...evidence,axisAudit:swapped}),/DIMENSION_AXIS_AUDIT_FAILED/);
 const reviewed=coordinatePreview(withCoordinatePlacement(fixture(),evidence)),receipt=coordinateReview(reviewed);
 assert.equal(validateCoordinateReview(request,{...job,dimensionLandmarks:{...evidence,axisAudit:swapped}},receipt),null);
 const a=receipt.placement.axes;
 const altered={...receipt,placement:{...receipt.placement,axes:{...a,width:{...a.depth},depth:{...a.width}}}};
 assert.equal(validateCoordinateReview(request,job,altered),null);
});
test('crowded layout retains audited landmarks and original bytes without auto-approval',async()=>{
 const crowded={...landmarks,protectedText:[[0,0,1,1]]};let calls=0;
 const result=await analyzeCoordinateResult({request,result:asset,attemptId:'fixture-crowded',Failure:ProviderFailure,assist:async body=>{calls++;return {kind:body.kind,requestId:body.requestId,sourceHash:body.sourceHash,...(body.kind==='dimension-axis-audit'?{audit:axisAudit}:{landmarks:crowded}),cost:{microUsd:3500}};}});
 assert.equal(calls,2);assert.equal(result.bytes,bytes);assert.equal(result.cost.microUsd,127000);assert.equal(result.dimensionLandmarks.reason,'DIMENSION_NO_SAFE_SPACE');assert.deepEqual(result.dimensionLandmarks.landmarks,crowded);
 const p=withCoordinatePlacement(fixture(),result.dimensionLandmarks);assert.ok(manualIncomplete(p));assert.equal(coordinatePreview(p),p);
 assert.equal(validateCoordinateReview(request,{...job,dimensionLandmarks:result.dimensionLandmarks},{kind:'coordinate',artifactHash:asset.sha256,placement:{...p.dimensionAnnotation.manual,confirmed:true}}),null);
});
test('unknown supplier usage is not settled as a normal preview',async()=>{
 await assert.rejects(analyzeCoordinateResult({request,result:asset,attemptId:'fixture-unknown',Failure:ProviderFailure,assist:async()=>{throw new ProviderFailure('PROVIDER_UNCERTAIN');}}),e=>e.code==='PROVIDER_UNCERTAIN'&&e.uncertain);
});

test('known vision failure retains already-paid original with the actual known cost',async()=>{
 const result=await analyzeCoordinateResult({request,result:asset,attemptId:'fixture-invalid-vision',Failure:ProviderFailure,assist:async()=>{throw new ProviderFailure('PROVIDER_INVALID_RESPONSE',{uncertain:false,knownCostMicros:3500});}});
 assert.equal(result.bytes,bytes);assert.equal(result.cost.microUsd,123500);
 assert.equal(result.dimensionLandmarks.status,'review-required');assert.equal(result.dimensionLandmarks.reason,'DIMENSION_ANALYSIS_FAILED');
 const p=withCoordinatePlacement(fixture(),result.dimensionLandmarks);assert.ok(manualIncomplete(p));
});

test('actual reported MiniPC view: right margin uses compact height label; all three axes retain equal gap',()=>{
 const p={...fixture(),format:'9:16',generated:{...fixture().generated,asset:{...asset,width:864,height:1536}}};
 const map=([x,y])=>[(87.4+.4625*x/1480*617)/360,(165.4+.4625*y/1536*640)/640];
 const match={located:true,clean:true,outline:[[276,249],[764,45],[1194,76],[1202,1486],[764,1490],[276,1490]].map(map),edges:[['width',[276,1490],[764,1490]],['depth',[764,1490],[1202,1486]],['height',[1194,76],[1202,1486]]].map(([axis,start,end])=>({axis,start:map(start),end:map(end)})),protectedText:[],inset:null};
 const placement=proposeDimensionPlacement(p,match),plan=manualPlan(p,placement);
 assert.equal(placement.compactHeightLabel,true);
 assert.deepEqual(plan.planned.map(e=>e.text),['206.3 mm','77.1 mm','222.1 mm']);
 const gaps=plan.planned.map(e=>Math.hypot(e.a[0]-e.start[0],e.a[1]-e.start[1]));
 assert.ok(gaps.every(g=>Math.abs(g-gaps[0])<1e-7));assert.equal(plan.planned[2].stacked,true);
 assert.ok(plan.planned.every(e=>e.label[0]+e.label[2]<=plan.width));
 const seeded={...p,dimensionAnnotation:{...p.dimensionAnnotation,manual:{...placement,operatorReview:true,confirmed:false}}};
 assert.ok(manualIncomplete(seeded));assert.throws(()=>coordinateReview(seeded),/REVIEW_REQUIRED/);
 assert.equal(coordinatePreview(seeded).dimensionAnnotation.manual.confirmed,true);
 assert.equal(seeded.dimensionAnnotation.manual.confirmed,false);
});
test('reference registration finds a transformed known reference, rejects unrelated pixels and binds exact source and dimensions',()=>{
 const hash='36dbfc654f6b0e433074b0f473b9d6055b256db5a05c13059b0ec926f10105b1';
 assert.equal(approvedReference(hash,'rectangular',['206.3','77.1','222.1'],1858/1928),true);
 assert.equal(approvedReference(hash,'rectangular',['77.1','206.3','222.1'],1858/1928),false);
 assert.equal(approvedReference('f'.repeat(64),'rectangular',['206.3','77.1','222.1'],1858/1928),false);
 let seed=9321;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>24),cells=Array.from({length:60*60},rand);
 function src(max){const w=Math.round(max*1480/1536),h=max,p=new Uint8Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const u=x/w*58,v=y/h*58,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;p[y*w+x]=Math.round(cells[j*60+i]*(1-a)*(1-b)+cells[j*60+i+1]*a*(1-b)+cells[(j+1)*60+i]*(1-a)*b+cells[(j+1)*60+i+1]*a*b);}return{w,h,p};}
 function dst(source,max){const w=Math.round(max*9/16),h=max,p=new Uint8Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=Math.round((x-max*.138)/.46),j=Math.round((y-max*.26)/.46);p[y*w+x]=i>=0&&i<source.w&&j>=0&&j<source.h?source.p[j*source.w+i]:220;}return{w,h,p};}
 const source=src(640),coarseSource=src(400),target=dst(source,640),coarseTarget=dst(coarseSource,400);
 const match=registerApprovedReference({source,coarseSource,target,coarseTarget});assert.ok(match);assert.ok(match.score>.9);assert.deepEqual(match.edges.map(e=>e.axis),['width','depth','height']);
 assert.ok(Math.abs(match.edges[0].end[0]-.65)<.025);
 assert.equal(registerApprovedReference({source,coarseSource,target:{...target,p:new Uint8Array(target.w*target.h)},coarseTarget:{...coarseTarget,p:new Uint8Array(coarseTarget.w*coarseTarget.h)}}),null);
});

test('local reference refinement follows actual sloping lower edge, not the original flat reference',()=>{
 const w=360,h=640,p=new Uint8Array(w*h);
 // Pixel silhouette: actual left base slopes down by 7 px; front base is level.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const bottom=x<235?449+7*(x-141)/94:456;
  p[y*w+x]=x>=141&&x<=319&&y>=180&&y<=bottom?25:190;
 }
 const n=([x,y])=>[x/w,y/h],outline=[[141,230],[235,174],[318,180],[319,454],[235,454],[141,454]].map(n);
 const match={outline,score:.9,edges:[{axis:'width',start:outline[5],end:outline[4]},{axis:'depth',start:outline[4],end:outline[3]},{axis:'height',start:outline[2],end:outline[3]}]};
 const next=refineRegisteredSpans({w,h,p},match);
 assert.deepEqual(next.edges.map(e=>e.axis),['width','depth','height']);
 assert.ok((next.edges[0].end[1]-next.edges[0].start[1])*h>3);
 assert.deepEqual(next.edges[0].end,next.edges[1].start);
 assert.deepEqual(next.edges[1].end,next.edges[2].end);
 assert.equal(refineRegisteredSpans({w,h,p:new Uint8Array(w*h).fill(100)},match),match);
});
