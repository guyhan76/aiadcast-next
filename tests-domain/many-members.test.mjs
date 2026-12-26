import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';
import {PostgresDatabase,cloudSchema} from '../server/cloud/postgres.mjs';
import {SharedGenerationBudget} from '../server/cloud/shared-generation-budget.mjs';
import {Membership} from '../server/cloud/membership.mjs';

// Every member has their own tables. Work that visits all of them must let go of each
// member's locks as it goes, or the database runs out of lock space as members grow.
const id=i=>i.toString(16).padStart(8,'0')+'-1111-4111-8111-111111111111',count=40;
async function setup(t){
 const pool=await pgPool();t.after(()=>pool.end());const e=pool.engine;
 await e.exec(`CREATE SCHEMA aiadcast_accounts;CREATE TABLE aiadcast_accounts.users(id text primary key,role text,disabled int default 0);
  CREATE TABLE aiadcast_accounts.dimension_analysis_calls(id text primary key,actor_id text,state text,hold bigint,actual bigint);
  CREATE TABLE aiadcast_accounts.retention_settings(id int primary key,started_at timestamptz);INSERT INTO aiadcast_accounts.retention_settings VALUES(1,now()-interval '90 days');`);
 for(let i=0;i<count;i++){
  const s=cloudSchema(id(i));await e.query('INSERT INTO aiadcast_accounts.users VALUES($1,$2)',[id(i),i?'member':'admin']);
  await e.exec(`CREATE SCHEMA "${s}";CREATE TABLE "${s}".budgets(period text primary key,spent_micros bigint,held_micros bigint);INSERT INTO "${s}".budgets VALUES('2026-12',1000,${i?0:500});
   CREATE TABLE "${s}".generation_records(id text primary key,created_at bigint);CREATE TABLE "${s}".jobs(id text primary key,expires_at bigint);
   CREATE TABLE "${s}".assistant_requests(id text primary key,created_at bigint,response_json text);`);
 }
 const owner=cloudSchema(id(0));
 await e.exec(`CREATE TABLE "${owner}".supplier_budget_policy(id int primary key,owner_id text,limit_micros bigint,history_mode text,excluded_spent_micros bigint,activated_at bigint);
  INSERT INTO "${owner}".supplier_budget_policy VALUES(1,'${id(0)}',300000000,'all-history',0,1);`);
 const db=new PostgresDatabase(pool,'aiadcast_accounts'),budget=new SharedGenerationBudget(db);
 await budget.initialize();
 await e.exec(`INSERT INTO aiadcast_accounts.shared_generation_budget_policy VALUES(1,'${id(0)}',300000000,2)`);
 return {pool,e,db,budget};
}
const heldTables=async e=>(await e.query("SELECT DISTINCT c.relname FROM pg_locks l JOIN pg_class c ON c.oid=l.relation JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname ~ '^aiadcast_user_' AND c.relname<>'supplier_budget_policy' AND c.relname<>'supplier_budget_policy_pkey'")).rows;

