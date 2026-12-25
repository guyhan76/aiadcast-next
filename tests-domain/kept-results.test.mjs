import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCloudBackend} from '../server/cloud/beta.mjs';
import {keptLimits} from '../server/cloud/kept-results.mjs';
import {KEPT_RESULT_DAYS} from '../src/kept-days.mjs';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

// 완성본 7일 보관: 실제 PostgreSQL 문법(PGlite)과 가짜 저장소로 서버 전체를 띄워 확인한다. 외부 호출은 없다.
const origin='https://beta.example.com',env={SUPABASE_URL:'https://sxpzbfapbizlmsuqlrfu.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test_fixture'};
const day=86400000,sha=b=>createHash('sha256').update(b).digest('hex');
const film=(seed,size=2000)=>{const b=Buffer.alloc(size,seed);b.write('ftypisom',4,'latin1');return b;};
const poster=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(900,7)]);
const pack=(meta,file)=>{const m=Buffer.from(JSON.stringify(meta)),n=Buffer.alloc(4);n.writeUInt32BE(m.length);return Buffer.concat([n,m,file]);};
async function setup(t){
 const objects=new Map();let exists=false,types=['image/png','image/jpeg','image/webp','application/json'];
 const storageFetch=async(input,o={})=>{
  const path=new URL(input).pathname,bucket='/storage/v1/bucket/aiadcast-private-beta',object='/storage/v1/object/aiadcast-private-beta',read='/storage/v1/object/authenticated/aiadcast-private-beta/';
  if(path===bucket){if(o.method==='PUT'){const b=JSON.parse(o.body);assert.equal(b.public,false);types=b.allowed_mime_types;return Response.json({});}return exists?Response.json({public:false,allowed_mime_types:types,file_size_limit:40000000}):new Response('',{status:404});}
  if(path==='/storage/v1/bucket'){exists=true;return Response.json({});}
  if(path==='/storage/v1/object/list/aiadcast-private-beta'){const {prefix}=JSON.parse(o.body);return Response.json([...objects.keys()].filter(k=>k.startsWith(prefix)).map(k=>({name:k.slice(prefix.length)})));}
  if(path.startsWith(read)){const p=path.slice(read.length);return objects.has(p)?new Response(objects.get(p)):new Response('',{status:404});}
  if(path===object&&o.method==='DELETE'){for(const p of JSON.parse(o.body).prefixes)objects.delete(p);return Response.json({});}
  if(path.startsWith(object+'/')&&o.method==='POST'){if(!types.includes(o.headers['Content-Type']))return new Response('',{status:415});objects.set(path.slice(object.length+1),Buffer.from(o.body));return Response.json({});}
  throw Error('UNEXPECTED_FIXTURE_ROUTE '+path);
 };
 const app=await createCloudBackend({publicUrl:origin,monthlyBudgetMicros:1_000_000,enabled:true,assistantEnabled:false},{...env},{pool:await pgPool(),storageFetch,adapter:{generate:()=>assert.fail('no generation')},accounts:{},staticDirectory:null,skipInstanceLock:true});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());
 const call=async(path,{token,body,raw}={})=>{
  const r=await fetch('http://127.0.0.1:'+app.server.address().port+path,{method:body===undefined&&!raw?'GET':'POST',headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),'X-Aiadcast-Client':'local-studio',...(raw?{'Content-Type':'application/octet-stream'}:body!==undefined?{'Content-Type':'application/json'}:{})},body:raw??(body===undefined?undefined:JSON.stringify(body))});
  return {status:r.status,type:r.headers.get('content-type'),bytes:Buffer.from(await r.arrayBuffer()),get data(){return JSON.parse(this.bytes.toString());}};
 };
 const member=async label=>{const i=await app.store.provision({label,budgetMicros:0,credits:0}),r=await call('/api/auth/login',{body:{invite:i.invite,code:i.invite}});assert.equal(r.status,200,r.bytes.toString());return r.data;};
 return {app,objects,call,member,db:app.store.membership.db,membership:app.store.membership,types:()=>types};
}
const keep=(s,token,id,file,more={})=>s.call('/api/results',{token,raw:pack({id,kind:'motion',name:'소가죽 토트백',...more},file)});

