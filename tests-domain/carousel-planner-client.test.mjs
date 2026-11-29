import assert from 'node:assert/strict';
import {test,beforeEach} from 'node:test';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import ts from 'typescript-compiler';

// Execute the real client planner while replacing browser image work and HTTP.
// No test can call the provider, mutate persistent storage or spend credits.
let source=await readFile(new URL('../src/carousel-planner.ts',import.meta.url),'utf8');
source=source
  .replace("import {apiRequest,ApiRequestFailure} from './generation-client';",`class ApiRequestFailure extends Error {code='';}
    const apiRequest=(path,body,signal)=>globalThis.carouselPlanningClient.api(path,body,signal);`)
  .replace("import {dimensionInputHash} from './ai-dimension-display';","const dimensionInputHash=value=>globalThis.carouselPlanningClient.hash(value);")
  .replace("import {betaSession} from './beta-session';","const betaSession=()=>({user:{id:globalThis.carouselPlanningClient.owner}});")
  .replace("import {photoRole} from './photo-roles';","const photoRole=(project,sha256)=>project.referenceRoles?.[sha256]??'subject';")
  .replace("import {loadImage,referenceAssets,type Project} from './model';","const loadImage=async(data)=>({data});const referenceAssets=project=>[project.product,...project.references??[]].filter(Boolean);")
  .replace("import {referenceJpeg} from './reference-jpeg';","const referenceJpeg=image=>image.data;")
  .replace("import {creativeSettings} from './creative';","const creativeSettings=project=>project.campaign.creative;")
  .replace("from './story-carousel'",`from ${JSON.stringify(new URL('../src/story-carousel.ts',import.meta.url).href)}`);
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {planCarousel}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const approved=(count=4,style='story')=>({version:2,style,continuity:'Same actual serum bottle and readable dark lettering.',
  cards:Array.from({length:count},(_,i)=>({scene:`Scene ${i+1}.`,caption:`Headline ${i+1}.`,body:'',
    purpose:i===0?'hook':i===count-1?'cta':'scene',layout:'immersive',motion:''}))});
const project=()=>({id:'customer-project',locale:'ko',requestedImageCount:4,productName:'실제 세럼',
  productProfile:{industryDetail:'화장품',material:'제공된 제품을 소개. 사람 없이.'},
  product:{sha256:'style-image',data:'style-image-must-not-reach-planner'},
  references:[{sha256:'subject-image',data:'data:image/jpeg;base64,/9j/AAAA'}],referenceRoles:{'style-image':'style','subject-image':'subject'},
  campaign:{creative:{note:'마지막에 제품 보기. 효과 보장 문구 제외.',copyMode:'ai'}},
  copy:{ko:{title:'Generated starting text',description:'Generated description'}}});
beforeEach(()=>{
  const storage=new Map();globalThis.sessionStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
  const state={owner:'owner-a',calls:[],storage,hash:async value=>createHash('sha256').update(value).digest('hex')};
  state.api=async(path,body,signal)=>{state.calls.push({path,body,signal});return {requestId:body.requestId,plan:approved(body.count,body.style==='auto'?'story':body.style)};};
  globalThis.carouselPlanningClient=state;
});

test('client sends auto v2, actual-subject reference and separate customer facts/restrictions',async()=>{
  const result=await planCarousel(project()),{calls}=globalThis.carouselPlanningClient;
  assert.equal(result.version,2);assert.equal(result.style,'story');assert.equal(calls.length,1);
  const {path,body,signal}=calls[0];assert.equal(path,'/api/assistant');assert.equal(body.style,'auto');
  assert.equal(body.count,4);assert.equal(body.photo,'data:image/jpeg;base64,/9j/AAAA');
  assert.deepEqual(JSON.parse(body.brief),{product:'실제 세럼',industry:'화장품',description:'제공된 제품을 소개. 사람 없이.',requests:'마지막에 제품 보기. 효과 보장 문구 제외.'});
  assert.equal(signal.aborted,false);
});

test('explicit count/style and manual wording reach planning without overriding existing media order',async()=>{
  const p=project();p.carouselStyle='seasonal';p.campaign.creative.copyMode='manual';
  p.copy.ko={title:'고객이 쓴 제목',description:'고객이 쓴 설명'};
  const before=structuredClone(p),result=await planCarousel(p,undefined,3),body=globalThis.carouselPlanningClient.calls[0].body;
  assert.equal(result.cards.length,3);assert.equal(result.style,'seasonal');
  assert.deepEqual(JSON.parse(body.brief).approvedCopy,p.copy.ko);assert.deepEqual(p,before);
});

test('request IDs reuse unchanged inputs and distinguish style, requested count and account',async()=>{
  const p=project();await planCarousel(p);await planCarousel(p);
  await planCarousel({...p,carouselStyle:'editorial'});await planCarousel(p,undefined,3);
  globalThis.carouselPlanningClient.owner='owner-b';await planCarousel(p);
  const ids=globalThis.carouselPlanningClient.calls.map(call=>call.body.requestId);
  assert.equal(ids[0],ids[1]);assert.equal(new Set(ids).size,4);
});

test('wrong style, legacy output or mismatched request IDs are rejected before callers can apply a plan',async()=>{
  const state=globalThis.carouselPlanningClient,p={...project(),carouselStyle:'editorial'};
  state.api=async(_path,body)=>({requestId:body.requestId,plan:approved(body.count,'seasonal')});
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
  state.api=async(_path,body)=>({requestId:body.requestId,plan:{continuity:'Legacy',cards:approved().cards.map(({scene,caption})=>({scene,caption}))}});
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
  state.api=async()=>({requestId:'different-request',plan:approved(4,'editorial')});
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
});

test('canceling before or during planning prevents result application while retaining in-flight idempotency',async()=>{
  const before=new AbortController();before.abort();
  await assert.rejects(planCarousel(project(),before.signal),error=>error.name==='AbortError');
  const state=globalThis.carouselPlanningClient;assert.equal(state.calls.length,0);assert.equal(state.storage.size,0);
  const during=new AbortController();
  state.api=async(_path,body,signal)=>{during.abort();assert.equal(signal.aborted,true);return {requestId:body.requestId,plan:approved()};};
  await assert.rejects(planCarousel(project(),during.signal),error=>error.name==='AbortError');
  assert.equal(state.storage.size,1);
});