test('the shared AI budget adds up every member without keeping their tables locked',async t=>{
 const {e}=await setup(t);
 await e.exec('BEGIN');const total=(await e.query('SELECT * FROM aiadcast_accounts.shared_generation_budget_totals()')).rows[0];
 assert.equal(Number(total.spent_micros),count*1000);assert.equal(Number(total.held_micros),500);
 assert.deepEqual(await heldTables(e),[]);await e.exec('ROLLBACK');
 await e.exec(`UPDATE "${cloudSchema(id(7))}".budgets SET spent_micros=-5000`);
 await assert.rejects(e.query('SELECT * FROM aiadcast_accounts.shared_generation_budget_totals()'),/SHARED_BUDGET_HISTORY_INVALID/);
});
test('a restart only touches members whose budget guard is missing, disabled or changed',async t=>{
 const {e,budget}=await setup(t);assert.equal((await budget.unprotectedTenants()).length,count);
 await budget.initialize();assert.deepEqual(await budget.unprotectedTenants(),[]);
 const [a,b,c]=[1,2,3].map(i=>cloudSchema(id(i)));
 await e.exec(`DROP TRIGGER shared_generation_reservation ON "${a}".budgets;ALTER TABLE "${b}".budgets DISABLE TRIGGER shared_generation_reservation;
  CREATE OR REPLACE TRIGGER shared_generation_reservation BEFORE INSERT ON "${c}".budgets FOR EACH ROW EXECUTE FUNCTION aiadcast_accounts.guard_shared_generation_reservation();`);
 assert.deepEqual((await budget.unprotectedTenants()).map(r=>r.schema),[a,b,c]);
 await budget.initialize();assert.deepEqual(await budget.unprotectedTenants(),[]);
 await e.exec(`UPDATE aiadcast_accounts.users SET disabled=0`);
 await assert.rejects(e.exec(`UPDATE "${b}".budgets SET held_micros=300000000`),/SHARED_BUDGET_UNAVAILABLE/);
});
test('the installed cleanup check is refreshed at startup, still finds due files and keeps no locks',async t=>{
 const {e,db}=await setup(t),membership=new Membership({db},{}),due=async()=>(await e.query('SELECT aiadcast_accounts.delivery_cleanup_due() AS due')).rows[0].due;
 await membership.refreshCleanupDue();
 assert.equal((await e.query("SELECT to_regprocedure('aiadcast_accounts.delivery_cleanup_due()') IS NULL AS missing")).rows[0].missing,true,'never installed by the server');
 await e.exec("CREATE FUNCTION aiadcast_accounts.delivery_cleanup_due() RETURNS boolean LANGUAGE sql AS 'SELECT true'");
 await membership.refreshCleanupDue();
 await e.exec('BEGIN');assert.equal(await due(),false);assert.deepEqual(await heldTables(e),[]);await e.exec('ROLLBACK');
 const s=cloudSchema(id(count-1)),now=Date.now();
 await e.exec(`INSERT INTO "${s}".generation_records VALUES('g',${now-86400000});INSERT INTO "${s}".jobs VALUES('g',${now-1000});`);
 assert.equal(await due(),true);
 await e.exec(`DELETE FROM "${s}".jobs;INSERT INTO "${s}".assistant_requests VALUES('a',${now-2*86400000},'{}')`);assert.equal(await due(),true);
 assert.match(readFileSync(new URL('../server/cloud/schedule-retention.sql',import.meta.url),'utf8'),/cleanup-due:end\nSELECT cron\.schedule/);
});
test('cleanup finds exactly the members with something expired, whichever kind it is',async t=>{
 const {e}=await setup(t),sql=readFileSync(new URL('../server/cloud/membership.sql',import.meta.url),'utf8'),old=Date.now()-2*86400000,past=Date.now()-1000,later=Date.now()+86400000;
 await e.exec(`CREATE TABLE aiadcast_accounts.projects(user_id text,expires_at timestamptz);CREATE TABLE aiadcast_accounts.storage_objects(user_id text,expires_at timestamptz);CREATE TABLE aiadcast_accounts.kept_results(user_id text,expires_at timestamptz);`);
 await e.exec(sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION aiadcast_accounts.members_due_for_cleanup'),sql.indexOf('REVOKE ALL ON FUNCTION aiadcast_accounts.members_due_for_cleanup')));
 const due=async()=>(await e.query('SELECT id FROM aiadcast_accounts.members_due_for_cleanup() AS id')).rows.map(r=>r.id),s=i=>cloudSchema(id(i));
 assert.deepEqual(await due(),[]);
 await e.exec(`INSERT INTO aiadcast_accounts.projects VALUES('${id(1)}',now()),('${id(2)}',now()+interval '1 day');INSERT INTO aiadcast_accounts.storage_objects VALUES('${id(3)}',now()),('${id(2)}',now()+interval '1 day');
  INSERT INTO aiadcast_accounts.kept_results VALUES('${id(4)}',now()),('${id(2)}',now()+interval '1 day');
  INSERT INTO "${s(5)}".generation_records VALUES('g',${old});INSERT INTO "${s(5)}".jobs VALUES('g',${past});
  INSERT INTO "${s(6)}".generation_records VALUES('g',${old});INSERT INTO "${s(6)}".jobs VALUES('g',${later});
  INSERT INTO "${s(7)}".assistant_requests VALUES('a',${old},'{}');INSERT INTO "${s(8)}".assistant_requests VALUES('a',${old},null),('b',${past},'{}');
  CREATE TABLE "${s(9)}".higgsfield_video_jobs(id text,images_json text);INSERT INTO "${s(9)}".higgsfield_video_jobs VALUES('v','[]');INSERT INTO "${s(9)}".jobs VALUES('v',${past});
  CREATE TABLE "${s(10)}".higgsfield_video_jobs(id text,images_json text);INSERT INTO "${s(10)}".higgsfield_video_jobs VALUES('v',null);INSERT INTO "${s(10)}".jobs VALUES('v',${past});`);
 await e.exec('BEGIN');assert.deepEqual(await due(),[1,3,4,5,7,9].map(id));assert.deepEqual(await heldTables(e),[]);await e.exec('ROLLBACK');
});
test('cleanup rounds visit due members and withdrawals, retry the ones that were busy, and look at everyone once a day',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.UTC(2027,0,1)});const minutes=n=>t.mock.timers.tick(n*60_000);
 let leaving=false,due=[id(2)];const seen=[],people=[1,2,3,4].map(id);
 const db={prepare:sql=>({all:async()=>sql.includes('members_due_for_cleanup')?due.map(id=>({id})):sql.includes('FROM users u')?people.map(p=>({id:p,leaving:leaving&&p===id(1)})):[],get:async p=>leaving&&p===id(1)?{receipt:'r'}:undefined,run:async()=>{}})};
 const m=new Membership({db},{});m.subscriptions={reconcileDue:async()=>{},endDueMonths:async()=>{}};m.records={reconcileDue:async()=>{}};
 let fail=true;m.expire=async i=>{seen.push(i);if(fail)throw Error('storage down');};m.erase=async i=>{seen.push('erase '+i);};
 const round=async()=>{seen.length=0;await m.run({timed:true});return [...seen];};
 assert.deepEqual(await round(),[id(2)]);fail=false;due=[];assert.deepEqual(await round(),[id(2)],'a failed cleanup is tried again on the next round');
 assert.deepEqual(await round(),[]);due=[id(3)];assert.deepEqual(await round(),[],'the check itself runs every ten minutes');
 minutes(10);assert.deepEqual(await round(),[id(3)]);due=[];
 leaving=true;assert.deepEqual(await round(),['erase '+id(1)]);leaving=false;
 const daily=[];for(let h=0;h<25;h++){minutes(60);daily.push(...await round());}
 assert.deepEqual([...new Set(daily)].sort(),people);assert.ok(daily.length<=5);
});
