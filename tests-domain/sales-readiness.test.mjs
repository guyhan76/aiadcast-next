import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {databaseLimitFromEnv,memberLimitFromEnv} from '../server/member-limit.mjs';
import {storageLimitFromEnv} from '../server/cloud/storage.mjs';
import {keptLimits} from '../server/cloud/kept-results.mjs';
import {accountConfiguration} from '../server/account-providers.mjs';
import {BetaStore} from '../server/beta-store.mjs';
import {PasswordAuth} from '../server/password-auth.mjs';
import {CommerceRecords} from '../server/cloud/commerce-records.mjs';
import {initializeCustomerAccounting,customerAccountSql,backfillCustomerSales} from '../server/cloud/customer-image-costs.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('member limit stays at 20 until configured and never exceeds the administrator overview',()=>{
 assert.equal(memberLimitFromEnv({}),20);for(const n of [200,1000,5000])assert.equal(memberLimitFromEnv({AIADCAST_MEMBER_LIMIT:String(n)}),n);
 for(const value of ['19','5001','0','-1','abc','1e2',' 50'])assert.throws(()=>memberLimitFromEnv({AIADCAST_MEMBER_LIMIT:value}),/INVALID_BETA_CONFIG/);
});

test('database size is judged against the free plan until configured',()=>{
 assert.equal(databaseLimitFromEnv({}),500_000_000);assert.equal(databaseLimitFromEnv({AIADCAST_DATABASE_LIMIT_MB:'8000'}),8_000_000_000);
 for(const value of ['499','0','-1','abc','8e3'])assert.throws(()=>databaseLimitFromEnv({AIADCAST_DATABASE_LIMIT_MB:value}),/INVALID_BETA_CONFIG/);
});
test('storage stays at 900 MB until configured and kept results always leave room for new ads',()=>{
 assert.equal(storageLimitFromEnv({}),900_000_000);assert.equal(storageLimitFromEnv({AIADCAST_STORAGE_LIMIT_MB:'50000'}),50_000_000_000);
 for(const value of ['899','100001','-1','abc','1e4',' 2000'])assert.throws(()=>storageLimitFromEnv({AIADCAST_STORAGE_LIMIT_MB:value}),/INVALID_BETA_CONFIG/);
 assert.equal(keptLimits.total(900_000_000),500_000_000);assert.equal(keptLimits.bucket(900_000_000),700_000_000);
 assert.equal(keptLimits.bucket(50_000_000_000),49_800_000_000);
});

function passwordFixture(t,options){
 const dir=mkdtempSync(join(tmpdir(),'sales-ready-')),store=new BetaStore(dir,{monthlyBudgetMicros:0});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 return {store,auth:new PasswordAuth(store,{enabled:true,adminEmail:'owner@example.com',...options})};
}
test('raising the member limit admits the 21st member',t=>{
 const {store,auth}=passwordFixture(t),join=n=>auth.signup({email:`m${n}@example.com`,password:'Fixture-1234'});
 const add=store.db.prepare("INSERT INTO users(id,label,budget,credits,role) VALUES(?,?,0,0,'member')");
 for(let i=0;i<20;i++)add.run('fixture-'+i,'member');
 assert.throws(()=>join(21),/BETA_ALLOCATION_EXCEEDED/);
 store.memberLimit=21;assert.ok(join(21).token);
 assert.throws(()=>join(22),/BETA_ALLOCATION_EXCEEDED/);
});
test('closing password signup keeps existing password sign-in for the store reviewer',t=>{
 const {store,auth}=passwordFixture(t),reviewer={email:'reviewer@example.com',password:'Fixture-review-1'};
 auth.signup(reviewer);
 const closed=new PasswordAuth(store,{...accountConfiguration({AIADCAST_TEST_AUTH_ENABLED:'true',AIADCAST_TEST_SIGNUP_ENABLED:'false'}).password,adminEmail:'owner@example.com'});
 assert.throws(()=>closed.signup({email:'new@example.com',password:'Fixture-1234'}),/PASSWORD_SIGNUP_CLOSED/);
 assert.ok(closed.signIn(reviewer).token);
 assert.equal(accountConfiguration({AIADCAST_TEST_AUTH_ENABLED:'true'}).password.signupEnabled,true);
});

