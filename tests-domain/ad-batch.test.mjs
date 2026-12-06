import {test} from 'node:test';
import {validAdBatchReceipt,recoverAdBatchReceipt} from '../src/ad-batch-receipt.ts';
import assert from 'node:assert/strict';
import {GenerationService} from '../server/generation-service.mjs';
import {ProviderFailure,hashBytes} from '../server/openai-image-adapter.mjs';
import {promptFor} from '../server/openai-image-adapter.mjs';
import {generationMatchKey} from '../src/generation-match.ts';
import {batchPrice,batchCounts,validBatch} from '../src/batch-price.ts';
const batchId='ads-'+'b'.repeat(64);
const bytes=Buffer.from('fake image for transport-only adapter');
const request={version:1,mode:'creative',operation:'image-ad-creative',subjectType:'service',productName:'Studio',productProfile:{category:'services'},brief:'Studio',source:null,copy:{title:'Studio'},creativeDirection:{visual:{id:'auto'}},specifications:[],output:{format:'1:1',locale:'ko',showDimensions:false,compositionKey:'customer snapshot'}};
function fixture(t,{tickets=0,credits=100,failAt=-1}={}){
 const sent=[];let calls=0,release;const gate=new Promise(resolve=>{release=resolve;});
 const s=new GenerationService({enabled:true,providerConfigured:true,testCredits:tickets,budgetMicros:8000000,adapter:{async generate({request}){
  sent.push(request);calls++;await gate;if(calls===failAt)throw new ProviderFailure('TEST_FAILURE',{uncertain:false});
  return {bytes,mime:'image/png',sha256:hashBytes(bytes),width:8,height:8,role:'creative',composition:'complete-ad',cost:{microUsd:100},model:'fixture',usage:{}};
 }}});
 if(credits)s.recordTestPurchase({purchaseId:'batch-test-purchase',credits,unit:'credit-v2'});
 t.after(async()=>{release();await s.close();});
 const body=count=>({requestId:batchId,projectId:batchId,request,batch:{id:batchId,count,quote:batchPrice(s.wallet(),count)}});
 return {s,body,release,sent,calls:()=>calls};
}
test('all integer batch prices, mixed tickets and server-side exemption',()=>{
 for(const n of batchCounts)assert.equal(batchPrice({available:0,credits:{available:100}},n).creditsUsed,5*n);
 for(const count of [0,11,-1,2.5,NaN,Infinity,'3',null]){
  assert.throws(()=>batchPrice({available:0,credits:{available:100}},count),/INVALID_IMAGE_COUNT/);
  assert.equal(validBatch({id:batchId,count}),false);
 }
 assert.equal(batchPrice({available:2,credits:{available:30}},4).creditsUsed,10);
 assert.equal(batchPrice({available:0,credits:{available:0},unlimited:true},10).creditsUsed,0);
});
test('ten jobs admitted atomically, crash-safe retry key and one charge per delivered image',async t=>{
 const {s,body,release,calls,sent}=fixture(t,{failAt:4});const b=body(10);
 b.request={...b.request,batchDirection:{position:123,direction:'untrusted override'}};
 const result=await s.create(b);assert.equal(result.jobs.length,10);assert.deepEqual(result.wallet.credits,{available:50,reserved:50});
 assert.deepEqual((await s.create(b)).jobs.map(j=>j.id),result.jobs.map(j=>j.id));
 release();await s.waitForIdle();const end=s.batchSummary(batchId);assert.equal(calls(),10);assert.equal(end.jobs.filter(j=>j.state==='ready').length,9);
 assert.deepEqual(sent.map(r=>r.batchDirection.position),Array.from({length:10},(_,i)=>i+1));
 assert.equal(new Set(sent.map(r=>r.batchDirection.role)).size,10);
 for(const [i,r] of sent.entries()){
  const saved=JSON.parse(s.db.prepare('SELECT request_json FROM generation_records WHERE id=?').get(result.jobs[i].id).request_json);
  assert.deepEqual(saved.batchDirection,r.batchDirection);
  assert.equal(generationMatchKey(r),generationMatchKey(sent[0]));
  assert.ok(promptFor(r).includes('Render only image '+(i+1)+' of 10.'));
  assert.ok(!promptFor(r).includes('untrusted override'));
 }
 assert.deepEqual(end.wallet.credits,{available:55,reserved:0});assert.equal((await s.create(b)).jobs.length,10);assert.equal(calls(),10);
});
test('insufficient funds and outdated totals reserve nothing',async t=>{
 const {s,body,calls}=fixture(t,{tickets:1,credits:10});await assert.rejects(s.create(body(4)),/NO_TEST_CREDITS/);
 const b=body(2);b.batch.quote.creditsUsed=0;await assert.rejects(s.create(b),/CREDIT_QUOTE_CHANGED/);assert.equal(calls(),0);assert.equal(s.wallet().reserved,0);
});
test('legacy first and unlimited administrator reserve the agreed units',async t=>{
 const {s,body,release}=fixture(t,{tickets:1,credits:10});const r=await s.create(body(2));assert.equal(r.wallet.reserved,1);assert.equal(r.wallet.credits.reserved,5);
 release();await s.waitForIdle();const other=fixture(t,{credits:0});other.s.adminTestUnlimited=true;const admin=await other.s.create(other.body(10));assert.ok(admin.jobs.every(j=>j.creditCost===0));assert.equal(admin.wallet.reserved,0);other.release();await other.s.waitForIdle();
});

