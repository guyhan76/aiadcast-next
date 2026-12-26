import test from 'node:test';
import assert from 'node:assert/strict';
import {readAdminOverview} from '../server/cloud/admin-overview.mjs';
import {cloudSchema} from '../server/cloud/postgres.mjs';
const id=i=>`${i.toString(16).padStart(8,'0')}-0000-0000-0000-000000000000`;
function fixture(count,{partial=false,failRead=false,missing=false}={}){
 const members=Array.from({length:count},(_,i)=>({id:id(i),label:'member '+i,email:i?'member'+i+'@example.com':'owner@example.com',role:i?'member':'admin',disabled:0,projects:0,credits:3,budget:500000}));
 const statements=[];let connects=0,releases=0;
 const pool={async connect(){connects++;return {release(){releases++;},async query(sql,values){
  statements.push(sql);assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER|REVOKE|GRANT)\b/);
  if(sql.includes('aiadcast_accounts.users'))return {rows:[{members,approval:null,support:null,orders:[],audit:[]}]};
  if(sql.includes('pg_catalog.pg_namespace'))return {rows:missing?[]:members.map(u=>({nspname:cloudSchema(u.id),tables:['wallets','credit_wallets','budgets','generation_records',...(partial?[]:['jobs'])]}))};
  if(sql.includes('row_to_json(w)')){if(failRead)throw Error('simulated database timeout');return {rows:members.filter(u=>values.includes(u.id)).map(u=>({id:u.id,wallet:{available:2,reserved:1},credits:{available:20,reserved:0},budget:{spent_micros:10,held_micros:20},jobs:[{id:'job-'+u.id,created_at:Date.UTC(2026,9,20),error_code:null,status:'ready',reason:null,mode:'creative',format:'9:16',model:'mock',cost:'42'}]}))};}
  return {rows:[]};
 }}}};
 const args={pool,actor:{id:id(0),role:'admin'},admin:{store:{cap:100000000},ownerEmail:'owner@example.com',accounts:{},checkout:{available:()=>false},service(){throw Error('must not initialize members');}},enabled:true,providerConfigured:true,now:()=>Date.UTC(2026,9,20)};
 return {args,statements,counts:()=>({connects,releases})};
}
test('200 members use one connection and two bounded groups of 100; no services or writes',async()=>{
 const f=fixture(200),r=await readAdminOverview(f.args);assert.equal(r.users.length,200);assert.equal(r.jobs.length,60);assert.equal(r.budget.spentMicros,2000);assert.equal(r.users[1].wallet.reserved,1);assert.equal(r.users[1].wallet.credits.available,20);assert.equal(f.statements.length,14);assert.match(f.statements[0],/REPEATABLE READ READ ONLY/);assert.match(f.statements[1],/statement_timeout='2500ms'/);assert.deepEqual(f.counts(),{connects:1,releases:1});
});
test('1000 members are all read in ten groups from one snapshot, letting go of each group before the next',async()=>{
 const f=fixture(1000),r=await readAdminOverview(f.args),reads=f.statements.filter(q=>q.includes('row_to_json(w)'));
 assert.equal(r.users.length,1000);assert.ok(r.users.every(u=>u.ledgerInitialized));assert.equal(r.budget.spentMicros,10000);assert.equal(reads.length,10);
 assert.equal(f.statements.filter(q=>q.startsWith('BEGIN')).length,1);assert.equal(f.statements.filter(q=>q==='ROLLBACK TO SAVEPOINT member_group').length,10);assert.deepEqual(f.counts(),{connects:1,releases:1});
});
test('unauthorized read acquires no connection',async()=>{const f=fixture(2);await assert.rejects(readAdminOverview({...f.args,actor:{role:'member'}}),e=>e.status===403);assert.equal(f.counts().connects,0);});
test('empty members return truthful empty snapshot without generation query',async()=>{const f=fixture(0),r=await readAdminOverview(f.args);assert.deepEqual(r.users,[]);assert.deepEqual(r.jobs,[]);assert.equal(r.budget.spentMicros,0);assert.equal(f.statements.length,8);});
test('partial schema and query failures fail the whole snapshot instead of inventing balances',async()=>{for(const options of [{partial:true},{failRead:true}]){const f=fixture(2,options);await assert.rejects(readAdminOverview(f.args),e=>e.status===503);assert.equal(f.statements.at(-1),'ROLLBACK');assert.equal(f.counts().releases,1);}});
test('uninitialized accounts use recorded initial grants without creating a ledger',async()=>{const f=fixture(2,{missing:true}),r=await readAdminOverview(f.args);assert.equal(r.users[1].wallet.available,3);assert.equal(r.users[1].ledgerInitialized,false);assert.equal(f.statements.length,8);});
test('member cap rejects rather than returning incomplete totals',async()=>{const f=fixture(5001);await assert.rejects(readAdminOverview(f.args),e=>e.status===503&&e.code==='ADMIN_OVERVIEW_MEMBER_LIMIT');assert.equal(f.statements.length,4);});

