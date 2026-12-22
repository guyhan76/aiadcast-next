import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {BillingLedger} from '../server/billing.mjs';
import {BillingLedger as CloudLedger} from '../server/cloud/billing-base.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';

const reserve=(ledger,jobId,expiresAt,kind='image')=>ledger.reserve({jobId,userId:'user',credits:5,unit:'credit-v2',kind,requestHash:'h-'+jobId,modelRevision:'m',expiresAt});
const buy=ledger=>ledger.recordVerifiedPurchase({purchaseId:'p',userId:'user',credits:10000,unit:'credit-v2'});

test('delivered results add no work or lock to later status reads; unfinished ones still return credits',t=>{
 let now=1000;const l=new BillingLedger(':memory:',()=>now);t.after(()=>l.close());
 buy(l);
 for(let i=0;i<30;i++){reserve(l,'done-'+i,2000);l.markReady('done-'+i,'artifact-'+i);}
 reserve(l,'unfinished',5000);
 now=3000;
 let transactions=0;const original=l.transaction.bind(l);l.transaction=fn=>{transactions++;return original(fn);};
 assert.deepEqual(l.expire(),[]);
 assert.equal(transactions,0);
 now=6000;
 assert.deepEqual(l.expire().map(j=>[j.id,j.status,j.reason]),[['unfinished','released','preview_expired']]);
 assert.equal(transactions,1);
 assert.deepEqual(l.wallet('user','credit-v2'),{available:9850,reserved:0});
 assert.equal(l.job('done-0').status,'ready');assert.equal(l.job('done-0').captured,true);
});

const socket=process.env.AIADCAST_LOCAL_PG_SOCKET;
test('real PostgreSQL: status reads do not wait for a lock held by another request',{skip:!socket},async t=>{
 const pool=new pg.Pool({host:socket,user:'postgres',database:'postgres',max:4}),schema='aiadcast_user_'+randomUUID().replaceAll('-','');
 t.after(async()=>{await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await pool.end();});
 let now=1000;const l=await new CloudLedger().initialize(await new PostgresDatabase(pool,schema).initialize(),()=>now);
 await buy(l);
 for(let i=0;i<5;i++){await reserve(l,'done-'+i,2000);await l.markReady('done-'+i,'artifact-'+i);}
 await reserve(l,'unfinished',5000);
 now=3000;
 const holder=await pool.connect();
 try{
  await holder.query('BEGIN');await holder.query("SELECT pg_advisory_xact_lock(hashtext('aiadcast-next-budget-transactions-v1'))");
  const result=await Promise.race([l.expire(),new Promise(ok=>setTimeout(()=>ok('waited'),1500))]);
  assert.deepEqual(result,[]);
 }finally{await holder.query('ROLLBACK');holder.release();}
 now=6000;
 // Two simultaneous readers release the same unfinished job exactly once.
 await Promise.all([l.expire(),l.expire()]);
 assert.equal((await l.job('unfinished')).status,'released');
 assert.deepEqual(await l.wallet('user','credit-v2'),{available:9975,reserved:0});
});
