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

test('interrupted campaign matches only the same owner, checked product and ordered, accepted, live photos', async t=>{
  const pool=await pgPool();
  t.after(()=>pool.end());
  const db=await new PostgresDatabase(pool,'aiadcast_accounts').initialize();
  const membership=new Membership({db});
  const user={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'};
  const other={id:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'};
  const tenant=await new PostgresDatabase(pool,cloudSchema(user.id)).initialize();
  await tenant.exec(`
    CREATE TABLE detail_page_plans(id text,request_id text,state text,result_json text,created_at bigint,error_code text);
    CREATE TABLE jobs(id text,status text,expires_at bigint);
    CREATE TABLE job_policies(job_id text,captured bigint);
    CREATE TABLE generation_records(id text,created_at bigint,request_json text,artifact_hash text,artifact_role text,error_code text,source_hash text);
    CREATE TABLE generation_keys(job_id text,request_id text);`);
  const now=Date.now()-10000, key='1'.repeat(32), id='dd'+key;
  const direction={subject:'시계',item:'금빛 손목시계',
    shots:['cover','detail','use','finish'].map((role,i)=>({role,label:'장면'+i,scene:'연출'+i}))};
  await tenant.prepare('INSERT INTO detail_page_plans VALUES(?,?,?,?,?,?)')
    .run('check','dc'+key,'failed',JSON.stringify({check:{reference:{direction}}}),now,'AD_CHECK_DONE');
  for(const [i,shot] of direction.shots.entries()){
    const job='test-job-'+i;
    const request={productName:'시계',brief:'상세페이지 화보 v3 · 상품 / '+shot.role+' · '+shot.label+' / '+shot.scene};
    await tenant.prepare('INSERT INTO generation_records VALUES(?,?,?,?,?,?,?)')
      .run(job,now+i+1,JSON.stringify(request),i===3?null:'hash'+i,'creative',i===3?'PROVIDER_QUOTA_EXHAUSTED':null,'original'+i);
    await tenant.prepare('INSERT INTO generation_keys VALUES(?,?)').run(job,'dps'+String(i).repeat(32));
    await tenant.prepare('INSERT INTO jobs VALUES(?,?,?)').run(job,i===3?'released':'accepted',now+600000);
  }
  const read=(who=user,suffix='')=>membership.route(who,'GET','/api/membership/detail-pages'+suffix,undefined,()=>assert.fail('no generate'));
  const summary={id,name:direction.item,count:3,requested:4,updatedAt:new Date(now+4).toISOString(),expiresAt:new Date(now+600000).toISOString()};
  assert.deepEqual(await read(),{pages:[],drafts:[summary]});
  assert.deepEqual((await read(user,'/'+id)).draft.images.map(x=>x.id),['test-job-0','test-job-1','test-job-2']);
  await assert.rejects(read(other,'/'+id),{code:'NOT_FOUND'});
  const source=(who,index)=>membership.route(who,'GET','/api/membership/detail-pages/'+id+'/source/'+index,undefined,async actor=>{
    assert.equal(actor.id,user.id);
    return {asset:hash=>hash};
  });
  assert.deepEqual(await source(user,3),{artifact:'original3'});
  await assert.rejects(source(other,0),{code:'NOT_FOUND'});
  await assert.rejects(source(user,4),{code:'NOT_FOUND'});
  await tenant.prepare("UPDATE generation_records SET error_code='PROVIDER_BALANCE_EXHAUSTED' WHERE id='test-job-3'").run();
  assert.deepEqual(await read(),{pages:[],drafts:[summary]});
  // An older tab retried the same rejected shot, then tried copywriting
  // with only the three approved photos. Still recover exactly those three.
  await tenant.prepare("UPDATE generation_records SET error_code='DETAIL_SHOT_REJECTED' WHERE id='test-job-3'").run();
  for(const n of [4,5]){
    await tenant.prepare("INSERT INTO generation_records SELECT ?,?,request_json,NULL,artifact_role,error_code,source_hash FROM generation_records WHERE id='test-job-3'")
      .run('test-job-'+n,now+n+1);
    await tenant.prepare('INSERT INTO generation_keys VALUES(?,?)').run('test-job-'+n,'dps'+String(n).repeat(32));
    await tenant.prepare('INSERT INTO jobs VALUES(?,?,?)').run('test-job-'+n,'released',now+600000);
  }
  await tenant.prepare('INSERT INTO detail_page_plans VALUES(?,?,?,?,?,?)')
    .run('copy','dp'+key,'failed',null,now+7,'DETAIL_PAGE_REVIEW_FAILED');
  const recovered={...summary,updatedAt:new Date(now+6).toISOString(),resumeCount:4};
  assert.deepEqual(await read(),{pages:[],drafts:[recovered]});
  assert.deepEqual((await read(user,'/'+id)).draft.images.map(x=>x.id),['test-job-0','test-job-1','test-job-2']);
  await assert.rejects(read(other,'/'+id),{code:'NOT_FOUND'});
  await tenant.prepare("UPDATE jobs SET status='running' WHERE id='test-job-5'").run();
  assert.deepEqual(await read(),{pages:[]});
  await tenant.prepare("UPDATE jobs SET status='released' WHERE id='test-job-5'").run();
  for(const status of ['running','ready','refunded','released']){
    await tenant.prepare("UPDATE jobs SET status=? WHERE id='test-job-1'").run(status);
    assert.deepEqual(await read(),{pages:[]});
  }
  await tenant.prepare("UPDATE jobs SET status='accepted',expires_at=? WHERE id='test-job-1'").run(now);
  await assert.rejects(read(user,'/'+id),{code:'NOT_FOUND'});
  await tenant.prepare("UPDATE jobs SET expires_at=? WHERE id='test-job-1'").run(now+600000);
  await tenant.prepare("UPDATE generation_records SET request_json=replace(request_json,'시계','가방') WHERE id='test-job-0'").run();
  assert.deepEqual(await read(),{pages:[]});
});
