import test from 'node:test';
import assert from 'node:assert/strict';
import {GenerationService} from '../server/generation-service.mjs';
import {CloudGenerationService} from '../server/cloud/beta.mjs';
import {Membership} from '../server/cloud/membership.mjs';
import {BillingLedger} from '../server/billing.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';
import {DETAIL_PAGE_PLAN_CREDITS,normalizeDetailPageRequest} from '../server/detail-page-planner.mjs';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

// 실패한 제작의 크레딧은 고객이 문의하거나 하루를 기다리지 않아도 한 번만 돌아온다.
const minute=60_000,model='gemini-omni-1.2-flash',api='https://generativelanguage.googleapis.com/v1beta/';
const order=requestId=>({purpose:'feed-motion',requestId,seconds:8,ratio:'9:16',music:false,voice:false,musicStyle:'',voiceStyle:'',narration:'',promptMode:'auto',
 shots:['Move around the cup','Show the surface','Hold on the cup'],references:['data:image/jpeg;base64,/9j/2Q=='],brief:{kind:'product',title:'Cup',description:'A ceramic cup',emphasis:''},expectedCredits:16});
function movie(){
 const box=(type,payload)=>{const header=Buffer.alloc(8);header.writeUInt32BE(8+payload.length);header.write(type,4);return Buffer.concat([header,payload]);};
 const mvhd=Buffer.alloc(20);mvhd.writeUInt32BE(1000,12);mvhd.writeUInt32BE(8000,16);
 return Buffer.concat([box('ftyp',Buffer.from('isom')),box('moov',box('mvhd',mvhd))]);
}
async function fixture(t,engine){
 const names=['GEMINI_API_KEY','AIADCAST_VIDEO_PROVIDER','AIADCAST_VIDEO_PRICES_JSON'],before=names.map(n=>process.env[n]);
 t.after(()=>names.forEach((n,i)=>{if(before[i]===undefined)delete process.env[n];else process.env[n]=before[i];}));
 process.env.GEMINI_API_KEY='mock-only';
 const clock={now:Date.now()},now=()=>clock.now;let pool,db;
 if(engine==='pg'){pool=await pgPool();t.after(()=>pool.end());}
 const open=async()=>{
  let s;
  if(engine==='pg'){db=await new PostgresDatabase(pool,'aiadcast_user_'+'6'.repeat(32)).initialize();s=await new CloudGenerationService().initialize({db,budgetMicros:90_000_000,enabled:true,now});}
  else {s=new GenerationService({...(db?{databasePath:db}:{}),budgetMicros:90_000_000,enabled:true,now});}
  await s.initializeSharedWallet();return s;
 };
 return {clock,open,credits:async s=>{const {available,reserved}=(await s.wallet()).credits;return [available,reserved];}};
}
const engines=['sqlite','pg'];

