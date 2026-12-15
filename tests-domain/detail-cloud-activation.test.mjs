import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {CloudGenerationService} from '../server/cloud/beta.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';
import {CustomerImageCosts} from '../server/cloud/customer-image-costs.mjs';
import {IMAGE_REVISION} from '../server/openai-image-adapter.mjs';
import {DetailCampaignAdapter,advertiseDetailCampaign} from '../server/detail-campaign-adapter.mjs';
import {campaignPrefix} from '../src/detail-page/campaign.ts';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

test('the detail adapter advertises the cloud feature without changing version fields',async t=>{
 const server=createServer((req,res)=>{res.writeHead(200,{'Cache-Control':'no-store'});res.end('{}');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port;
 const flag='X-Aiadcast-Detail-Campaign';
 advertiseDetailCampaign(server,{});
 assert.equal((await fetch(url+'/api/version')).headers.get(flag),null);
 advertiseDetailCampaign(server,new DetailCampaignAdapter());
 const response=await fetch(url+'/api/version?cache=no');
 assert.equal(response.headers.get(flag),'3');
 assert.equal(response.headers.get('Access-Control-Expose-Headers'),flag);
 assert.deepEqual(await response.json(),{});
 assert.equal((await fetch(url+'/api/health')).headers.get(flag),null);
});

test('cloud reserves for a detail redraw once and leaves normal image and dimension costs alone',async t=>{
 const pool=await pgPool();t.after(()=>pool.end());
 const db=await new PostgresDatabase(pool,'aiadcast_user_'+'7'.repeat(32)).initialize();
 const s=new CloudGenerationService();
 s.customerCosts=new CustomerImageCosts(db,'fixture-user');
 await s.initialize({db,budgetMicros:5000000});
 const ledger=s.ledger;
 const base={mode:'creative',subjectType:'physical-product',source:{sha256:'fixture'},output:{format:'1:1'},brief:campaignPrefix+'장면'};
 const period=new Date().toISOString().slice(0,7);
 for(const [jobId,request,hold] of [['detail',base,1160000],['normal',{...base,brief:'신발'},500000],['dimension',{...base,dimensionDisplay:{method:'ai'}},500000]]){
   await ledger.reserve({jobId,userId:'test-admin',kind:'image',credits:1,creditExempt:true,requestHash:'req-'+jobId,modelRevision:IMAGE_REVISION,expiresAt:Date.now()+50000});
   await db.prepare('INSERT INTO generation_records(id,project_id,fingerprint,request_json,created_at) VALUES (?,?,?,?,?)').run(jobId,'project','hash-'+jobId,JSON.stringify(request),Date.now());
   const opts={jobId,attemptId:'draw-'+jobId,period,maximumMicros:500000,limitMicros:5000000};
   const first=await ledger.beginAttempt(opts);
   assert.equal(first.maximum_micros,hold);
   assert.equal((await ledger.beginAttempt(opts)).shouldDispatch,false);
   assert.equal((await ledger.job(jobId)).credits,1);
   await ledger.settleAttempt(opts.attemptId,2320,'completed');
   assert.equal((await ledger.budget(period)).held_micros,0);
 }
 assert.equal((await ledger.budget(period)).spent_micros,3*2320);
});