test('October read-only overview matches owner approval plus unchanged member ten and November reset',async()=>{
 const owner=id(0),member='a3c39e4d-8621-4f0d-9021-2621a8cecdee';let now=Date.UTC(2026,9,31,23,59,59);
 const members=[{id:owner,email:'selluplabs@gmail.com',role:'admin',disabled:0,budget:1000000,credits:0},{id:member,email:'guyhan76@gmail.com',role:'member',disabled:0,budget:0,credits:3}];
 const approval={period:'2026-10',user_id:owner,total_micros:5000000,allocation_micros:5000000,created:Date.UTC(2026,9,18)},support={period:'2026-10',owner_id:owner,user_id:member,micros:1000000,created:Date.UTC(2026,9,18)};
 const pool={async connect(){return {release(){},async query(sql){assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER)\b/);if(sql.includes('aiadcast_accounts.users'))return {rows:[{members,approval:now<Date.UTC(2026,10,1)?approval:null,support:now<Date.UTC(2026,10,1)?support:null,orders:[],audit:[]}]};return {rows:[]};}};}};
 const args={pool,actor:{id:owner,role:'admin'},admin:{store:{cap:1000000},ownerEmail:'selluplabs@gmail.com',accounts:{},checkout:{available:()=>false}},enabled:true,providerConfigured:true,now:()=>now};
 for(const [at,limit] of [[Date.UTC(2026,9,24,16),5000000],[Date.UTC(2026,9,31,23,59,59),100000000]]){now=at;const r=await readAdminOverview(args);assert.equal(r.users[0].budget.limitMicros,limit);assert.equal(r.users[1].budget.limitMicros,10000000);assert.equal(r.budget.limitMicros,limit+10000000);assert.equal(r.budget.allocatedMicros,limit+10000000);}
 now=Date.UTC(2026,10,1);const next=await readAdminOverview(args);assert.equal(next.users[0].budget.limitMicros,1000000);assert.equal(next.users[1].budget.limitMicros,0);assert.equal(next.budget.limitMicros,1000000);
});
test('compact overview excludes generation SQL rather than loading records hidden by the UI',async()=>{
 const f=fixture(2);await readAdminOverview({...f.args,omitJobs:true});assert.ok(f.statements.some(s=>s.includes("'[]'::json jobs")));assert.ok(!f.statements.some(s=>s.includes('FROM "aiadcast_user_')&&s.includes('.generation_records')));
});

test('cumulative member readiness uses all months while global summary remains monthly; invalid owner fails closed',async()=>{
 const f=fixture(2),connect=f.args.pool.connect.bind(f.args.pool);let wrongOwner=false;
 f.args.pool.connect=async()=>{const client=await connect(),query=client.query.bind(client);client.query=async(sql,args)=>{if(sql.includes("to_regclass('aiadcast_accounts.dimension_analysis_calls')"))return {rows:[{present:true}]};const r=await query(sql,args);if(sql.includes('pg_catalog.pg_namespace'))for(const row of r.rows)row.tables.push('supplier_budget_policy');if(sql.includes('row_to_json(w)')){r.rows[0].supplier_policy={id:1,owner_id:wrongOwner?id(1):id(0),limit_micros:300000000,history_mode:'all-history',excluded_spent_micros:0,activated_at:1};r.rows[0].supplier_totals={spent:299500001,held:0};}return r;};return client;};
 const view=await readAdminOverview(f.args);assert.equal(view.users[0].generation.reason,'BUDGET_NOT_AVAILABLE');assert.equal(view.users[0].supplierBudget.availableMicros,499999);assert.equal(view.users[0].budget.spentMicros,10);assert.equal(view.users[1].supplierBudget,undefined);assert.equal(view.budget.spentMicros,20);
 wrongOwner=true;await assert.rejects(readAdminOverview(f.args),e=>e.code==='ADMIN_OVERVIEW_UNAVAILABLE');
});
test('capacity is shown with its limits, and a failed size check hides only the size',async()=>{
 for(const broken of [false,true]){
  const f=fixture(3),connect=f.args.pool.connect.bind(f.args.pool);f.args.admin.store.memberLimit=1000;f.args.admin.store.storage={limitBytes:900_000_000};
  f.args.pool.connect=async()=>{const client=await connect(),query=client.query.bind(client);client.query=async(sql,args)=>{if(!sql.includes('pg_database_size'))return query(sql,args);if(broken)throw Error('no permission');return {rows:[{database_bytes:'310000000',storage_bytes:5}]};};return client;};
  const view=await readAdminOverview(f.args);assert.equal(view.users.length,3);
  assert.deepEqual(view.capacity,{members:3,memberLimit:1000,databaseBytes:broken?null:310000000,databaseLimitBytes:500_000_000,storageBytes:broken?null:5,storageLimitBytes:900_000_000});
 }
});