for(const engine of engines)test('a video that can no longer arrive returns its credits at once, and only once, in '+engine,async t=>{
 const f=await fixture(t,engine),s=await f.open();if(engine==='sqlite')t.after(()=>s.close());
 // The price table decides whether videos are sold; this test is about what happens after the sale.
 s.videoQuote=()=>({credits:16,unit:'credit-v2'});
 await s.recordVerifiedPurchase({purchaseId:'failed-credit-purchase',credits:100,unit:'credit-v2'});
 let submit,poll,submissions=0;
 t.mock.method(globalThis,'fetch',async raw=>{
  const url=String(raw);
  if(url===api+'models/'+model)return Response.json({name:'models/'+model});
  if(url===api+'interactions'){submissions++;return submit();}
  return poll();
 });
 const accepted=()=>Response.json({id:'mock-'+submissions}),running=()=>Response.json({status:'in_progress'}),failed=()=>Response.json({status:'failed'});

 // 1. The answer to the order is lost. The video cannot be fetched without it.
 submit=()=>{throw new TypeError('network');};
 assert.deepEqual(await s.startVideo(order('lost-answer-1')),{id:'lost-answer-1'});
 assert.deepEqual(await f.credits(s),[100,0]);
 for(let i=0;i<3;i++)assert.deepEqual(await s.videoResult('lost-answer-1'),{state:'failed'});
 await s.startVideo(order('lost-answer-1'));assert.equal(submissions,1,'the same order is never sent twice');
 assert.deepEqual(await f.credits(s),[100,0]);
 assert.equal((await s.ledger.budget(s.period())).held_micros>0,true,'our own cost stays held');

 // 2. The server stopped while the order was being sent.
 submit=accepted;poll=running;
 await s.startVideo(order('server-stop-1'));assert.deepEqual(await f.credits(s),[84,16]);
 await s.db.prepare("UPDATE higgsfield_video_jobs SET provider_id=NULL WHERE id='server-stop-1'").run();
 assert.deepEqual(await s.videoResult('server-stop-1'),{state:'running'},'an order on its way is not given up');
 f.clock.now+=minute+1;assert.notEqual((await s.videoResult('server-stop-1')).state,'failed','saving the answer may be slow');
 f.clock.now+=minute;
 assert.deepEqual(await s.videoResult('server-stop-1'),{state:'failed'});assert.deepEqual(await f.credits(s),[100,0]);

 // 3. It stopped before sending anything: nothing was spent either.
 await s.startVideo(order('never-sent-01'));
 await s.db.prepare("UPDATE higgsfield_video_jobs SET provider_id=NULL,submissions=0,lease_until=0 WHERE id='never-sent-01'").run();
 assert.deepEqual(await s.videoResult('never-sent-01'),{state:'uncertain'});
 const held=(await s.ledger.budget(s.period())).held_micros;
 f.clock.now+=2*minute+1;
 assert.deepEqual(await s.videoResult('never-sent-01'),{state:'failed'});assert.deepEqual(await f.credits(s),[100,0]);
 assert.equal((await s.ledger.budget(s.period())).held_micros<held,true);

 // 4. The member closed the app and the video failed. The server's timer settles it.
 const member=Object.assign(Object.create(Membership.prototype),{jobs:new Map([['m',s]]),videoWork:null});
 await s.startVideo(order('closed-app-01'));poll=failed;
 await member.settleVideos();assert.deepEqual(await f.credits(s),[84,16],'a fresh order is left to the member\'s own screen');
 f.clock.now+=3*minute+1;
 await Promise.all([member.settleVideos(),member.settleVideos(),s.videoResult('closed-app-01')]);
 assert.deepEqual(await f.credits(s),[100,0]);assert.equal(s.openVideos.size,0);

 // 5. A provider outage is retried; a success that arrives after the release neither charges nor refunds.
 await s.startVideo(order('late-success1'));poll=()=>{throw new TypeError('offline');};
 f.clock.now+=3*minute+1;await member.settleVideos();assert.equal(s.openVideos.size,1);assert.deepEqual(await f.credits(s),[84,16]);
 f.clock.now+=86400000;await member.settleVideos();assert.deepEqual(await f.credits(s),[100,0]);
 poll=()=>Response.json({status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',data:movie().toString('base64')}]}],usage:{total_input_tokens:1,total_output_tokens:1}});
 await assert.rejects(s.videoResult('late-success1',true),/VIDEO_EXPIRED/);
 await s.ledger.settleAttempt('late-success1',10,'completed');await s.ledger.markReady('late-success1','late');
 assert.deepEqual(await f.credits(s),[100,0]);
 assert.deepEqual((await s.db.prepare("SELECT kind,count(*) n FROM credit_events WHERE kind IN ('release','delivered-capture') GROUP BY kind").all()).map(r=>[r.kind,Number(r.n)]),[['release',5]]);
});

test('a server restart returns the credits of a video whose order number was never saved',async t=>{
 const f=await fixture(t,'pg'),s=await f.open();s.videoQuote=()=>({credits:16,unit:'credit-v2'});
 await s.recordVerifiedPurchase({purchaseId:'restart-video-purchase',credits:40,unit:'credit-v2'});
 let n=0;t.mock.method(globalThis,'fetch',async raw=>Response.json(String(raw).includes('/models/')?{name:'models/'+model}:{id:'mock-'+ ++n}));
 await s.startVideo(order('restart-lost-1'));await s.startVideo(order('restart-kept-1'));assert.deepEqual(await f.credits(s),[8,32]);
 await s.db.prepare("UPDATE higgsfield_video_jobs SET provider_id=NULL WHERE id='restart-lost-1'").run();
 const next=await f.open();
 assert.deepEqual(await f.credits(next),[24,16]);assert.deepEqual([...next.openVideos],['restart-kept-1'],'a video being made goes on');
});

test('a detail page plan cut off by a server restart returns its credits when the member comes back',async t=>{
 const f=await fixture(t,'pg'),s=await f.open();
 await s.recordVerifiedPurchase({purchaseId:'restart-plan-purchase',credits:20,unit:'credit-v2'});
 let release;
 s.detailPagePlanner={credits:DETAIL_PAGE_PLAN_CREDITS,model:'fixture',maxHoldMicros:680_000,configured:true,normalize:normalizeDetailPageRequest,plan:()=>new Promise((_,reject)=>release=reject)};
 const request={requestId:'dp-restart-01',productName:'세라믹 머그컵',category:'living',photos:[{id:'cup',src:'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==',role:'original'}]};
 await s.planDetailPage({request,expectedCredits:5});assert.deepEqual(await f.credits(s),[15,5]);
 const next=await f.open();
 assert.deepEqual(await f.credits(next),[20,0]);
 const after=await next.detailPagePlanStatus('dp-restart-01');assert.equal(after.state,'failed');assert.equal(after.charged,false);
 assert.deepEqual(await f.credits(await f.open()),[20,0],'another restart returns nothing more');
 release(Error('stopped'));await s.waitForIdle();assert.deepEqual(await f.credits(next),[20,0]);
});

test('300 requests with failures, delays and repeated answers never lose or create a credit',t=>{
 let now=1000,seed=20270101;const random=n=>(seed=(seed*1103515245+12345)%2147483648)%n;
 const l=new BillingLedger(':memory:',()=>now);t.after(()=>l.close());
 l.recordVerifiedPurchase({purchaseId:'p',userId:'u',credits:5000,unit:'credit-v2'});
 const attempt=fn=>{try{fn();}catch{/* a refused repeat changes nothing */}},queue=[];
 for(let i=0;i<300;i++){
  const id='job-'+i;
  l.reserve({jobId:id,userId:'u',credits:5,unit:'credit-v2',requestHash:id,modelRevision:'m',expiresAt:5000});
  l.beginAttempt({jobId:id,attemptId:id,period:'2027-01',maximumMicros:10,limitMicros:1e9});
  const ok=()=>{l.settleAttempt(id,1,'completed');l.markReady(id,'a');},bad=()=>{l.settleAttempt(id,0,'failed');l.release(id,'u','system_error');};
  const unknown=()=>{l.markAttemptUncertain(id);l.release(id,'u','system_error');};
  const kind=[[ok],[bad],[unknown],[ok,ok],[bad,bad],[unknown,ok,ok],[ok,bad],[bad,ok],[unknown,bad,ok],[]][random(10)];
  kind.forEach((fn,k)=>queue.push({at:random(400)+k*400,fn}));
 }
 queue.sort((a,b)=>a.at-b.at).forEach(({fn})=>attempt(fn));
 now=6000;l.expire();l.expire();
 const jobs=l.db.prepare('SELECT j.status,p.captured FROM jobs j JOIN job_policies p ON p.job_id=j.id').all(),charged=jobs.filter(j=>j.captured).length;
 assert.equal(jobs.length,300);assert.ok(charged>50&&charged<250);
 assert.ok(jobs.every(j=>['ready','released'].includes(j.status)));
 assert.deepEqual(l.wallet('u','credit-v2'),{available:5000-5*charged,reserved:0});
 const returned=l.db.prepare("SELECT job_id,count(*) n FROM credit_events WHERE kind='release' GROUP BY job_id").all();
 assert.equal(returned.length,300-charged);assert.ok(returned.every(r=>r.n===1));
});
