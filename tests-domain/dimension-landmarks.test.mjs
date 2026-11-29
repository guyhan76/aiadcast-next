import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validLandmarks,projectedArrow,safeLandmarkPlan} from '../src/dimension-landmarks.mjs';
import {normalizeLandmarkRequest,landmarkPayload,validLandmarkProposal,normalizeLandmarkProposal} from '../server/dimension-landmark-assistant.mjs';
const axes=['width','depth','height'];
// Manually selected illustrative pixel landmarks from the supplied MiniPC screenshot.
// This is a coordinate regression fixture, not an AI prediction or physical measurement.
const point=(x,y)=>[x/720,y/900];
const screenshot={
 located:true,clean:true,
 outline:[[370,182],[514,122],[626,135],[633,483],[515,493],[371,488]].map(p=>point(...p)),
 edges:[{axis:'width',start:point(371,488),end:point(515,493)},{axis:'depth',start:point(515,493),end:point(633,483)},{axis:'height',start:point(626,135),end:point(633,483)}],
 protectedText:[[.015,.02,.49,.56],[.04,.634,.9,.26],[.02,.921,.94,.065]],inset:null
};
test('MiniPC full physical spans: identical perpendicular clearance and original edge vector',()=>{
 assert.equal(validLandmarks(screenshot,axes),true);
 for(const [i,edge] of screenshot.edges.entries()){
  const arrow=projectedArrow(edge.start,edge.end,i===2?-.025:.025,720,900);
  for(const [start,end] of [[arrow.start,arrow.a],[arrow.end,arrow.b]])assert.ok(Math.abs(Math.hypot(end[0]-start[0],end[1]-start[1])-18)<1e-9);
  assert.ok(Math.abs(arrow.b[0]-arrow.a[0]-arrow.end[0]+arrow.start[0])<1e-9);
  assert.ok(Math.abs(arrow.b[1]-arrow.a[1]-arrow.end[1]+arrow.start[1])<1e-9);
  assert.ok(Math.abs((arrow.a[0]-arrow.start[0])*(arrow.end[0]-arrow.start[0])+(arrow.a[1]-arrow.start[1])*(arrow.end[1]-arrow.start[1]))<1e-8);
 }
});
test('reject degenerate, swapped vertical, missing, duplicate, nonfinite and malformed spans',()=>{
 for(const edges of [screenshot.edges.slice(0,2),[screenshot.edges[0],screenshot.edges[0],screenshot.edges[2]],[...screenshot.edges.slice(0,2),{axis:'height',start:point(371,488),end:point(515,493)}],[{...screenshot.edges[0],end:point(371,488)},...screenshot.edges.slice(1)],[null,...screenshot.edges.slice(1)],[{...screenshot.edges[0],start:[NaN,.5]},...screenshot.edges.slice(1)],[{...screenshot.edges[0],start:point(30,100)},...screenshot.edges.slice(1)]]){
  assert.equal(validLandmarks({...screenshot,edges},axes),false);
 }
 assert.throws(()=>projectedArrow([.5,.5],[.5,.5],.025,720,900),/TOO_SHORT/);
});
test('existing baked arrows or unclear source may return no coordinates, never claim a usable placement',()=>{
 for(const flags of [{clean:false},{located:false}]){
  assert.equal(validLandmarks({...screenshot,...flags},axes),false);
  assert.equal(validLandmarks({...screenshot,...flags,outline:[],edges:[]},axes),true);
 }
});
test('actual geometry rejects lines and labels crossing the product or protected advertising copy',()=>{
 const outline=[[.25,.25],[.65,.25],[.65,.65],[.25,.65]];
 const proposal={located:true,clean:true,outline,edges:[{axis:'width',start:[.25,.65],end:[.65,.65]},{axis:'height',start:[.65,.25],end:[.65,.65]}],protectedText:[[.04,.03,.9,.12]],inset:null};
 assert.equal(validLandmarks(proposal,['width','height']),true);
 const horizontal=projectedArrow([.25,.65],[.65,.65],.03,1000,1000);
 const plan={width:1000,height:1000,planned:[{...horizontal,label:[400,700,100,30]}]};
 assert.equal(safeLandmarkPlan(proposal,plan),true);
 assert.equal(safeLandmarkPlan(proposal,{...plan,planned:[{...projectedArrow([.25,.65],[.65,.65],-.03,1000,1000),label:[400,700,100,30]}]}),false);
 assert.equal(safeLandmarkPlan(proposal,{...plan,planned:[{...horizontal,label:[400,70,100,30]}]}),false);
 assert.equal(safeLandmarkPlan(proposal,{...plan,planned:[{...horizontal,label:[400,400,100,30]}]}),false);
});
test('AI request permits only bounded JPEG previews and no arbitrary credentials or model controls',()=>{
 const body={kind:'dimension-landmarks',requestId:'dims-fixture-123',targetLocale:'ko',sourceHash:'a'.repeat(64),specType:'rectangular',layout:'main',productName:'미니PC',image:'data:image/jpeg;base64,/9j/AAAA',references:[],apiKey:'private-key',model:'unapproved'};
 const request=normalizeLandmarkRequest(body),payload=landmarkPayload(request);
 assert.equal(request.apiKey,undefined);assert.equal(request.model,undefined);
 assert.equal(payload.response_format.json_schema.strict,true);
 assert.equal(JSON.stringify(payload).includes('private-key'),false);
 assert.equal(validLandmarkProposal(screenshot,request),true);
 assert.throws(()=>normalizeLandmarkRequest({...body,image:'https://private.example/image'}),/INVALID_ASSISTANT_REQUEST/);
 assert.throws(()=>normalizeLandmarkRequest({...body,specType:'unknown'}),/INVALID_ASSISTANT_REQUEST/);
});

test('integer wire coordinates are normalized without changing any named axis endpoints',()=>{
 const body={specType:'rectangular',productName:'MiniPC',layout:'main',image:'data:image/jpeg;base64,/9j/AAAA',references:[]};
 const point=p=>p.map(v=>Math.round(v*1000));
 const wire={located:true,clean:true,outline1000:screenshot.outline.map(point).reverse(),edges1000:screenshot.edges.map(e=>({...e,start:point(e.start),end:point(e.end)})),protected1000:[[10,10,200,100]],inset1000:null};
 const result=normalizeLandmarkProposal(wire,body);assert.ok(result);
 assert.deepEqual(result.edges,wire.edges1000.map(e=>({...e,start:e.start.map(v=>v/1000),end:e.end.map(v=>v/1000)})));
 assert.deepEqual(result.protectedText,[[.01,.01,.19,.09]]);
 assert.equal(landmarkPayload(body).response_format.json_schema.schema.properties.edges1000.items.properties.start.items.type,'integer');
 assert.equal(normalizeLandmarkProposal({...wire,edges1000:[...wire.edges1000.slice(0,2),{...wire.edges1000[2],start:[1001,1]}]},body),null);
});