const nanos=krw=>String(BigInt(krw)*1000000000n);
async function commerce(t){
 const engine=new PGlite();await engine.waitReady;t.after(()=>engine.close());
 await engine.exec(`CREATE SCHEMA aiadcast_accounts;SET search_path=aiadcast_accounts;
  CREATE TABLE users(id text PRIMARY KEY);CREATE TABLE email_identities(user_id text);CREATE TABLE google_identities(user_id text);
  CREATE TABLE kakao_identities(user_id text);CREATE TABLE test_passwords(user_id text);
  CREATE TABLE commerce_orders(order_no text PRIMARY KEY,product text,ads int,purchased_at timestamptz,erase_at timestamptz,restored boolean,refund_policy text,
   currency text,paid_nanos bigint,refunds jsonb,checked_at timestamptz,provider_event_at timestamptz,next_check_at timestamptz);
  CREATE TABLE commerce_order_links(order_no text,purchase_key text PRIMARY KEY,account_id text);
  CREATE TABLE commerce_deliveries(job_key text PRIMARY KEY,source_job text,order_no text,credits int,credit_returned_at timestamptz);
  CREATE TABLE commerce_withdrawals(case_id text,order_no text,refund_method text,amount_krw bigint);
  CREATE TABLE protected_complaints(case_id text PRIMARY KEY,category text,resolution text);`);
 const numbered=sql=>{let n=0;return sql.replace(/\?/g,()=>'$'+(++n));};
 const db={exec:sql=>engine.exec(sql),transaction:fn=>fn(),prepare:sql=>({
  all:async(...a)=>(await engine.query(numbered(sql),a)).rows,get:async(...a)=>(await engine.query(numbered(sql),a)).rows[0],
  run:async(...a)=>({changes:(await engine.query(numbered(sql),a)).affectedRows})})};
 await initializeCustomerAccounting(db);
 const records=new CommerceRecords(db),at='2026-12-20T00:00:00.000Z';let second=0;
 const evidence=(paid,refunds=[])=>({currency:'KRW',paid:nanos(paid),refunds:refunds.map(krw=>({at,nanos:nanos(krw)})),purchasedAt:at,
  lastEvent:new Date(Date.parse(at)+1000*second++).toISOString(),fullyRefunded:refunds.reduce((a,b)=>a+b,0)===paid});
 const buy=async(id,credits,paid,account='buyer')=>{
  await db.prepare('INSERT INTO customer_image_sales(purchase_id,account_id,restored,credits) VALUES(?,?,false,?) ON CONFLICT DO NOTHING').run(id,account,credits);
  await records.recordSale({orderNo:id,purchaseId:id,product:'topup_50',credits,evidence:evidence(paid)},account,false);
 };
 const use=(job,order,credits)=>db.prepare('INSERT INTO commerce_deliveries(job_key,source_job,order_no,credits) VALUES(?,?,?,?)').run(job,job,order,credits);
 const revoked=async id=>Number((await db.prepare('SELECT revoked_credits r FROM customer_image_sales WHERE purchase_id=?').get(id)).r);
 return {db,records,evidence,buy,use,revoked};
}
test('refunding the unused balance takes back every unused credit for each current pack',async t=>{
 const c=await commerce(t);
 for(const [credits,paid] of [[50,18000],[100,33900],[250,79900],[500,149900]])for(const used of [5,35]){
  const id=`o${credits}-${used}`;await c.buy(id,credits,paid);await c.use('j'+id,id,used);
  // The quote rounds down to whole won.
  await c.records.saveEvidence(id,c.evidence(paid,[Math.floor(paid*(credits-used)/credits)]));
  assert.equal(await c.revoked(id),credits-used,id);
 }
});
test('partial, repeated, full and bank refunds are cumulative and never exceed unused credits',async t=>{
 const c=await commerce(t);await c.buy('a',50,18000);await c.use('job','a',10);
 await c.records.saveEvidence('a',c.evidence(18000));assert.equal(await c.revoked('a'),0);
 for(let i=0;i<2;i++){await c.records.saveEvidence('a',c.evidence(18000,[3600]));assert.equal(await c.revoked('a'),10);}
 const pay=(method,krw)=>c.db.prepare("INSERT INTO commerce_withdrawals VALUES('case','a',?,?)").run(method,krw);
 // The operator notes the same 3,600 won the provider already reported.
 await pay('original',3600);await c.records.revokeRefunded('a');assert.equal(await c.revoked('a'),10);
 await pay('transfer',3600);await c.records.revokeRefunded('a');assert.equal(await c.revoked('a'),20);
 await c.records.saveEvidence('a',c.evidence(18000,[3600,14400]));assert.equal(await c.revoked('a'),40);
 // A credit returned for a defect after a full refund must not become spendable.
 await c.records.restore('job','buyer');assert.equal(await c.revoked('a'),50);
});
test('a credit returned after a partial refund stays with the customer',async t=>{
 const c=await commerce(t);await c.buy('a',50,18000);await c.use('job','a',10);
 await c.records.saveEvidence('a',c.evidence(18000,[3600]));await c.records.restore('job','buyer');
 assert.equal(await c.revoked('a'),10);
});
test('Kakao members are customers; password and invited accounts are not',async t=>{
 const c=await commerce(t),{db}=c;
 for(const id of ['kakao','google','email','password','invited','kakao-password'])await db.prepare('INSERT INTO users VALUES(?)').run(id);
 for(const [table,id] of [['kakao_identities','kakao'],['google_identities','google'],['email_identities','email'],['email_identities','password'],['test_passwords','password'],['kakao_identities','kakao-password'],['test_passwords','kakao-password']])
  await db.prepare(`INSERT INTO ${table} VALUES(?)`).run(id);
 const ids=(await db.prepare(`SELECT u.id FROM users u WHERE ${customerAccountSql('u.id')} ORDER BY u.id`).all()).map(r=>r.id);
 assert.deepEqual(ids,['email','google','kakao']);
 // Orders recorded before Kakao members counted as customers have no sale row yet.
 for(const id of ['kakao','password'])await c.records.recordSale({orderNo:'old-'+id,purchaseId:'p-'+id,product:'credits_100',credits:100,evidence:c.evidence(33900,[3390])},id,true);
 for(let i=0;i<2;i++)await backfillCustomerSales(db,c.records);
 const sales=await db.prepare('SELECT purchase_id,account_id,restored,credits,revoked_credits FROM customer_image_sales').all();
 assert.deepEqual(sales.map(s=>({...s,credits:Number(s.credits),revoked_credits:Number(s.revoked_credits)})),[{purchase_id:'p-kakao',account_id:'kakao',restored:true,credits:100,revoked_credits:10}]);
});
