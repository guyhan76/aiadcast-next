import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {GenerationService} from '../server/generation-service.mjs';
import {OpenAIImageAdapter,ProviderFailure,hashBytes,imageUsageCost,carouselProviderInputs} from '../server/openai-image-adapter.mjs';
import {carouselRequests} from '../server/story-carousel.mjs';
import {batchPrice} from '../src/batch-price.ts';
import {imageRecipes} from '../src/image-skills.ts';

const usage={input_tokens:30,input_tokens_details:{text_tokens:20,image_tokens:10},output_tokens:100};
const cost=imageUsageCost(usage).microUsd;
const png=(width,height,background)=>sharp({create:{width,height,channels:4,background}}).png().toBuffer();
async function asset(bytes){
 const {width,height}=await sharp(bytes).metadata();
 return {bytes,width,height,mime:'image/png',sha256:hashBytes(bytes),data:'data:image/png;base64,'+bytes.toString('base64'),name:'provided.png'};
}
async function fixture(count=8){
 const model=await asset(await png(200,300,'#41588c'));
 const pair=await asset(await sharp(await png(400,240,'#864438')).composite([
  {input:await png(200,220,'#987651'),left:200,top:0},
  {input:await png(400,20,'#241540'),left:0,top:220}
 ]).png().toBuffer());
 const style=await asset(await png(100,100,'#d2bce3'));
 const descriptor=(photo,purpose)=>({sha256:photo.sha256,role:'visual-reference',purpose});
 const request={version:1,mode:'creative',operation:'image-ad-creative',subjectType:'service',productName:'Provided clinic',productProfile:{category:'services'},
  brief:'Create distinct clinic advertising layouts using original evidence.',source:descriptor(model,'subject'),references:[descriptor(pair,'subject'),descriptor(style,'style')],
  copy:{title:'Clinic'},creativeDirection:{visual:{id:'auto'}},specifications:[],output:{format:'4:5',locale:'ko',showDimensions:false,compositionKey:'v3 customer snapshot'}};
 const compositions=['hero','typography','comparison','diagram','editorial','detail','gallery','closing'];
 const plan={version:3,style:'expert',continuity:'One clinic brand and consistent purple typography. Keep supplied original evidence intact.',compositionPolicy:'varied',
  referenceRoles:[{referenceId:model.sha256,role:'model',summary:'A reference advertising model.'},
   {referenceId:pair.sha256,role:'before-after',summary:'Provided comparison pair including its original label row.'},
   {referenceId:style.sha256,role:'style',summary:'Palette only.'}],
  cards:Array.from({length:count},(_,index)=>({scene:`Approved distinct scene ${index+1}.`,caption:`Headline ${index+1}`,body:`Supporting copy ${index+1}`,
   purpose:index===0?'hook':index===count-1?'cta':index===2?'evidence':'explain',layout:index%2?'editorial':'immersive',motion:'',
   primarySkill:['adcreative','editorial-spread','abstract-geometry','macro'][index%4],accentSkills:['studio-key-fill'],
   composition:compositions[index%8],modelPolicy:index===0?'new':'none',referenceIds:index===2?[pair.sha256,style.sha256]:index===3?[]:[model.sha256,style.sha256],
   protectedRegions:index===2?[{referenceId:pair.sha256,kind:'before-after',crop:{x:0,y:0,width:1000,height:1000}}]:[]}))};
 return {request,plan,model,pair,style,generated:await png(1024,1280,'#faf4ff')};
}
function providerResponse(bytes){return Response.json({data:[{b64_json:bytes.toString('base64')}],usage},{headers:{'x-request-id':'req_test-carousel'}});}