function carouselBody(body,count,version=1){
 const b=body(count);b.request={...b.request,output:{...b.request.output,format:'4:5'}};
 b.batch.storyPlan={continuity:'Same cafe and white plate.',cards:Array.from({length:count},(_,i)=>({caption:'Approved caption '+(i+1),scene:'Moment '+(i+1)}))};
 if(version===2)b.batch.storyPlan={...b.batch.storyPlan,version:2,style:'story',cards:b.batch.storyPlan.cards.map((card,i)=>({...card,
  body:'Approved supporting copy '+(i+1),purpose:i===0?'hook':i===count-1?'cta':'explain',layout:'immersive',motion:''}))};
 return b;
}

for(const count of [3,4,5,6,7,9,10])for(const version of count%2?[1,2]:[1])test(`a retried v${version} ${count}-card carousel keeps ordered approved jobs and charges only once`,async t=>{
 const {s,body,release,sent,calls}=fixture(t),b=carouselBody(body,count,version);
 const accepted=await s.create(b),ids=accepted.jobs.map(j=>j.id);
 assert.equal(accepted.jobs.length,count);
 assert.deepEqual(accepted.wallet.credits,{available:100-count*5,reserved:count*5});
 const retry=await s.create(b);
 assert.equal(retry.reused,true);assert.deepEqual(retry.jobs.map(j=>j.id),ids);assert.deepEqual(retry.wallet,accepted.wallet);
 const changed=structuredClone(b);changed.batch.storyPlan.cards[0].caption='Another headline';
 await assert.rejects(s.create(changed),/IDEMPOTENCY_CONFLICT/);
 const changedCount=carouselBody(body,count===10?9:count+1,version);
 await assert.rejects(s.create(changedCount),/IDEMPOTENCY_CONFLICT/);
 release();await s.waitForIdle();
 assert.equal(calls(),count);
 assert.deepEqual(sent.map(r=>r.batchDirection.caption),b.batch.storyPlan.cards.map(c=>c.caption));
 assert.deepEqual(sent.map(r=>r.batchDirection.position),Array.from({length:count},(_,i)=>i+1));
 for(const [i,r] of sent.entries()){
   assert.equal(r.output.format,'4:5');assert.equal(r.batchDirection.count,count);
   assert.equal(r.batchDirection.role,'story');assert.equal(r.batchDirection.locked,true);
   if(version===2){
    assert.equal(r.batchDirection.body,b.batch.storyPlan.cards[i].body);
    assert.equal(r.batchDirection.purpose,i===0?'hook':i===count-1?'cta':'explain');
   }
   const saved=JSON.parse(s.db.prepare('SELECT request_json FROM generation_records WHERE id=?').get(ids[i]).request_json);
   assert.deepEqual(saved.batchDirection,r.batchDirection);
 }
 const finished=s.batchSummary(batchId);
 for(const [i,j] of finished.jobs.entries()){
   assert.equal(j.projectId,batchId+'-'+(i+1));assert.equal(j.state,'ready');
   assert.equal(j.requestFingerprint,hashBytes(Buffer.from(generationMatchKey(sent[0]))));
   assert.equal(j.creditCost,5);assert.equal(j.creditCaptured,true);
 }
 assert.deepEqual(finished.wallet.credits,{available:100-count*5,reserved:0});
 for(const job of finished.jobs){s.accept(job.id,job.artifactId);s.accept(job.id,job.artifactId);}
 assert.deepEqual(s.wallet(),finished.wallet);
 const completeRetry=await s.create(b);
 assert.equal(completeRetry.reused,true);assert.deepEqual(completeRetry.jobs.map(j=>j.id),ids);
 assert.deepEqual(completeRetry.wallet,finished.wallet);assert.equal(calls(),count);
});

