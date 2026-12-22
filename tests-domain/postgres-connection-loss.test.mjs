import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createPool,connectionBroken,PostgresDatabase,postgresConfiguration} from '../server/cloud/postgres.mjs';

const ref='sxpzbfapbizlmsuqlrfu';
test('a dropped idle connection is reported to listeners instead of ending the process',()=>{
 const pool=createPool({max:1}),warn=console.warn,lines=[];
 console.warn=(...args)=>lines.push(args.join(' '));
 try{
  // An EventEmitter without an error listener throws here, which is what stopped the server.
  pool.emit('error',Object.assign(Error('secret host detail'),{code:'57P01'}));
  const client=new pg.Client();pool.emit('connect',client);
  client.emit('error',Object.assign(Error('secret host detail'),{code:'ECONNRESET'}));
 }finally{console.warn=warn;}
 assert.deepEqual(lines,['Database connection dropped: 57P01','Database connection dropped: ECONNRESET']);
});
test('only connection failures discard a connection; SQL and business errors keep it',()=>{
 for(const error of [{code:'ECONNRESET'},{code:'57P01'},{code:'08006'},Error('Query read timeout'),Error('Connection terminated unexpectedly')])assert.equal(connectionBroken(error),true);
 for(const error of [{code:'23505'},{code:'55P03'},{code:'NO_TEST_CREDITS'},Error('Job not found'),undefined])assert.equal(connectionBroken(error),false);
 const config=postgresConfiguration(`postgresql://postgres.${ref}:pw@aws-0-x.pooler.supabase.com:5432/postgres`,`https://${ref}.supabase.co`,{});
 assert.equal(config.keepAlive,true);assert.equal(config.query_timeout,30000);
});

const socket=process.env.AIADCAST_LOCAL_PG_SOCKET;
test('real PostgreSQL: dropped and silent connections are replaced and later requests succeed',{skip:!socket},async t=>{
 const links=new Set();
 const proxy=net.createServer(client=>{
  const server=net.connect(socket+'/.s.PGSQL.5432'),link={client,server,silent:false};links.add(link);
  client.on('data',data=>{if(!link.silent)server.write(data);});server.on('data',data=>{if(!link.silent)client.write(data);});
  for(const [a,b] of [[client,server],[server,client]]){a.on('error',()=>{});a.on('close',()=>{links.delete(link);b.destroy();});}
 });
 await new Promise(ok=>proxy.listen(0,'127.0.0.1',ok));
 const schema='aiadcast_user_'+randomUUID().replaceAll('-','');
 const pool=createPool({host:'127.0.0.1',port:proxy.address().port,user:'postgres',database:'postgres',max:3,connectionTimeoutMillis:2000,query_timeout:500,keepAlive:true});
 t.after(async()=>{await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await pool.end();proxy.close();});
 const db=await new PostgresDatabase(pool,schema).initialize();
 await db.exec('CREATE TABLE counters(n INTEGER NOT NULL);INSERT INTO counters VALUES(0)');
 const read=async()=>(await db.prepare('SELECT n FROM counters').get()).n;
 // 1. The network drops every idle connection.
 for(const link of links)link.client.destroy();
 await new Promise(ok=>setTimeout(ok,100));
 assert.equal(await read(),0);
 // 2. A connection drops in the middle of a transaction: nothing is committed.
 await assert.rejects(db.transaction(async()=>{await db.prepare('UPDATE counters SET n=n+1').run();for(const link of links)link.client.destroy();await db.prepare('SELECT 1').get();}));
 assert.equal(await read(),0);
 // 3. Every pooled connection stays open but never answers again.
 await Promise.all([read(),read(),read()]);
 for(const link of links)link.silent=true;
 const stuck=await Promise.allSettled([read(),read(),read()]);
 assert.ok(stuck.every(r=>r.status==='rejected'));
 assert.equal(await read(),0);
 // 4. A business failure still rolls back and keeps its own error.
 await assert.rejects(db.transaction(async()=>{await db.prepare('UPDATE counters SET n=n+1').run();throw Error('BUSINESS_FAILURE');}),/BUSINESS_FAILURE/);
 assert.equal(await read(),0);
});