test('eight v3 cards reach the real adapter with assigned instructions, original evidence, stable retry and one charge per image',async t=>{
 const f=await fixture(),sent=[];
 const adapter=new OpenAIImageAdapter({apiKey:'fixture-key',fetchImpl:async(url,options)=>{
  const form=options.body instanceof FormData;
  const prompt=form?options.body.get('prompt'):JSON.parse(options.body).prompt;
  const files=form?[...options.body.entries()].filter(([key])=>key==='image'||key==='image[]').map(([,value])=>value):[];
  const hashes=await Promise.all(files.map(async file=>hashBytes(Buffer.from(await file.arrayBuffer()))));
  sent.push({url,prompt,hashes});
  return providerResponse(f.generated);
 }});
 const service=new GenerationService({enabled:true,providerConfigured:true,testCredits:0,budgetMicros:8_000_000,adapter});
 t.after(()=>service.close());
 service.recordTestPurchase({purchaseId:'directed-eight-fixture',credits:100,unit:'credit-v2'});
 const id='ads-'+'a'.repeat(64),body={requestId:id,projectId:id,request:f.request,source:f.model,references:[f.pair,f.style],batch:{id,count:8,quote:batchPrice(service.wallet(),8),storyPlan:f.plan}};
 const accepted=await service.create(body);
 await service.waitForIdle();
 const result=service.batchSummary(id);
 assert.equal(sent.length,8);assert.equal(result.jobs.length,8);assert.ok(result.jobs.every(job=>job.state==='ready'));
 assert.deepEqual(result.wallet.credits,{available:60,reserved:0});
 assert.equal(service.ledger.budget(service.period()).spent_micros,8*cost);
 for(const [index,job] of result.jobs.entries()){
  const card=f.plan.cards[index],recipe=imageRecipes.find(item=>item.id===card.primarySkill);
  assert.equal(job.carousel.primary,card.primarySkill);assert.deepEqual(job.carousel.accents,card.accentSkills);
  assert.ok(sent[index].prompt.includes(recipe.instruction));
  assert.ok(sent[index].prompt.includes(card.caption));assert.ok(sent[index].prompt.includes(card.body));
  assert.ok(!sent[index].hashes.includes(f.model.sha256),'a decorative reference model is not recycled');
  assert.ok(!sent[index].hashes.includes(f.pair.sha256),'original evidence bypasses generative editing');
  const stored=JSON.parse(service.db.prepare('SELECT request_json FROM generation_records WHERE id=?').get(job.id).request_json);
  assert.equal(stored.source.sha256,f.model.sha256,'original fingerprint input is unchanged');
  assert.deepEqual(stored.batchDirection.referenceIds,card.referenceIds);
 }
 assert.equal(sent[3].url,'https://api.openai.com/v1/images/generations');
 assert.deepEqual(sent[0].hashes,[f.style.sha256]);
 assert.match(sent[0].prompt,/distinct fictional adult advertising model/);
 const evidenceJob=service.job(result.jobs[2].id),report=evidenceJob.carousel.evidence;
 assert.equal(report.regions[0].referenceId,f.pair.sha256);assert.equal(report.outputHash,evidenceJob.artifactId);
 const delivered=Buffer.from(evidenceJob.artifact.dataUrl.split(',')[1],'base64');
 const placed=report.regions[0].placedRect;
 const expected=await sharp(f.pair.bytes).resize(placed.width,placed.height).ensureAlpha().raw().toBuffer();
 const actual=await sharp(delivered).extract(placed).ensureAlpha().raw().toBuffer();
 assert.deepEqual(actual,expected,'the original complete pair and label row survive resize and composition');
 assert.ok(result.review.similarPairs.some(pair=>pair.first===1&&pair.second===2));
 assert.equal(result.review.review,'human-review-required');
 const retried=await service.create(body);assert.equal(retried.reused,true);
 assert.deepEqual(retried.jobs.map(job=>job.id),accepted.jobs.map(job=>job.id));assert.equal(sent.length,8);
 assert.deepEqual(retried.wallet,result.wallet);
});

test('provider reference order follows declared hashes even when adapter assets are reordered',async()=>{
 const f=await fixture(),request=carouselRequests(f.request,f.plan)[0];
 request.batchDirection.modelPolicy='preserve';
 request.batchDirection.referenceIds=[f.model.sha256,f.style.sha256];
 const original=structuredClone(request);
 const result=carouselProviderInputs(request,f.style,[f.pair,f.model]);
 assert.equal(result.source.sha256,f.model.sha256);assert.equal(result.references[0].sha256,f.style.sha256);
 assert.equal(result.request.source.sha256,result.source.sha256);assert.equal(result.request.references[0].sha256,result.references[0].sha256);
 assert.deepEqual(request,original);
});

test('a mixed product-and-model reference retains the actual product while replacing only the decorative model',async()=>{
 const f=await fixture(),request=carouselRequests(f.request,f.plan)[0];
 request.subjectType='physical-product';request.operation='image-product-concept';
 request.batchDirection.referenceRoles[0].role='mixed';
 const result=carouselProviderInputs(request,f.model,[f.pair,f.style]);
 assert.equal(result.source.sha256,f.model.sha256);
 assert.equal(result.request.source.sha256,f.model.sha256);
 assert.equal(result.request.batchDirection.modelPolicy,'new');
 assert.ok(!result.references.some(photo=>photo.sha256===f.pair.sha256));
});

test('recorded recipe selection matches the prompt after per-card copy exclusions',async()=>{
 const f=await fixture(),request=carouselRequests(f.request,f.plan)[0];let prompt='';
 request.batchDirection.primary='natural-window-light';
 request.batchDirection.caption='자연광 없이도 선명하게';
 const adapter=new OpenAIImageAdapter({apiKey:'fixture-key',fetchImpl:async(url,options)=>{
  prompt=options.body instanceof FormData?options.body.get('prompt'):JSON.parse(options.body).prompt;
  return providerResponse(f.generated);
 }});
 const result=await adapter.generate({request,source:f.model,references:[f.pair,f.style],attemptId:'copy-exclusion-fixture'});
 assert.notEqual(result.carousel.primary,'natural-window-light');
 assert.ok(prompt.includes(imageRecipes.find(recipe=>recipe.id===result.carousel.primary).instruction));
});