for(const ending of ['cta','closing'])test(`v2 ${ending} survives admission, persistence and dispatch with approved body and layout`,async t=>{
 const {s,body,release,sent,calls}=fixture(t),b=carouselBody(body,4);
 b.request={...b.request,creativeDirection:{...b.request.creativeDirection,additionalInstructions:ending==='closing'?'사람과 행동 유도 문구 없이 소개.':'마지막에 서비스 문의 안내.'},
   batchDirection:{body:'Untrusted body',layout:'bad',purpose:'cta'}};
 b.batch.storyPlan={version:2,style:'editorial',continuity:'같은 서비스 주제, 보라색 계열과 큰 글씨. 실제 제공 자료만 사용.',cards:[
   {scene:'서비스를 나타내는 단순한 개념 이미지.',caption:'어떤 서비스일까요?',body:'제공된 서비스 소개.',purpose:'hook',layout:'immersive',motion:''},
   {scene:'서비스 단계 한 가지를 개념 이미지로 설명.',caption:'이용 과정은 어떻게 될까요?',body:'고객이 제공한 과정 설명.',purpose:'explain',layout:'editorial',motion:''},
   {scene:'제공 자료에서 확인되는 특징 하나를 보여줌.',caption:'알려드린 특징',body:'자료에 있는 특징만 표시.',purpose:'benefit',layout:'editorial',motion:''},
   {scene:'서비스를 대표하는 마지막 이미지와 짧은 마무리.',caption:ending==='cta'?'서비스를 문의하세요.':'서비스의 특징을 한눈에.',body:'고객이 확인한 정보.',purpose:ending,layout:'immersive',motion:''}
 ]};
 const accepted=await s.create(b);
 assert.equal(accepted.jobs.length,4);
 const changed=structuredClone(b);changed.batch.storyPlan.cards[1].body='바뀐 설명.';
 await assert.rejects(s.create(changed),/IDEMPOTENCY_CONFLICT/);
 release();await s.waitForIdle();
 assert.equal(calls(),4);assert.ok(s.batchSummary(batchId).jobs.every(job=>job.state==='ready'));
 for(const [i,r] of sent.entries()){
   const card=b.batch.storyPlan.cards[i],saved=JSON.parse(s.db.prepare('SELECT request_json FROM generation_records WHERE id=?').get(accepted.jobs[i].id).request_json);
   assert.equal(r.batchDirection.storyVersion,2);assert.equal(r.batchDirection.body,card.body);
   assert.equal(r.batchDirection.layout,card.layout);assert.equal(r.batchDirection.purpose,card.purpose);
   assert.deepEqual(saved.batchDirection,r.batchDirection);
   const prompt=promptFor(r);
   assert.ok(prompt.includes(JSON.stringify(card.caption)));assert.ok(prompt.includes(JSON.stringify(card.body)));
   assert.ok(!prompt.includes('Untrusted body'));
   if(card.layout==='editorial')assert.ok(prompt.includes('a spacious text column beside one large visual region'));
   if(i===3)assert.equal(prompt.includes('Use only the explicitly requested CTA provided in creativeDirection.direction.callToAction.'),ending==='cta');
 }
 assert.deepEqual(s.wallet().credits,{available:80,reserved:0});
 assert.equal((await s.create(b)).reused,true);assert.equal(calls(),4);
});