test('a finished film can be fetched again by its owner only, until its one deadline',async t=>{
 const s=await setup(t),a=await s.member('A'),b=await s.member('B'),one=film(1);
 const made=await keep(s,a.token,'motion-0001',one);assert.equal(made.status,200,made.bytes.toString());assert.equal(made.data.state,'kept');
 assert.ok(s.types().includes('video/mp4'));
 const until=Date.parse(made.data.result.expiresAt)-Date.now();assert.ok(Math.abs(until-KEPT_RESULT_DAYS*day)<60000);
 const listed=(await s.call('/api/results',{token:a.token})).data;assert.equal(listed.days,KEPT_RESULT_DAYS);assert.deepEqual(listed.results.map(r=>[r.id,r.name,r.saved]),[['motion-0001','소가죽 토트백',false]]);
 const file=await s.call('/api/results/motion-0001/file',{token:a.token});assert.equal(file.type,'video/mp4');assert.deepEqual(file.bytes,one);
 for(const path of ['/api/results/motion-0001/file'])assert.equal((await s.call(path,{token:b.token})).status,404);
 assert.deepEqual((await s.call('/api/results',{token:b.token})).data.results,[]);assert.equal((await s.call('/api/results')).status,401);
 // 같은 파일을 다시 보내도 하나만 남고 기한이 늘지 않는다.
 const again=await keep(s,a.token,'motion-0001',one);assert.equal(again.data.result.expiresAt,made.data.result.expiresAt);assert.equal(s.objects.size,1);
 // 글자를 고쳐 다시 완성하면 새 파일만 남는다.
 const two=film(2);await s.call('/api/results/motion-0001/saved',{token:a.token,body:{}});assert.equal((await s.call('/api/results',{token:a.token})).data.results[0].saved,true);
 assert.equal((await keep(s,a.token,'motion-0001',two)).data.result.saved,false);await s.membership.expire(a.user.id);
 assert.deepEqual([...s.objects.keys()],[a.user.id+'/'+sha(two)+'.mp4']);
 // 상세페이지의 긴 이미지도 같은 방식이다.
 assert.equal((await keep(s,a.token,'studio-0001',poster,{kind:'detail'})).data.state,'kept');
 // 기한이 지나면 목록과 파일이 함께 지워진다.
 await s.db.exec("UPDATE kept_results SET expires_at=now()-interval '1 second'; UPDATE storage_objects SET expires_at=now()-interval '1 second';");
 assert.equal((await s.call('/api/results/motion-0001/file',{token:a.token})).status,404);
 await s.membership.expire(a.user.id);assert.equal(s.objects.size,0);assert.equal((await s.db.prepare('SELECT count(*) n FROM kept_results').get()).n,0);
});
test('a full keeper frees only ads already saved to the phone and never blocks new ads',async t=>{
 const s=await setup(t),a=await s.member('A'),limit=await s.app.storage.accountLimit(a.user.id),big=Math.floor(keptLimits.member/3);
 for(const n of [1,2,3])assert.equal((await keep(s,a.token,'motion-000'+n,film(n,big))).data.state,'kept');
 assert.equal((await keep(s,a.token,'motion-0004',film(4,big))).data.state,'full');
 await s.call('/api/results/motion-0002/saved',{token:a.token,body:{}});
 assert.equal((await keep(s,a.token,'motion-0004',film(4,big))).data.state,'kept');
 assert.deepEqual((await s.call('/api/results',{token:a.token})).data.results.map(r=>r.id).sort(),['motion-0001','motion-0003','motion-0004']);
 assert.equal(await s.app.storage.accountLimit(a.user.id)-limit,big*3);
});
test('invalid uploads are refused, and removal and withdrawal leave nothing behind',async t=>{
 const s=await setup(t),a=await s.member('A');
 assert.equal((await keep(s,a.token,'motion-0001',Buffer.alloc(200,1))).status,400);assert.equal((await keep(s,a.token,'../../x',film(1))).status,400);
 assert.equal((await keep(s,a.token,'motion-0001',film(1),{kind:'other'})).status,400);assert.equal((await s.call('/api/results',{token:a.token,raw:Buffer.from([0,0,0,9,1])})).status,400);
 assert.equal((await s.call('/api/results',{token:a.token,body:{id:'motion-0001'}})).status,415);assert.equal(s.objects.size,0);
 await keep(s,a.token,'motion-0001',film(1));assert.equal((await s.call('/api/results/motion-0001/remove',{token:a.token,body:{}})).status,200);
 await s.membership.expire(a.user.id);assert.equal(s.objects.size,0);
 await keep(s,a.token,'motion-0002',film(2));await s.membership.withdraw(a.user);await s.membership.stop();
 const {receipt}=await s.db.prepare('SELECT receipt FROM deletion_requests WHERE user_id=?').get(a.user.id);await s.membership.erase(a.user.id,receipt);
 assert.equal(s.objects.size,0);assert.equal((await s.db.prepare('SELECT count(*) n FROM kept_results').get()).n,0);
});
