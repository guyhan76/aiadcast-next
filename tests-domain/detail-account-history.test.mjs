import test from 'node:test';
import assert from 'node:assert/strict';
import {Membership} from '../server/cloud/membership.mjs';
import {cloudSchema, PostgresDatabase} from '../server/cloud/postgres.mjs';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

test('detail history shows only active delivered pages of the authenticated owner, with no write or charge', async t => {
  const pool=await pgPool();
  t.after(()=>pool.end());
  const db=await new PostgresDatabase(pool,'aiadcast_accounts').initialize();
  const membership=new Membership({db});
  const path='/api/membership/detail-pages';
  const read=(user,suffix='')=>membership.route(user,'GET',path+suffix,undefined,()=>assert.fail('no generation service'));
  const users=['a','b','c'].map(c=>({id:[8,4,4,4,12].map(n=>c.repeat(n)).join('-')}));
  const key=n=>'dp'+String(n).repeat(32);
  const now=Date.now();
  const page=(n,name)=>({projectId:key(n),product:{name},images:[{src:'private photo'}],blocks:[{title:'private title'}]});
  for(const [index,owner] of users.slice(0,2).entries()){
    const tenant=await new PostgresDatabase(pool,cloudSchema(owner.id)).initialize();
    await tenant.exec(`
      CREATE TABLE detail_page_plans(id text,request_id text,state text,result_json text,created_at bigint);
      CREATE TABLE jobs(id text,status text,expires_at bigint);
      CREATE TABLE job_policies(job_id text,captured bigint);`);
    for(const n of index?[8]:[1,2,3,4,5,6,7]){
      const result=page(n===7?8:n,index?'other owner':'same title');
      await tenant.prepare('INSERT INTO detail_page_plans VALUES(?,?,?,?,?)')
        .run(key(n),key(n),n===3?'failed':'completed',JSON.stringify({page:result}),now+n);
      await tenant.prepare('INSERT INTO jobs VALUES(?,?,?)').run(key(n),n===5?'refunded':'ready',now+(n===4?-1:600000));
      await tenant.prepare('INSERT INTO job_policies VALUES(?,?)').run(key(n),n===6?0:1);
    }
  }
  const [a,b,c]=users;
  const summary=n=>({id:key(n),name:'same title',updatedAt:new Date(now+n).toISOString(),expiresAt:new Date(now+600000).toISOString()});
  assert.deepEqual(await read(a),{pages:[summary(2),summary(1)]});
  assert.deepEqual(await read(a,'/'+key(1)),{page:page(1,'same title'),updatedAt:summary(1).updatedAt});
  assert.deepEqual(await read(c),{pages:[]});
  assert.equal((await read(b)).pages[0].name,'other owner');
  for(const n of [3,4,5,6,7,8])await assert.rejects(read(a,'/'+key(n)),{code:'NOT_FOUND'});
  await assert.rejects(read(c,'/'+key(1)),{code:'NOT_FOUND'});
  await assert.rejects(read(b,'/'+key(1)),{code:'NOT_FOUND'});
  await assert.rejects(membership.route(a,'POST',path,{id:key(1)}),{code:'NOT_FOUND'});
  assert.deepEqual(await read(a),{pages:[summary(2),summary(1)]});
});