test('carousel length mismatches, unsupported counts and wrong ratios reserve nothing',async t=>{
 const {s,body,calls}=fixture(t),before=s.wallet();
 const wrongCount=[0,1,11,12,2.5,NaN,Infinity,'6',null].map(count=>{
   const b=carouselBody(body,4);b.batch.count=count;return b;
 });
 const six=carouselBody(body,6);six.batch.storyPlan=carouselBody(body,4).batch.storyPlan;
 const ten=carouselBody(body,10);ten.batch.storyPlan=carouselBody(body,6).batch.storyPlan;
 const storyRatio=carouselBody(body,6);storyRatio.request.output.format='9:16';
 for(const b of [...wrongCount,six,ten,storyRatio]){
   await assert.rejects(s.create(b),/INVALID_BATCH/);
   assert.deepEqual(s.wallet(),before);
 }
 assert.equal(calls(),0);assert.equal(s.db.prepare('SELECT count(*) n FROM ad_batches').get().n,0);
});

test('every odd carousel rejects a mismatched quote before reserving or dispatching',async t=>{
 const {s,body,calls}=fixture(t),before=s.wallet();
 for(const count of [3,5,7,9]){
  const wrongCount=carouselBody(body,count,2);wrongCount.batch.quote.count=count+1;
  const wrongCharge=carouselBody(body,count,2);wrongCharge.batch.quote.creditsUsed=count*5-5;
  const stalePlan=carouselBody(body,count,2);stalePlan.batch.storyPlan=carouselBody(body,count+1,2).batch.storyPlan;
  await assert.rejects(s.create(wrongCount),/CREDIT_QUOTE_CHANGED/);
  await assert.rejects(s.create(wrongCharge),/CREDIT_QUOTE_CHANGED/);
  await assert.rejects(s.create(stalePlan),/INVALID_BATCH/);
  assert.deepEqual(s.wallet(),before);
 }
 assert.equal(calls(),0);assert.equal(s.db.prepare('SELECT count(*) n FROM ad_batches').get().n,0);
});

for(const count of [3,5,6,7,9])test(`a failed card restores its five credits without replaying the ${count}-card batch`,async t=>{
 const {s,body,release,calls}=fixture(t,{failAt:3}),b=carouselBody(body,count,2);
 const admitted=await s.create(b);assert.deepEqual(admitted.wallet.credits,{available:100-count*5,reserved:count*5});
 release();await s.waitForIdle();
 const finished=s.batchSummary(batchId);
 assert.deepEqual(finished.jobs.map(j=>j.state),Array.from({length:count},(_,i)=>i===2?'failed':'ready'));
 assert.equal(finished.jobs[2].creditCaptured,false);
 assert.deepEqual(finished.wallet.credits,{available:100-(count-1)*5,reserved:0});
 const retry=await s.create(b);
 assert.equal(retry.reused,true);assert.deepEqual(retry.wallet,finished.wallet);
 assert.deepEqual(retry.jobs.map(j=>j.id),admitted.jobs.map(j=>j.id));assert.equal(calls(),count);
});

test('six-card carousel settles legacy tickets and credits separately and restores a failed ticket',async t=>{
 const {s,body,release}=fixture(t,{tickets:2,credits:100,failAt:1}),b=carouselBody(body,6);
 const admitted=await s.create(b);
 assert.equal(admitted.wallet.available,0);assert.equal(admitted.wallet.reserved,2);
 assert.deepEqual(admitted.wallet.credits,{available:80,reserved:20});
 release();await s.waitForIdle();
 const finished=s.batchSummary(batchId);
 assert.equal(finished.jobs[0].state,'failed');
 assert.deepEqual(finished.jobs.map(j=>j.creditUnit),['legacy-ticket','legacy-ticket','credit-v2','credit-v2','credit-v2','credit-v2']);
 assert.equal(finished.wallet.available,1);assert.equal(finished.wallet.reserved,1);
 assert.deepEqual(finished.wallet.credits,{available:80,reserved:0});
 const legacy=finished.jobs[1];s.accept(legacy.id,legacy.artifactId);s.accept(legacy.id,legacy.artifactId);
 assert.equal(s.wallet().available,1);assert.equal(s.wallet().reserved,0);
 assert.deepEqual(s.wallet().credits,{available:80,reserved:0});
});

