import {readinessMeasure} from '../readiness-observation.mjs';
import pg from 'pg';
import {retireLegacyRestorationReviews} from '../restoration-cache-upgrade.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
import {readFileSync} from 'node:fs';
// All app amounts/timestamps are explicitly bounded below Number.MAX_SAFE_INTEGER.
const integer=value=>{if(!/^-?\d+(?:\.0+)?$/.test(value))throw Error('UNSAFE_DATABASE_INTEGER');const n=Number(value);if(!Number.isSafeInteger(n))throw Error('UNSAFE_DATABASE_INTEGER');return n;};
pg.types.setTypeParser(20,integer);
// SUM(bigint) returns NUMERIC, whose pg default is a string. Quota and budget
// additions must remain numeric rather than concatenating database strings.
pg.types.setTypeParser(1700,integer);
const context=new AsyncLocalStorage();
// A dropped or silent connection must never return to the pool. Ordinary SQL and
// business errors leave the connection usable after ROLLBACK.
const brokenCodes=new Set(['ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT','57P01','57P02','57P03','25P03']);
export function connectionBroken(error){
 return brokenCodes.has(error?.code)||/^08/.test(error?.code??'')||/^(?:Query read timeout|Connection terminated|Client has encountered a connection error)/.test(error?.message??'');
}
export function postgresConfiguration(connectionString,projectUrl,env=process.env){
 let u,p;try{u=new URL(connectionString);p=new URL(projectUrl);}catch{throw Error('DATABASE_URL_REQUIRED');}
 const ref=p.hostname.split('.')[0];
 if(!['postgres:','postgresql:'].includes(u.protocol)||!u.password||decodeURIComponent(u.username)!=='postgres.'+ref||!u.hostname.endsWith('.pooler.supabase.com')||u.port!=='5432'||u.pathname!=='/postgres'||u.hash)throw Error('SUPABASE_SESSION_POOLER_REQUIRED');
 // Never let sslmode=require in a URI silently disable certificate validation.
 if([...u.searchParams.keys()].some(k=>k!=='sslmode'))throw Error('INVALID_DATABASE_URL_OPTIONS');
 u.search='';
 const ca=env.AIADCAST_SUPABASE_DB_CA??(env.PGSSLROOTCERT?readFileSync(env.PGSSLROOTCERT,'utf8'):undefined);
 return {connectionString:u.toString(),max:4,connectionTimeoutMillis:15000,idleTimeoutMillis:30000,keepAlive:true,keepAliveInitialDelayMillis:30000,query_timeout:30000,ssl:{rejectUnauthorized:true,...(ca?{ca}:{})}};
}
export function cloudSchema(userId){if(!/^[a-f0-9-]{36}$/.test(userId))throw Error('INVALID_CLOUD_USER');return 'aiadcast_user_'+userId.replaceAll('-','');}
function sqlDialect(text){
 return text.replace(/PRAGMA\s+[^;]+;/g,'').replace(/\bINTEGER\b/g,'BIGINT').replace(/\bBLOB\b/g,'BYTEA');
}
function parameters(text){let i=0;return text.replace(/\?/g,()=>'$'+(++i));}
export class PostgresDatabase {
 constructor(pool,schema,{guard=()=>{}}={}){if(!/^aiadcast_(accounts|user_[a-f0-9]{32})$/.test(schema))throw Error('INVALID_DATABASE_SCHEMA');this.pool=pool;this.schema=schema;this.guard=guard;this.atomicSchemas=true;}
 async initialize(){const c=await readinessMeasure('pool_wait',()=>this.pool.connect());try{
  await c.query(`CREATE SCHEMA IF NOT EXISTS "${this.schema}"`);
  const {rows}=await c.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')");
  const roles=['PUBLIC',...rows.map(r=>'"'+r.rolname+'"')].join(',');
  await c.query(`REVOKE ALL ON SCHEMA "${this.schema}" FROM ${roles}`);
  await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${this.schema}" REVOKE ALL ON TABLES FROM ${roles}`);
  await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${this.schema}" REVOKE ALL ON FUNCTIONS FROM ${roles}`);
  return this;
 }finally{c.release();}}
 async using(fn){
  this.guard();const current=context.getStore();
  if(current?.pool===this.pool){
   // One connection owns the whole transaction. Serialize search_path + query,
   // including Promise.all reads, so schemas cannot bleed across callers.
   const run=current.tail.then(async()=>{this.guard();await current.client.query(`SET LOCAL search_path TO "${this.schema}", pg_catalog`);return fn(current.client);});
   current.tail=run.catch(error=>{current.failed??=error;});return run;
  }
  const c=await readinessMeasure('pool_wait',()=>this.pool.connect());let broken=false;
  try{this.guard();await c.query(`SET search_path TO "${this.schema}", pg_catalog`);return await fn(c);}
  catch(error){broken=connectionBroken(error)||error?.rollbackFailed===true;throw error;}finally{c.release(broken);}
 }
 async query(text,values=[]){return this.using(async c=>{
  if(text.startsWith('PRAGMA table_info(')){const name=/PRAGMA table_info\((\w+)\)/.exec(text)?.[1];return c.query('SELECT column_name AS name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2',[this.schema,name]);}
  return c.query(sqlDialect(parameters(text)),values);
 });}
 prepare(text){return {get:async(...args)=>(await this.query(text,args)).rows[0],all:async(...args)=>(await this.query(text,args)).rows,run:async(...args)=>({changes:(await this.query(text,args)).rowCount})};}
 async exec(text){const sql=sqlDialect(text).trim();if(sql)await this.using(c=>c.query(sql));}
 async transaction(fn){
  if(context.getStore()?.pool===this.pool)return fn();
  return this.using(async client=>{
   await client.query('BEGIN');const scope={pool:this.pool,client,tail:Promise.resolve(),failed:null};
   try{
    await readinessMeasure('lock_wait',()=>client.query("SELECT pg_advisory_xact_lock(hashtext('aiadcast-next-budget-transactions-v1'))"));
    const result=await context.run(scope,fn);await scope.tail;if(scope.failed)throw scope.failed;
    this.guard();await client.query('COMMIT');return result;
   }catch(error){
    await scope.tail;
    // Keep the original failure. If ROLLBACK cannot be confirmed, using() discards this connection.
    if(!connectionBroken(error))try{await client.query('ROLLBACK');}catch{if(error&&typeof error==='object')Object.defineProperty(error,'rollbackFailed',{value:true});}
    throw error;
   }
  });
 }
 async protectTables(){const generationSchema=await this.using(async c=>{
  const {rows}=await c.query("SELECT c.relname AS tablename,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relkind IN ('r','p')",[this.schema]);
  for(const r of rows){if(!/^[a-z_]+$/.test(r.tablename))throw Error('INVALID_TABLE');if(r.relrowsecurity!==true)await c.query(`ALTER TABLE "${this.schema}"."${r.tablename}" ENABLE ROW LEVEL SECURITY`);}
  const result=await c.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')");
  const roles=['PUBLIC',...result.rows.map(r=>'"'+r.rolname+'"')].join(',');
  await c.query(`REVOKE ALL ON ALL TABLES IN SCHEMA "${this.schema}" FROM ${roles}`);
  await c.query(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "${this.schema}" FROM ${roles}`);
  const tables=new Set(rows.map(row=>row.tablename));
  return this.schema.startsWith('aiadcast_user_') && ['generation_records','jobs','local_development_meta'].every(name=>tables.has(name));
 });
 if(generationSchema)await retireLegacyRestorationReviews(this);
 }
 async close(){} // The shared pool and instance lock are owned by the server lifecycle.
}
export async function acquireInstanceLock(pool,onLost,{onStandby,waitMs=300000,retryMs=1000}={}){
 const client=await pool.connect();
 let healthy=true,acquired=false,standby=false;client.on('error',()=>{healthy=false;if(acquired)onLost?.();});
 try{
  const until=Date.now()+waitMs;
  while(healthy){
   const {rows}=await client.query("SELECT pg_try_advisory_lock(hashtext('aiadcast-next-beta-v1')) AS acquired");
   if(rows[0]?.acquired){acquired=true;break;}
   if(!onStandby||Date.now()>=until)throw Error('CLOUD_SERVER_ALREADY_RUNNING');
   if(!standby){standby=true;await onStandby();}
   await new Promise(r=>setTimeout(r,retryMs));
  }
  if(!healthy)throw Error('CLOUD_INSTANCE_LOCK_LOST');
 }catch(e){client.release();throw e;}
 return {assert(){if(!healthy)throw Error('CLOUD_INSTANCE_LOCK_LOST');},async close(){healthy=false;try{await client.query("SELECT pg_advisory_unlock(hashtext('aiadcast-next-beta-v1'))");}finally{client.release();}}};
}
// node-postgres reports a dropped connection as an 'error' event, both on the pool
// (idle) and on the client (in use). Without a listener Node exits the whole server.
// Queries on that connection still reject; the pool opens a new one on demand.
export function createPool(config){
 const pool=new pg.Pool(config);
 const report=error=>console.warn('Database connection dropped:',/^[A-Z0-9_]{3,20}$/.test(error?.code??'')?error.code:'UNKNOWN');
 pool.on('error',report);
 pool.on('connect',client=>client.on('error',report));
 return pool;
}
