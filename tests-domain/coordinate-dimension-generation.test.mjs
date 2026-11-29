import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {manualPlan,manualIncomplete} from '../src/manual-dimensions.ts';
import {proposeDimensionPlacement,withCoordinatePlacement,coordinatePreview,coordinateReview} from '../src/coordinate-dimension-plan.ts';
import {analyzeCoordinateResult,validateCoordinateReview} from '../server/coordinate-dimension-generation.mjs';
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