test('server-authorized administrator carousel remains exempt through failure and later role change',async t=>{
 const {s,body,release,calls}=fixture(t,{credits:0,failAt:5});s.adminTestUnlimited=true;
 const b=carouselBody(body,10),admitted=await s.create(b);
 assert.ok(admitted.jobs.every(j=>j.creditCost===0&&j.creditPolicy==='admin-unlimited'));
 assert.equal(admitted.wallet.reserved,0);assert.deepEqual(admitted.wallet.credits,{available:0,reserved:0});
 s.adminTestUnlimited=false;release();await s.waitForIdle();
 const finished=s.batchSummary(batchId);
 assert.equal(finished.jobs.filter(j=>j.state==='ready').length,9);
 assert.equal(finished.jobs[4].state,'failed');assert.ok(finished.jobs.every(j=>j.creditCost===0));
 for(const job of finished.jobs.filter(j=>j.state==='ready'))s.accept(job.id,job.artifactId);
 assert.equal(s.wallet().available,0);assert.equal(s.wallet().reserved,0);
 assert.deepEqual(s.wallet().credits,{available:0,reserved:0});
 assert.equal((await s.create(b)).reused,true);assert.equal(calls(),10);
});

const recoveryId='ads-'+'a'.repeat(64);
const receipt=(count=2,id=recoveryId)=>({id,jobs:Array.from({length:count},(_,i)=>({id:'mock-job-'+i,projectId:id+'-'+(i+1),state:'running'}))});
test('only an exact, complete, single-tenant image-batch receipt confirms admission',()=>{
 assert.equal(validAdBatchReceipt(receipt(),recoveryId,2),true);
 assert.equal(validAdBatchReceipt({...receipt(),id:'ads-'+'b'.repeat(64)},recoveryId,2),false);
 assert.equal(validAdBatchReceipt({...receipt(),jobs:[]},recoveryId,2),false);
 assert.equal(validAdBatchReceipt({...receipt(),jobs:[receipt().jobs[0],receipt().jobs[0]]},recoveryId,2),false);
 assert.equal(validAdBatchReceipt({...receipt(),jobs:[receipt().jobs[0],{id:'new',projectId:'other-owner'}]},recoveryId,2),false);
 assert.equal(validAdBatchReceipt({id:recoveryId},recoveryId,2),false);
 assert.equal(validAdBatchReceipt(receipt(),recoveryId,0),false);
 assert.equal(validAdBatchReceipt(receipt(),recoveryId,11),false);
});
test('lost submission response is recovered by GET after not-recorded reads; never reissues a POST',async()=>{
 let reads=0;const waits=[];
 const ok=await recoverAdBatchReceipt(recoveryId,2,
   async()=>{reads++;if(reads<3)throw Error('BATCH_NOT_FOUND');return receipt();},
   e=>e instanceof Error&&e.message==='BATCH_NOT_FOUND',
   {delays:[0,2,3,4],pause:async ms=>{waits.push(ms);}});
 assert.equal(ok,true);assert.equal(reads,3);assert.deepEqual(waits,[2,3]);
});
test('receipt recovery rejects mismatched responses immediately and cannot cross session boundaries',async()=>{
 let reads=0;
 await assert.rejects(recoverAdBatchReceipt(recoveryId,2,
   async()=>{reads++;return receipt(2,'ads-'+'b'.repeat(64));},()=>true,
   {delays:[0,0],pause:async()=>{}}),/INVALID_BATCH_RECEIPT/);
 assert.equal(reads,1);
 let scope='first',checks=0;
 await assert.rejects(recoverAdBatchReceipt(recoveryId,2,
   async()=>{scope='second';return receipt();},()=>true,
   {delays:[0,0],pause:async()=>{},assertCurrent:()=>{checks++;if(scope!=='first')throw Error('SESSION_CHANGED');}}),/SESSION_CHANGED/);
 assert.equal(checks>=2,true);
});
test('unrecorded response remains uncertain after bounded GET-only recovery; fatal errors stop immediately',async()=>{
 let reads=0;
 const uncertain=await recoverAdBatchReceipt(recoveryId,1,async()=>{reads++;throw Error('BATCH_NOT_FOUND');},
   e=>e instanceof Error&&e.message==='BATCH_NOT_FOUND',
   {delays:[0,0,0],pause:async()=>{}});
 assert.equal(uncertain,false);assert.equal(reads,3);
 reads=0;
 await assert.rejects(recoverAdBatchReceipt(recoveryId,1,async()=>{reads++;throw Error('AUTH_REQUIRED');},
   e=>e instanceof Error&&e.message==='BATCH_NOT_FOUND',
   {delays:[0,0,0],pause:async()=>{}}),/AUTH_REQUIRED/);
 assert.equal(reads,1);
});