test('invalid protected sources fail before a provider call; paid composition failure retains the observed supplier cost',async()=>{
 const f=await fixture(),request=carouselRequests(f.request,f.plan)[2];let calls=0;
 const invalidAdapter=new OpenAIImageAdapter({apiKey:'fixture-key',fetchImpl:async()=>{calls++;return providerResponse(f.generated);}});
 await assert.rejects(invalidAdapter.generate({request,source:f.model,references:[{...f.pair,bytes:f.style.bytes},f.style],attemptId:'invalid-evidence-fixture'}),error=>error.code==='INVALID_CAROUSEL_EVIDENCE'&&!error.uncertain);
 assert.equal(calls,0);
 const adapter=new OpenAIImageAdapter({apiKey:'fixture-key',fetchImpl:async()=>{
  calls++;request.batchDirection.protectedRegions[0].crop.width=980;
  return providerResponse(f.generated);
 }});
 await assert.rejects(adapter.generate({request,source:f.model,references:[f.pair,f.style],attemptId:'compose-failure-fixture'}),error=>
  error.code==='CAROUSEL_COMPOSITION_FAILED'&&!error.uncertain&&error.knownCostMicros===cost);
 assert.equal(calls,1);
});

test('v3 planning reserves and releases its larger bounded allowance without changing legacy assistant pricing or retry',async t=>{
 const holds=[];let service;
 service=new GenerationService({providerConfigured:true,assistantEnabled:true,budgetMicros:1_000_000,assistantAdapter:async({request})=>{
  holds.push(service.ledger.budget(service.period()).held_micros);
  if(request.requestId.includes('fail'))throw new ProviderFailure('PROVIDER_REJECTED',{uncertain:false});
  return {cost:{microUsd:2000},plan:{fixture:true}};
 }});
 t.after(()=>service.close());
 const request={kind:'carousel-plan',requestId:'plan-reservation-fixture',planVersion:3,targetLocale:'ko',brief:'Eight original clinic cards',count:8,style:'auto',references:[]};
 await service.assist(request);await service.assist(request);
 assert.deepEqual(holds,[180000]);assert.equal(service.ledger.budget(service.period()).held_micros,0);
 assert.equal(service.ledger.budget(service.period()).spent_micros,2000);
 await assert.rejects(service.assist({...request,requestId:'plan-fail-fixture'}),/PROVIDER_REJECTED/);
 assert.equal(service.ledger.budget(service.period()).held_micros,0);
 await service.assist({kind:'carousel-plan',requestId:'legacy-plan-fixture',targetLocale:'ko',brief:'Legacy',count:4,style:'story'});
 assert.deepEqual(holds,[180000,180000,120000]);
});

test('the initial product diagram receives the original printed pack after generation',async()=>{
 const f=await fixture(4);
 const {request,plan,pair:pack,style}=f;
 const descriptor=(photo,purpose)=>({sha256:photo.sha256,role:'visual-reference',purpose});
 Object.assign(request,{subjectType:'physical-product',productName:'Retail pack',source:descriptor(style,'style'),references:[descriptor(pack,'subject')]});
 plan.referenceRoles=[{referenceId:pack.sha256,role:'subject',summary:'Original printed package'},plan.referenceRoles[2]];
 const crop={x:100,y:0,width:800,height:1000};
 for(const [i,card] of plan.cards.entries()){
  card.referenceIds=[style.sha256,pack.sha256];
  card.protectedRegions=i===2?[{referenceId:pack.sha256,kind:'package',crop}]:[];
 }
 const cards=carouselRequests(request,plan);
 const uploaded=[];
 const adapter=new OpenAIImageAdapter({apiKey:'fixture',fetchImpl:async(url,{body})=>{
  const files=[...body.entries()].filter(([key])=>key==='image'||key==='image[]');
  uploaded.push(await Promise.all(files.map(async([,file])=>hashBytes(Buffer.from(await file.arrayBuffer())))));
  if(uploaded.length===2)assert.match(body.get('prompt'),/Do not draw any package/);
  return providerResponse(f.generated);
 }});
 const options={source:style,references:[pack],attemptId:'pack-fixture'};
 await adapter.generate({...options,request:cards[0]});
 const result=await adapter.generate({...options,request:cards[2]});
 assert.deepEqual(uploaded,[[style.sha256,pack.sha256],[style.sha256]]);
 const [region]=result.carousel.evidence.regions;
 assert.equal(region.referenceId,pack.sha256);
 const rect=region.placedRect;
 const expected=await sharp(pack.bytes).extract(region.sourceRect).resize(rect.width,rect.height).ensureAlpha().raw().toBuffer();
 const actual=await sharp(result.bytes).extract(rect).ensureAlpha().raw().toBuffer();
 assert.deepEqual(actual,expected);
});
