import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BetaStore} from '../server/beta-store.mjs';
import {createBetaServer} from '../server/beta-server.mjs';
import {GenerationService} from '../server/generation-service.mjs';
import {AdminApi} from '../server/admin-api.mjs';
import sharp from 'sharp';
import {hashBytes} from '../server/openai-image-adapter.mjs';
const origin='https://beta.example.com';
function setup(t){const lifecycle={};const dir=mkdtempSync(join(tmpdir(),'aiadcast-admin-')),store=new BetaStore(dir,{monthlyBudgetMicros:1_000_000}),services=new Map();const service=u=>{if(!services.has(u.id))services.set(u.id,new GenerationService({databasePath:join(dir,u.id+'.sqlite'),budgetMicros:u.budget,testCredits:u.credits,managedBudgetIncrease:true}));return services.get(u.id);};t.after(async()=>{if(lifecycle.closeServer)await lifecycle.closeServer();else await Promise.all([...services.values()].map(s=>s.close()));store.close();rmSync(dir,{recursive:true,force:true});});const invitation=store.provision({label:'Operator',credits:0});store.setRole(invitation.userId,'admin');const session=store.login(invitation.invite),actor=store.authenticate('Bearer '+session.token);const admin=new AdminApi(store,{service,accounts:{},checkout:{available:()=>false}});return {store,dir,services,service,admin,session,actor,lifecycle};}
test('HTTP credit exemption comes from the authenticated server role and cannot be forged or survive demotion in a cached service',async t=>{
 const {store,service,session,actor,admin,lifecycle}=setup(t);admin.allocate(actor,{userId:actor.id,budgetMicros:500000});
 const member=store.login(store.provision({label:'Member',budgetMicros:500000,credits:0}).invite);
 const bytes=await sharp({create:{width:8,height:8,channels:4,background:'#ddd'}}).png().toBuffer(),hash=hashBytes(bytes);
 const source={name:'source.png',data:'data:image/png;base64,'+bytes.toString('base64'),width:8,height:8,sha256:hash};let calls=0;
 for(const u of [actor,store.authenticate('Bearer '+member.token)]){const s=service(u);s.enabled=true;s.providerConfigured=true;s.adapter={generate:async()=>{calls++;return {bytes,mime:'image/png',width:8,height:8,sha256:hash,role:'background',model:'fixture',usage:{},cost:{microUsd:1}};}};}
 const app=createBetaServer({store,publicUrl:origin,serviceFactory:service});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));lifecycle.closeServer=()=>app.close();
 const call=async(path,token,body)=>{const r=await fetch('http://127.0.0.1:'+app.server.address().port+path,{method:body?'POST':'GET',headers:{Origin:origin,Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json','X-Aiadcast-Client':'local-studio'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 const request={requestId:crypto.randomUUID(),projectId:'admin-test-project',role:'admin',adminTestUnlimited:true,source,request:{version:1,mode:'original',operation:'compose-original',subjectType:'physical-product',productName:'Product',brief:'',source:{sha256:hash,role:'protected-product'},specifications:[],output:{format:'1:1',locale:'ko'},creditExempt:true}};
 const denied=await call('/api/generations',member.token,request);assert.equal(denied.data.error.code,'NO_TEST_CREDITS');assert.equal(calls,0);
 const readyStatus=await call('/api/status',session.token);assert.equal(readyStatus.data.wallet.unlimited,true);assert.equal(readyStatus.data.generation.enabled,true);
 const created=await call('/api/generations',session.token,request);assert.equal(created.status,202,JSON.stringify(created.data));await service(actor).waitForIdle();
 const ready=await call('/api/generations/'+created.data.job.id,session.token);assert.equal(ready.data.job.creditCost,0);
 const accepted=await call('/api/generations/'+created.data.job.id+'/accept',session.token,{artifactId:ready.data.job.artifactId});assert.equal(accepted.data.wallet.available,0);assert.equal(accepted.data.wallet.reserved,0);assert.equal(calls,1);
 store.setRole(actor.id,'member');const demoted=store.login(store.issueInvite(actor.id).invite);
 const after=await call('/api/status',demoted.token);assert.equal(after.data.wallet.unlimited,undefined);assert.equal(service(actor).adminTestUnlimited,false);
});
test('operator role is persisted, cannot be self-selected, and role changes invalidate old sessions',t=>{const {store,session,actor,dir}=setup(t);assert.equal(actor.role,'admin');assert.equal(session.user.role,'admin');const invitation=store.provision({label:'Member',credits:0,role:'admin'});const member=store.login(invitation.invite);assert.equal(member.user.role,'member');store.setRole(actor.id,'member');assert.throws(()=>store.authenticate('Bearer '+session.token),/AUTH_REQUIRED/);const raw=readFileSync(join(dir,'accounts.sqlite'));assert.ok(!raw.includes(Buffer.from(session.token)));});
test('test grants are replay safe, bounded per account, and recorded separately from payments',t=>{const {store,admin,actor,service}=setup(t);const id=store.provision({label:'A',credits:0}).userId,body={userId:id,credits:2,requestId:'grant-request-id'};assert.equal(admin.grant(actor,body).wallet.available,2);assert.equal(admin.grant(actor,body).wallet.available,2);assert.throws(()=>admin.grant(actor,{...body,credits:3}),/GRANT_CONFLICT/);assert.equal(store.db.prepare('SELECT COUNT(*) n FROM admin_audit').get().n,1);assert.equal(admin.grant(actor,{...body,credits:28,requestId:'second-grant-id'}).wallet.available,30);assert.throws(()=>admin.grant(actor,{...body,requestId:'third-grant-id',credits:1}),/TEST_GRANT_LIMIT/);assert.equal(service(admin.user(id)).wallet().available,30);});
test('grant retry after a ledger commit does not double credit',t=>{const {store,admin,actor,service}=setup(t);const user=store.provision({label:'A',credits:0}).userId,s=service(admin.user(user)),original=s.recordTestPurchase.bind(s);let fail=true;s.recordTestPurchase=p=>{const result=original(p);if(fail){fail=false;throw Error('AFTER_LEDGER_COMMIT');}return result;};const body={userId:user,credits:1,requestId:'crash-grant-id'};assert.throws(()=>admin.grant(actor,body),/AFTER_LEDGER/);assert.equal(admin.grant(actor,body).wallet.available,1);assert.equal(store.db.prepare('SELECT COUNT(*) n FROM admin_audit').get().n,1);});
test('active allocation increases preserve spent and held costs and cannot oversubscribe the approved cap',t=>{const {store,admin,actor,service}=setup(t);const id=store.provision({label:'A',budgetMicros:500_000,credits:1}).userId,s=service(admin.user(id));s.ledger.db.prepare('INSERT INTO budgets VALUES(?,?,?,?)').run(s.period(),500_000,1000,3000);assert.equal(admin.allocate(actor,{userId:id,budgetMicros:800_000}).budget.limitMicros,800_000);assert.equal(s.status().budget.spentMicros,1000);assert.equal(s.status().budget.heldMicros,3000);assert.throws(()=>admin.allocate(actor,{userId:id,budgetMicros:700_000}),/INVALID_ALLOCATION/);const b=store.provision({label:'B',credits:0}).userId;assert.throws(()=>admin.allocate(actor,{userId:b,budgetMicros:300_000}),/ALLOCATION_EXCEEDED/);assert.equal(s.budgetMicros,800_000);});
test('revocation invalidates member sessions, retains projects, and cannot revoke administrators',t=>{const {store,admin,actor}=setup(t),invitation=store.provision({label:'A',credits:0}),member=store.login(invitation.invite);store.save(member.user.id,'private-project',{project:{version:1,id:'private-project',name:'Keep me'},revision:0});assert.equal(admin.revoke(actor,{userId:member.user.id}).revoked,true);assert.throws(()=>store.authenticate('Bearer '+member.token),/AUTH_REQUIRED/);assert.equal(store.project(member.user.id,'private-project').project.name,'Keep me');assert.throws(()=>admin.revoke(actor,{userId:actor.id}),/REQUIRES_CLI/);});
test('HTTP admin endpoints reject guests, members, forged roles and disallowed origins',async t=>{const {store,service,session,lifecycle}=setup(t),app=createBetaServer({store,publicUrl:origin,serviceFactory:service});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));lifecycle.closeServer=()=>app.close();const base='http://127.0.0.1:'+app.server.address().port,call=async(path,{token,body,requestOrigin=origin}={})=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Origin:requestOrigin,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json','X-Aiadcast-Client':'local-studio'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};const member=store.login(store.provision({label:'Member',credits:0}).invite);assert.equal((await call('/api/admin/overview')).status,401);assert.equal((await call('/api/admin/overview',{token:member.token})).status,403);assert.equal((await call('/api/admin/grants',{token:member.token,body:{role:'admin',userId:member.user.id,credits:1,requestId:'forged-admin-role'}})).status,403);assert.equal((await call('/api/admin/grants',{token:session.token,body:{userId:member.user.id,credits:1,requestId:'valid-grant-id'},requestOrigin:'https://evil.example'})).status,403);const r=await call('/api/admin/overview',{token:session.token});assert.equal(r.status,200);assert.equal(r.data.readiness.verifiedLive,false);assert.equal(r.data.readiness.imageProviderConfigured,false);const serialized=JSON.stringify(r.data);assert.ok(!serialized.includes(session.token));assert.ok(!serialized.includes(member.token));assert.ok(!serialized.includes('ticket_hash'));assert.ok(!serialized.includes('token_hash'));assert.equal((await call('/api/admin/grants',{token:session.token,body:{userId:member.user.id,credits:1,requestId:'valid-grant-id'}})).data.wallet.available,1);});
test('one-ad member preparation grants once and allocates within the shared cap without a provider call',t=>{
 const {store,admin,actor,service}=setup(t),id=store.provision({label:'Test member',credits:0}).userId,s=service(admin.user(id));s.enabled=true;s.providerConfigured=true;
 const body={userId:id,requestId:'prepare-one-ad-test'};
 const ready=admin.prepareTest(actor,body);assert.equal(ready.wallet.available,1);assert.equal(ready.budget.limitMicros,500000);assert.equal(ready.generation.enabled,true);
 assert.equal(admin.prepareTest(actor,body).wallet.available,1);assert.equal(store.db.prepare('SELECT COUNT(*) n FROM admin_grants').get().n,1);
 const second=store.provision({label:'Second member',credits:0}).userId,ss=service(admin.user(second));ss.enabled=true;ss.providerConfigured=true;
 assert.equal(admin.prepareTest(actor,{userId:second,requestId:'prepare-second-ad-test'}).budget.limitMicros,500000);
 const third=store.provision({label:'Third member',credits:0}).userId,ts=service(admin.user(third));ts.enabled=true;ts.providerConfigured=true;
 assert.throws(()=>admin.prepareTest(actor,{userId:third,requestId:'prepare-third-ad-test'}),/ALLOCATION_EXCEEDED/);assert.equal(ts.wallet().available,0);
 assert.throws(()=>admin.prepareTest(actor,{userId:actor.id,requestId:'prepare-admin-test'}),/TEST_MEMBER_REQUIRED/);
});
test('member test preparation fails before credits or allocation when generation is not configured',t=>{
 const {store,admin,actor,service}=setup(t),id=store.provision({label:'Unconfigured',credits:0}).userId,s=service(admin.user(id));
 assert.throws(()=>admin.prepareTest(actor,{userId:id,requestId:'prepare-off-test'}),/GENERATION_DISABLED/);
 s.enabled=true;assert.throws(()=>admin.prepareTest(actor,{userId:id,requestId:'prepare-no-provider'}),/PROVIDER_NOT_CONFIGURED/);
 assert.equal(store.db.prepare('SELECT budget FROM users WHERE id=?').get(id).budget,0);assert.equal(s.wallet().available,0);
});

test('generation page HTTP route authenticates before reader and never initializes generation or expires ledgers',async t=>{
 const {store,session,lifecycle}=setup(t);let reads=0;const expected={jobs:[],nextCursor:null};
 const app=createBetaServer({store,publicUrl:origin,serviceFactory(){throw Error('NO_GENERATION_SERVICE');},generationHistoryReader:async(actor,search)=>{assert.equal(actor.role,'admin');assert.equal(search,'?days=7&state=accepted');reads++;return expected;}});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));lifecycle.closeServer=()=>app.close();
 const member=store.login(store.provision({label:'Member',credits:0}).invite),url='http://127.0.0.1:'+app.server.address().port+'/api/admin/generations?days=7&state=accepted';
 for(const [token,status] of [[null,401],[member.token,403],[session.token,200]]){const r=await fetch(url,{headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})}});assert.equal(r.status,status);if(status===200)assert.deepEqual(await r.json(),expected);}
 assert.equal(reads,1);
});
test('Play reviewer credits go once to password-login reviewer accounts only, as credit-v2',t=>{
 const {store,admin,actor,service}=setup(t);
 const reviewer=store.provision({label:'Google Play Review',credits:0}).userId,member=store.provision({label:'Member',credits:0}).userId;
 store.db.exec('CREATE TABLE IF NOT EXISTS test_passwords(user_id TEXT PRIMARY KEY,salt TEXT NOT NULL,password_hash TEXT NOT NULL)');
 store.db.prepare('INSERT INTO test_passwords VALUES(?,?,?)').run(reviewer,'s','h');
 assert.equal(admin.grant(actor,{userId:reviewer,review:true}).wallet.credits.available,200);
 assert.equal(admin.grant(actor,{userId:reviewer,review:true}).wallet.credits.available,200);
 assert.equal(service(admin.user(reviewer)).wallet().credits.available,200);
 assert.throws(()=>admin.grant(actor,{userId:member,review:true}),/REVIEW_ACCOUNT_REQUIRED/);
 assert.throws(()=>admin.grant(actor,{userId:actor.id,review:true}),/REVIEW_ACCOUNT_REQUIRED/);
 assert.equal(store.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE action='review-credit-grant'").get().n,1);
});
