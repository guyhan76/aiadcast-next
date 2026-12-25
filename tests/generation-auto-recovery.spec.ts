import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {test,expect,type Page} from '@playwright/test';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {starterProject,prepareCampaign} from '../src/consumer-campaign';
import {generatedCompatibilityKey} from '../src/generated';
import {completeAdKey} from '../src/complete-ad';
import {generationMatchKey} from '../src/generation-match';
import {buildGenerationRequest} from '../src/generation';
import {protectedScreen,mockSession,authenticatedSession} from './helpers/authenticated-session';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
const bytes=await sharp({create:{width:12,height:12,channels:3,background:'#336699'}}).png().toBuffer();
const hash=createHash('sha256').update(bytes).digest('hex');
async function setup(page:Page,language:'ko'|'en'='ko',admin=false){
 const owner='automatic-recovery-owner';await protectedScreen(page,mockSession(owner,admin?'admin':'member'));await page.addInitScript(l=>localStorage.setItem('aiadcast.ui-language',l),language);
 let p=starterProject('other');p.productName='Cream';p.productProfile.material='50ml';p.locale=language;p.product={name:'photo.png',data:'data:image/png;base64,'+bytes.toString('base64'),sha256:hash,width:12,height:12};p=prepareCampaign(p);
 const pending={jobId:'existing-job',requestId:'original-request',key:generatedCompatibilityKey(p),inputKey:JSON.stringify(buildGenerationRequest(p))};
 const wallet={available:3,reserved:1,kind:admin?'admin-test-unlimited':'test',...(admin?{unlimited:true,credits:{available:100,reserved:0}}:{})};
 const job={id:pending.jobId,projectId:p.id,requestId:pending.requestId,state:'ready',mode:'creative',sourceHash:hash,createdAt:'2026-10-25T00:00:00.000Z',model:'mock',artifactId:hash,artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+bytes.toString('base64'),width:12,height:12,role:'creative'},errorCode:null,composition:'complete-ad',compositionKey:completeAdKey(p),requestFingerprint:createHash('sha256').update(generationMatchKey(buildGenerationRequest(p))).digest('hex')};
 const state={statusFailure:0,generationEnabled:true,creditV2:false,recommendationRequests:0,statusReads:0,holdStatus:false,reads:0,historyReads:0,writes:0,failures:0,errorStatus:503,network:false,hold:false,job,historyJobs:null as null|typeof job[],lookup:'unsupported',lookupReads:0,posted:[] as any[],postConflict:false,postNetwork:false,postError:0,postHold:false,postInvalid:false};
 await page.route('**/api/**',async r=>{
 const path=new URL(r.request().url()).pathname;if(['/api/auth/session','/api/account/capabilities'].includes(path))return r.fallback();if(path.includes('/recommendations')){state.recommendationRequests++;return r.fulfill({status:503,json:{error:{code:'RECOMMENDATIONS_DISABLED'}}});}if(r.request().method()!=='GET')state.writes++;
 if(path==='/api/status'){state.statusReads++;while(state.holdStatus&&!page.isClosed())await new Promise(resolve=>setTimeout(resolve,20));if(state.statusFailure)return r.fulfill({status:state.statusFailure,json:{error:{code:state.statusFailure===401?'AUTH_REQUIRED':'INTERNAL_ERROR'}}});return r.fulfill({json:{generation:{enabled:state.generationEnabled,reason:state.generationEnabled?null:'BUDGET_NOT_AVAILABLE',model:'mock',photoPurposes:true,...(state.creditV2?{creditQuote:{unit:'credit-v2',amount:10,policy:'delivered-2026-10-18'}}:admin?{creditQuote:{unit:'legacy-ticket',amount:0,policy:'legacy-accept-v1'}}:{})},wallet:state.creditV2?{...wallet,credits:{available:100,reserved:0}}:wallet,budget:{limitMicros:5000000,spentMicros:0,heldMicros:500000}}});}
 if(path.endsWith('/accept')){state.job={...state.job,state:'accepted'};return r.fulfill({json:{job:state.job,wallet}});}
 if(path.startsWith('/api/generation-requests/')){state.lookupReads++;if(state.lookup==='unsupported')return r.fulfill({status:404,json:{error:{code:'NOT_FOUND'}}});return r.fulfill({json:{version:1,requestId:decodeURIComponent(path.split('/').at(-1)!),projectId:state.lookup==='wrong-project'?'wrong-project':p.id,state:state.lookup==='found'?'found':'not-recorded',jobId:state.lookup==='found'?job.id:null}});}
 if(path==='/api/generations'&&r.request().method()==='POST'){state.posted.push(r.request().postDataJSON());while(state.postHold&&!page.isClosed())await new Promise(resolve=>setTimeout(resolve,20));if(state.postInvalid)return r.fulfill({status:202,json:{job:null,wallet}});if(state.postNetwork)return r.abort('failed');if(state.postError)return r.fulfill({status:state.postError,json:{error:{code:state.postError===409?'CREDIT_RESERVATION_FAILED':'INTERNAL_ERROR'}}});if(state.postConflict){state.lookup='found';return r.fulfill({status:409,json:{error:{code:'IDEMPOTENCY_CONFLICT'}}});}return r.fulfill({status:202,json:{job:state.job,wallet}});}
 if(path.startsWith('/api/generations')){const attempt=path==='/api/generations'?++state.historyReads:++state.reads;const responseJob=state.job;while(state.hold&&!page.isClosed())await new Promise(resolve=>setTimeout(resolve,20));
 if(attempt<=state.failures){if(state.network)return r.abort('failed');return r.fulfill({status:state.errorStatus,json:{error:{code:state.errorStatus===401?'AUTH_REQUIRED':state.errorStatus===404?'JOB_NOT_FOUND':'INTERNAL_ERROR'}}});}
 return r.fulfill({json:path==='/api/generations'?{jobs:state.historyJobs??[responseJob]}:{job:responseJob,wallet}});}
 return r.fulfill({status:404,json:{error:{code:'NOT_FOUND'}}});});
 return {owner,p,pending,state,open:async()=>{await restoreOwnedWorkspace(page,p,owner,'studio',pending);const options=page.locator('.new-ad-options');if(!await options.evaluate(el=>(el as HTMLDetailsElement).open))await options.locator(':scope > summary').click();return options.locator('.generation-panel');}};
}
for(const language of ['ko','en'] as const)test(`transient lookup recovers matching complete image automatically (${language})`,async({page})=>{
 const s=await setup(page,language);s.state.failures=2;const panel=await s.open();
 await expect(panel.locator('.generation-ad-preview')).toBeVisible();expect(s.state.reads).toBe(3);expect(s.state.writes).toBe(0);
 await expect(panel.locator('.recovery-diagnostic')).toHaveCount(0);
 expect(await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!).requestId,{owner:s.owner,id:s.p.id})).toBe(s.pending.requestId);
});
test('network recovery is GET-only and a settled lookup stops automatic reads',async({page})=>{
 const s=await setup(page);s.state.failures=1;s.state.network=true;await page.clock.install({time:new Date('2026-10-25T00:00:00Z')});await page.clock.pauseAt(new Date('2026-10-25T00:01:00Z'));const panel=await s.open();
 await expect.poll(()=>s.state.reads).toBe(1);await page.clock.fastForward(1001);await expect(panel.locator('.generation-ad-preview')).toBeVisible();
 await page.clock.fastForward(60000);expect(s.state.reads).toBe(2);expect(s.state.writes).toBe(0);
});
for(const status of [401,404])test(`definite ${status} does not loop or clear the pending identity`,async({page})=>{
 const s=await setup(page);s.state.failures=99;s.state.errorStatus=status;await page.clock.install({time:new Date('2026-10-25T00:00:00Z')});await page.clock.pauseAt(new Date('2026-10-25T00:01:00Z'));
 if(status===401){await restoreOwnedWorkspace(page,s.p,s.owner,'studio',s.pending);await expect(page).toHaveURL(/#login$/);expect(await page.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();}
 else {const panel=await s.open();await expect(panel.getByRole('alert')).toBeVisible();await expect(panel.locator('.generate-button')).toBeDisabled();}
 await page.clock.fastForward(60000);await page.evaluate(()=>window.dispatchEvent(new Event('online')));expect(s.state.reads).toBe(1);expect(s.state.writes).toBe(0);
 expect(await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!).requestId,{owner:s.owner,id:s.p.id})).toBe(s.pending.requestId);
});
test('one network-restored recovery is bounded and cannot restart a paid request',async({page})=>{
 const s=await setup(page);s.state.failures=99;await page.clock.install({time:new Date('2026-10-25T00:00:00Z')});await page.clock.pauseAt(new Date('2026-10-25T00:01:00Z'));await page.addInitScript(()=>{const original=window.setTimeout;(window as any).retryTimers=[];window.setTimeout=((handler:TimerHandler,delay?:number,...args:any[])=>{(window as any).retryTimers.push(delay);return original(handler,delay,...args);}) as typeof window.setTimeout;});const panel=await s.open();
 // Wait for each failed response to schedule its retry before advancing time.
 for(const [reads,delay] of [[1,1000],[2,2000]]){await expect.poll(()=>s.state.reads).toBe(reads);await expect.poll(()=>page.evaluate(d=>(window as any).retryTimers.includes(d),delay)).toBe(true);await page.clock.fastForward(delay+1);}
 await expect(panel.getByRole('alert')).toBeVisible();expect(s.state.reads).toBe(3);
 s.state.failures=0;await page.evaluate(()=>window.dispatchEvent(new Event('online')));await expect(panel.locator('.generation-ad-preview')).toBeVisible();expect(s.state.reads).toBe(4);
 await page.evaluate(()=>{window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('online'));});await page.clock.fastForward(60000);expect(s.state.reads).toBe(4);expect(s.state.writes).toBe(0);
});
test('uncertain request receives only three bounded automatic reads and remains blocked',async({page})=>{
 const s=await setup(page);s.state.job={...s.state.job,state:'uncertain',artifact:null as any,artifactId:null as any,errorCode:'PROVIDER_UNCERTAIN'};await page.clock.install({time:new Date('2026-10-25T00:00:00Z')});await page.clock.pauseAt(new Date('2026-10-25T00:01:00Z'));await page.addInitScript(()=>{const original=window.setTimeout;(window as any).pollTimers=[];window.setTimeout=((handler:TimerHandler,delay?:number,...args:any[])=>{if([2000,4000,8000].includes(delay??0))(window as any).pollTimers.push(delay);return original(handler,delay,...args);}) as typeof window.setTimeout;});const panel=await s.open();
 await expect.poll(()=>s.state.reads).toBe(1);
 // Wait for each response to schedule its next timer before advancing time.
 for(const delay of [2000,4000,8000]){await expect.poll(()=>page.evaluate(d=>(window as any).pollTimers?.includes(d),delay)).toBe(true);const before=s.state.reads;await page.clock.fastForward(delay+1);await expect.poll(()=>s.state.reads).toBe(before+1);}
 await expect(panel.getByRole('alert')).toContainText('결과 확인이 지연');await page.clock.fastForward(120000);expect(s.state.reads).toBe(4);expect(s.state.writes).toBe(0);
 await expect(panel.locator('.generation-ad-preview')).toHaveCount(0);
});
test('changed creative brief cannot show an earlier response as the current result',async({page})=>{
 const s=await setup(page);s.p.generation.brief+=' Different requested scene';const panel=await s.open();
 await expect.poll(()=>s.state.reads).toBe(1);await expect(panel.locator('.generation-ad-preview')).toHaveCount(0);expect(s.state.writes).toBe(0);
 expect(await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!).inputKey,{owner:s.owner,id:s.p.id})).toBe(s.pending.inputKey);
});
test('leaving the project cancels late reads and never sends a generation request',async({page})=>{
 const s=await setup(page);s.state.hold=true;await s.open();await expect.poll(()=>s.state.reads).toBe(1);
 await page.getByRole('link',{name:'aiadcast 홈',exact:true}).click();s.state.hold=false;await expect(page).toHaveURL(/#home$/);await expect(page.locator('.generation-ad-preview')).toHaveCount(0);expect(s.state.writes).toBe(0);
});

test('request key lookup recovers a result missing from the recent history window without a POST',async({page})=>{
 const s=await setup(page);s.state.historyJobs=[];s.state.lookup='found';const {jobId,...pending}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',pending);await expect(page.locator('.generation-ad-preview')).toBeVisible();
 expect(s.state.lookupReads).toBe(1);expect(s.state.reads).toBe(1);expect(s.state.writes).toBe(0);
});
test('direct lookup of an uncertain job outside recent history keeps generation blocked',async({page})=>{
 const s=await setup(page);s.state.historyJobs=[];s.state.lookup='found';s.state.job={...s.state.job,state:'uncertain',artifact:null as any,artifactId:null as any,errorCode:'PROVIDER_UNCERTAIN'};const {jobId,...pending}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',pending);await expect.poll(()=>s.state.reads).toBeGreaterThan(0);
 await expect(page.locator('.generate-button')).toHaveCount(0);await expect(page.locator('.generation-ad-preview')).toHaveCount(0);expect(s.state.writes).toBe(0);
 const saved=await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!),{owner:s.owner,id:s.p.id});expect(saved.jobId).toBe(jobId);expect(saved.requestId).toBe(s.pending.requestId);
});
for(const language of ['ko','en'] as const)test(`one explicit legacy studio click resumes an unrecorded request without a second click (${language})`,async({page})=>{
 const s=await setup(page,language);s.state.historyJobs=[];s.state.lookup='not-recorded';const {jobId,...pending}=s.pending;
 const start=await legacyStudioGenerate(page,s,pending);await expect.poll(()=>s.state.lookupReads).toBe(1);expect(s.state.writes).toBe(0);

 // A late original accepted response must not leave the form intent queued.
 s.state.job={...s.state.job,state:'accepted'};
 await start.click();
 await expect(page.locator('.generation-ad-preview')).toBeVisible();expect(s.state.posted).toHaveLength(1);expect(s.state.posted[0].requestId).toBe(s.pending.requestId);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.reload();await expect.poll(()=>s.state.reads).toBeGreaterThan(0);expect(s.state.posted).toHaveLength(1);
});
test('a failed legacy studio dispatch consumes intent and missing lookup cannot automatically POST again',async({page})=>{
 const s=await setup(page);s.state.historyJobs=[];s.state.lookup='not-recorded';s.state.postNetwork=true;const {jobId,...pending}=s.pending;
 const start=await legacyStudioGenerate(page,s,pending);await expect.poll(()=>s.state.lookupReads).toBe(1);
 await start.click();
 await expect.poll(()=>s.state.lookupReads).toBeGreaterThanOrEqual(3);await expect(page.locator('.generate-button:enabled')).toHaveCount(0);await expect(page.locator('.generation-progress')).toBeVisible();expect(s.state.posted).toHaveLength(1);expect(s.state.posted[0].requestId).toBe(s.pending.requestId);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.reload();await expect.poll(()=>s.state.lookupReads).toBeGreaterThanOrEqual(4);expect(s.state.posted).toHaveLength(1);
});
for(const language of ['ko','en'] as const)test(`unrecorded pending request waits for an explicit click and keeps its original key (${language})`,async({page})=>{
 const s=await setup(page,language);s.state.historyJobs=[];s.state.lookup='not-recorded';const {jobId,...pending}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',pending);const options=page.locator('.new-ad-options');if(!await options.evaluate(el=>(el as HTMLDetailsElement).open))await options.locator(':scope > summary').click();
 const button=options.locator('.generate-button');await expect(button).toBeEnabled();expect(s.state.writes).toBe(0);
 await expect(options).toContainText(language==='ko'?'자동으로 생성하지 않습니다':'Generation will not restart automatically');
 await page.reload();const reloaded=page.locator('.new-ad-options');if(!await reloaded.evaluate(el=>(el as HTMLDetailsElement).open))await reloaded.locator(':scope > summary').click();await expect(button).toBeEnabled();expect(s.state.writes).toBe(0);
 await button.evaluate((el:HTMLButtonElement)=>{el.click();el.click();});await expect.poll(()=>s.state.posted.length).toBe(1);
 expect(s.state.posted[0].requestId).toBe(s.pending.requestId);await expect(page.locator('.generation-ad-preview')).toBeVisible();
});
test('late original request with changed inputs conflicts safely and cannot display the old image as current',async({page})=>{
 const s=await setup(page);s.p.generation.brief+=' New requested scene';s.state.historyJobs=[];s.state.lookup='not-recorded';s.state.postConflict=true;const {jobId,...pending}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',pending);const options=page.locator('.new-ad-options');if(!await options.evaluate(el=>(el as HTMLDetailsElement).open))await options.locator(':scope > summary').click();
 await expect(options.locator('.generate-button')).toBeEnabled();await options.locator('.generate-button').click();await expect.poll(()=>s.state.reads).toBe(1);
 expect(s.state.posted).toHaveLength(1);expect(s.state.posted[0].requestId).toBe(s.pending.requestId);await expect(page.locator('.generation-ad-preview')).toHaveCount(0);
 const record=await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!),{owner:s.owner,id:s.p.id});expect(record.key).toBe('');expect(record.requestId).toBe(s.pending.requestId);
});
test('malformed direct lookup remains blocked without a POST or clearing the pending key',async({page})=>{
 const s=await setup(page);s.state.historyJobs=[];s.state.lookup='wrong-project';const {jobId,...pending}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',pending);const options=page.locator('.new-ad-options');if(!await options.evaluate(el=>(el as HTMLDetailsElement).open))await options.locator(':scope > summary').click();
 await expect(options.locator('.generate-button')).toBeDisabled();await expect(options.getByRole('alert')).toBeVisible();expect(s.state.writes).toBe(0);
});
test('marker-loss requires the full server fingerprint before showing a recovered result',async({page})=>{
 const s=await setup(page);await restoreOwnedWorkspace(page,s.p,s.owner,'studio');
 await expect(page.locator('.generation-ad-preview')).toBeVisible();expect(s.state.writes).toBe(0);
 const record=await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!),{owner:s.owner,id:s.p.id});
 expect(record.recovered).toBe(true);expect(record.inputKey).toBe(s.pending.inputKey);
});
test('marker-loss cannot promote a legacy or different-snapshot result to current preview',async({page})=>{
 const s=await setup(page);s.state.job.requestFingerprint='f'.repeat(64);await restoreOwnedWorkspace(page,s.p,s.owner,'studio');
 await expect.poll(()=>s.state.reads).toBe(1);expect(s.state.historyReads).toBe(1);await expect(page.locator('.generation-ad-preview')).toHaveCount(0);expect(s.state.writes).toBe(0);
});
for(const earlierState of ['ready','uncertain'] as const)test(`multiple saved jobs with earlier ${earlierState} report semantic ambiguity, not transport failure`,async({page})=>{
 const s=await setup(page);s.state.historyJobs=[s.state.job,{...s.state.job,id:'earlier-job-123',requestId:'earlier-request',state:earlierState,requestFingerprint:'f'.repeat(64),artifact:null as any,artifactId:null as any}];
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio');
 const options=page.locator('.new-ad-options');if(!await options.evaluate(el=>(el as HTMLDetailsElement).open))await options.locator(':scope > summary').click();
 const details=page.locator('.recovery-diagnostic');await details.locator('summary').click();
 await expect(details).toContainText('HTTP 200');await expect(details).toContainText('AMBIGUOUS_HISTORY');
 await expect(page.locator('.generate-button')).toBeDisabled();await expect(page.locator('.generation-ad-preview')).toHaveCount(0);
 expect(s.state.historyReads).toBe(1);expect(s.state.reads).toBe(0);expect(s.state.writes).toBe(0);
});
test('earlier accepted history does not block the one unfinished result after marker loss',async({page})=>{
 const s=await setup(page);s.state.historyJobs=[s.state.job,{...s.state.job,id:'accepted-job-123',requestId:'accepted-request',state:'accepted',requestFingerprint:'f'.repeat(64)}];
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio');await expect(page.locator('.generation-ad-preview')).toBeVisible();
 expect(s.state.historyReads).toBe(1);expect(s.state.reads).toBe(1);expect(s.state.writes).toBe(0);
});
test('re-login retains the original pending request and resumes reads only',async({page})=>{
 const s=await setup(page);s.state.failures=99;s.state.errorStatus=401;await restoreOwnedWorkspace(page,s.p,s.owner,'studio',s.pending);await expect(page).toHaveURL(/#login$/);
 const replacement=mockSession(s.owner,'member','b');await authenticatedSession(page,replacement,{seed:false});s.state.failures=0;
 await page.evaluate(session=>{sessionStorage.setItem('aiadcast.beta-session',JSON.stringify(session));window.dispatchEvent(new CustomEvent('aiadcast-session-change',{detail:{returnPage:'studio'}}));},replacement);
 await expect(page.locator('.generation-ad-preview')).toBeVisible();expect(s.state.writes).toBe(0);
 expect(await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!).requestId,{owner:s.owner,id:s.p.id})).toBe(s.pending.requestId);
});

test('switching projects leaves the earlier request intact and displays only the new project match',async({page})=>{
 const s=await setup(page);s.state.hold=true;await s.open();await expect.poll(()=>s.state.reads).toBe(1);
 await page.getByRole('link',{name:'aiadcast 홈',exact:true}).click();
 const second=structuredClone(s.p);second.id='second-project-123';second.productName='Different product';second.generation.brief+=' Different second project';
 const pending={jobId:'second-job-123',requestId:'second-request-123',key:generatedCompatibilityKey(second),inputKey:JSON.stringify(buildGenerationRequest(second))};
 s.state.job={...s.state.job,id:pending.jobId,projectId:second.id,requestId:pending.requestId,compositionKey:completeAdKey(second),requestFingerprint:createHash('sha256').update(generationMatchKey(buildGenerationRequest(second))).digest('hex')};s.state.hold=false;
 await restoreOwnedWorkspace(page,second,s.owner,'studio',pending);await expect(page.locator('.generation-ad-preview')).toBeVisible();await expect(page.locator('.result-name')).toContainText('Different product');expect(s.state.writes).toBe(0);
 const saved=await page.evaluate(({owner,first,second})=>[first,second].map(id=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!).requestId),{owner:s.owner,first:s.p.id,second:second.id});expect(saved).toEqual([s.pending.requestId,pending.requestId]);
});

function batchStatus(available=30){
 return {generation:{enabled:true,batchVersion:1,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available,reserved:0}},budget:{limitMicros:5000000}};
}
async function observeConfirmedBatch(page:Page,s:Awaited<ReturnType<typeof setup>>,interrupted=false){
 let batchId='',posts=0;
 const receiptIds:string[]=[];
 let ready=s.state.job;
 await page.route('**/api/generations',r=>{
  if(r.request().method()!=='POST')return r.fallback();
  const body=r.request().postDataJSON();
  posts++;
  batchId=body.batch.id;
  expect(body.requestId).toBe(batchId);
  expect(body.batch.quote.creditsUsed).toBe(5);
  ready={...s.state.job,projectId:batchId+'-1',requestId:batchId,compositionKey:body.request.output.compositionKey,requestFingerprint:createHash('sha256').update(generationMatchKey(normalizeGenerationRequest(body.request))).digest('hex')};
  if(interrupted)return r.abort('failed');
  return r.fulfill({status:202,json:{id:batchId}});
 });
 await page.route('**/api/ad-batches/*',r=>{
  const path=new URL(r.request().url()).pathname;
  expect(path).toBe('/api/ad-batches/'+batchId);
  expect(r.request().method()).toBe('GET');
  receiptIds.push(path);
  if(interrupted&&receiptIds.length===1)return r.fulfill({status:404,json:{error:{code:'BATCH_NOT_FOUND'}}});
  return r.fulfill({json:{id:batchId,jobs:[{...ready,artifact:null}]}});
 });
 await page.route('**/api/generations/existing-job',r=>r.fulfill({json:{job:ready}}));
 return {postCount:()=>posts,requestId:()=>batchId,receiptIds};
}
for(const interrupted of [false,true])test('one explicit confirmation submits a fresh batch once and restores the same result (interrupted='+interrupted+')',async({page})=>{
 const s=await setup(page);
 s.state.historyJobs=[];
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio');
 await page.getByRole('button',{name:'입력 내용 수정',exact:true}).click();
 await page.route('**/api/status',r=>r.fulfill({json:batchStatus()}));
 const batch=await observeConfirmedBatch(page,s,interrupted);
 await page.locator('.consumer-create').getByRole('button',{name:'광고 생성',exact:true}).click();
 const consent=page.getByRole('dialog',{name:'광고 생성 확인'});
 await expect(consent.locator('dd')).toHaveText(['30','5','25']);
 expect(batch.postCount()).toBe(0);
 await consent.getByRole('button',{name:'확인',exact:true}).evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
 const preview=page.locator('.batch-grid img');
 await expect(preview).toBeVisible();
 const previewHash=()=>preview.evaluate(async(image:HTMLImageElement)=>{
  const buffer=await (await fetch(image.src)).arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 });
 const shownHash=await previewHash();
 if(interrupted)expect(batch.receiptIds.length).toBeGreaterThanOrEqual(2);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await page.reload();
 await expect(preview).toBeVisible();
 expect(await previewHash()).toBe(shownHash);
 expect(batch.postCount()).toBe(1);
});
test('leaving during the readiness read cannot revive an older unrecorded request across back navigation',async({page})=>{
 const s=await setup(page);s.state.historyJobs=[];s.state.lookup='not-recorded';
 const {jobId,...pending}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',pending);
 await expect.poll(()=>s.state.lookupReads).toBe(1);
 await openDetails(page,'입력 내용 수정');
 const batch=await observeConfirmedBatch(page,s),readiness=await holdFirstReadiness(page);
 const form=page.locator('.consumer-create form');
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await expect.poll(readiness.reads).toBe(1);
 await expect(form).toHaveAttribute('aria-busy','true');
 await expect(page.getByRole('dialog',{name:'광고 생성 확인'})).toHaveCount(0);
 try{
  await page.getByRole('link',{name:'aiadcast 홈',exact:true}).click();
  await expect(page).toHaveURL(/#home$/);
 }finally{readiness.release();}
 await page.goBack();
 await expect(form).toBeVisible();
 await expect(page.getByRole('dialog',{name:'광고 생성 확인'})).toHaveCount(0);
 await expect(form.getByRole('button',{name:'광고 생성',exact:true})).toBeEnabled();
 const saved=await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!),{owner:s.owner,id:s.p.id});
 expect(saved.requestId).toBe(pending.requestId);
 expect(batch.postCount()).toBe(0);expect(s.state.posted).toHaveLength(0);expect(s.state.writes).toBe(0);
});

/** 입력 화면은 열리자마자 잔액을 한 번 읽는다. 그 읽기가 끝난 뒤에 세기 시작해야 광고 생성이 읽은 횟수만 센다. */
async function openDetails(page:Page,name:string){
 const balance=page.waitForRequest('**/api/status');
 await page.getByRole('button',{name,exact:true}).click();await (await (await balance).response())!.finished();
}
async function holdFirstReadiness(page:Page){
 let reads=0, release!:()=>void;
 const waiting=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/api/status',async route=>{
  reads++;
  if(reads===1)await waiting;
  await route.fulfill({json:batchStatus()});
 });
 return {reads:()=>reads,release};
}
for(const language of ['ko','en'] as const)for(const [elapsed,previousRequest] of [[16000,false],[16000,true],[30000,false],[45000,false]] as const)test(`readiness uses the 30s deadline and never submits without consent (${language}, ${elapsed}, previous request ${previousRequest})`,async({page})=>{
 const s=await setup(page,language);
 s.state.historyJobs=[];
 s.state.lookup='not-recorded';
 const {jobId,...pending}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',previousRequest?pending:undefined);
 if(previousRequest)await expect.poll(()=>s.state.lookupReads).toBe(1);
 await openDetails(page,language==='ko'?'입력 내용 수정':'Edit details');
 const form=page.locator('.consumer-create form');
 const submit=form.getByRole('button',{name:language==='ko'?'광고 생성':'Generate ad',exact:true});
 const batch=await observeConfirmedBatch(page,s);
 const status=await holdFirstReadiness(page);
 await page.clock.install({time:new Date('2026-10-26T00:00:00Z')});
 await page.clock.pauseAt(new Date('2026-10-26T00:01:00Z'));
 // Chromium's native AbortSignal.timeout uses a clock Playwright cannot advance.
 // Keep the application's own timeout value and send a real abort to fetch.
 await page.evaluate(()=>{
  Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:(duration:number)=>{
   const controller=new AbortController();
   window.setTimeout(()=>controller.abort(new DOMException('Timed out','TimeoutError')),duration);
   return controller.signal;
  }});
 });
 try{
  await submit.click();
  await expect.poll(status.reads).toBe(1);
  await page.clock.fastForward(elapsed);
  expect(batch.postCount()).toBe(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  if(elapsed<30000){
   await expect(form).toHaveAttribute('aria-busy','true');
  }else{
   await expect(form.getByRole('alert')).toHaveText(language==='ko'?'접수 상태를 확인하지 못했습니다. 같은 입력으로 다시 확인해주세요.':'Could not confirm submission. Retry with the same details.');
   await expect(submit).toBeEnabled();
  }
 }finally{status.release();}
 if(elapsed>=30000){
  // A late success or a restored network must not auto-display a charge confirmation.
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(batch.postCount()).toBe(0);
  await submit.click();
  await expect.poll(status.reads).toBe(2);
 }
 const consent=page.getByRole('dialog',{name:language==='ko'?'광고 생성 확인':'Confirm generation'});
 await expect(consent.locator('dd')).toHaveText(['30','5','25']);
 expect(batch.postCount()).toBe(0);
 await consent.getByRole('button',{name:language==='ko'?'확인':'Confirm',exact:true}).click();
 await expect(page.locator('.batch-grid img')).toBeVisible();
 await page.reload();
 await expect(page.locator('.batch-grid img')).toBeVisible();
 expect(batch.postCount()).toBe(1);
 if(previousRequest)expect(batch.requestId()).not.toBe(pending.requestId);
 expect(s.state.posted).toHaveLength(0);
});

for(const language of ['ko','en'] as const)for(const delay of [13600,14900])for(const unregistered of [false,true])test(`slow readiness quotes once and requires confirmation (${language}, ${delay}, previous request ${unregistered})`,async({page},info)=>{
 const s=await setup(page,language);
 s.state.historyJobs=[];
 s.state.lookup='not-recorded';
 const {jobId,...previous}=s.pending;
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',unregistered?previous:undefined);
 if(unregistered)await expect.poll(()=>s.state.lookupReads).toBe(1);
 await openDetails(page,language==='ko'?'입력 내용 수정':'Edit details');
 const form=page.locator('.consumer-create form');
 const batch=await observeConfirmedBatch(page,s);
 const status=await holdFirstReadiness(page);
 await page.clock.install({time:new Date('2026-10-26T00:00:00Z')});
 await page.clock.pauseAt(new Date('2026-10-26T00:01:00Z'));
 const submit=form.getByRole('button',{name:language==='ko'?'광고 생성':'Generate ad',exact:true});
 try{
  await submit.evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
  await expect.poll(status.reads).toBe(1);
  await page.clock.fastForward(delay);
  await expect(form).toHaveAttribute('aria-busy','true');
  await expect(form.getByRole('button',{name:language==='ko'?'준비 중…':'Preparing…',exact:true})).toBeDisabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(batch.postCount()).toBe(0);
  if(delay===13600&&unregistered)await page.screenshot({path:info.outputPath('pending-single-click.png')});
 }finally{status.release();}
 const consent=page.getByRole('dialog',{name:language==='ko'?'광고 생성 확인':'Confirm generation'});
 await expect(consent.locator('dd')).toHaveText(['30','5','25']);
 expect(batch.postCount()).toBe(0);
 await consent.getByRole('button',{name:language==='ko'?'확인':'Confirm',exact:true}).click();
 await expect(page.locator('.batch-grid img')).toBeVisible();
 await page.reload();
 await expect(page.locator('.batch-grid img')).toBeVisible();
 expect(batch.postCount()).toBe(1);
 if(unregistered)expect(batch.requestId()).not.toBe(previous.requestId);
 expect(s.state.posted).toHaveLength(0);
});

// Legacy single-job receipt/details still use the studio panel. The online
// creation form now submits a quoted batch and is covered separately above.
async function legacyStudioGenerate(page:Page,s:Awaited<ReturnType<typeof setup>>,pending?:Parameters<typeof restoreOwnedWorkspace>[4]){
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',pending);
 const options=page.locator('.new-ad-options');
 if(!await options.evaluate(el=>(el as HTMLDetailsElement).open))await options.locator(':scope > summary').click();
 const start=options.locator('.generate-button');
 await expect(start).toBeEnabled();
 return start;
}
for(const language of ['ko','en'] as const)for(const failure of ['network','http'] as const)test(`legacy studio dispatch failure is not presented as a missing first click (${language}, ${failure})`,async({page})=>{
 const s=await setup(page,language,true);s.state.historyJobs=[];s.state.lookup='not-recorded';s.state.postNetwork=failure==='network';s.state.postError=failure==='http'?409:0;
 // Persist only the user's draft, never an autoRequest or a generation intent.
 const start=await legacyStudioGenerate(page,s);await start.click();
 await expect.poll(()=>s.state.posted.length).toBe(1);await expect.poll(()=>s.state.lookupReads).toBeGreaterThan(0);
 const details=page.locator('.submission-failure details');await expect(page.locator('.submission-failure')).toBeVisible({timeout:3000});await details.locator('summary').click();
 await expect(details).toContainText(failure==='http'?'HTTP 409':(language==='ko'?'HTTP 응답 없음':'No HTTP response'));
 await expect(details).toContainText(failure==='http'?'CREDIT_RESERVATION_FAILED':'NETWORK_ERROR');
 await expect(page.locator('.generate-button:enabled')).toHaveCount(0);
 const request=s.state.posted[0].requestId;await page.reload();const options=page.locator('.new-ad-options');if(!await options.evaluate(e=>(e as HTMLDetailsElement).open))await options.locator(':scope > summary').click();await expect(page.locator('.submission-failure')).toBeVisible();expect(s.state.posted).toHaveLength(1);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));expect(s.state.posted).toHaveLength(1);
 const saved=await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!),{owner:s.owner,id:s.p.id});expect(saved.requestId).toBe(request);expect(saved.submissionFailure.code).toBe(failure==='http'?'CREDIT_RESERVATION_FAILED':'NETWORK_ERROR');
});

for(const failure of ['timeout','invalid'] as const)test(`legacy studio submission ${failure} stays separate from a successful missing-request lookup`,async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];s.state.lookup='not-recorded';s.state.postHold=failure==='timeout';s.state.postInvalid=failure==='invalid';
 const start=await legacyStudioGenerate(page,s);
 await page.clock.install({time:new Date('2026-10-26T00:00:00Z')});await page.clock.pauseAt(new Date('2026-10-26T00:01:00Z'));
 await start.click();await expect.poll(()=>s.state.posted.length).toBe(1);
 if(failure==='timeout'){await page.clock.fastForward(30001);s.state.postHold=false;}
 const detail=page.locator('.submission-failure details');await detail.locator('summary').click();await expect(detail).toContainText(failure==='timeout'?'SUBMISSION_TIMEOUT':'HTTP 202 · INVALID_RESPONSE');
 await expect.poll(()=>s.state.lookupReads).toBeGreaterThan(0);await expect(page.locator('.generate-button:enabled')).toHaveCount(0);expect(s.state.posted).toHaveLength(1);
 // A later authoritative result is recovered by GET, not another POST.
 s.state.lookup='found';s.state.job.requestId=s.state.posted[0].requestId;await page.reload();await expect(page.locator('.generation-ad-preview')).toBeVisible();await expect(page.locator('.submission-failure')).toHaveCount(0);expect(s.state.posted).toHaveLength(1);
});

for(const exit of ['leave','pause'] as const)test(`${exit} while a clicked legacy project is preparing locally cannot dispatch later`,async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];
 const start=await legacyStudioGenerate(page,s);await holdLocalPreparation(page);
 await start.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).releasePreparation.length)).toBeGreaterThan(0);
 if(exit==='leave'){
  await page.locator('a[href="#projects"]:visible').first().click();
  await expect(page).toHaveURL(/#projects$/);
  await expect(page.locator('.projects-page')).toBeVisible();
 }else await page.evaluate(()=>{
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));
 });
 await page.evaluate(()=>{for(const release of (window as any).releasePreparation)release();});
 if(exit==='leave')await page.goBack();
 await expect(page.locator('.generation-panel')).toBeVisible();
 await expect(page.locator('.generation-progress')).toHaveCount(0);
 await expect(start).toBeEnabled();
 expect(s.state.posted).toHaveLength(0);expect(s.state.writes).toBe(0);
});

for(const language of ['ko','en'] as const)for(const clientTimeout of [26000,30001])test(`late admission at 40.6 seconds recovers after submission timeout with one legacy studio click (${language}, ${clientTimeout})`,async({page})=>{
 const s=await setup(page,language,true);s.state.historyJobs=[];s.state.lookup='not-recorded';s.state.postHold=true;
 const start=await legacyStudioGenerate(page,s);
 await page.clock.install({time:new Date('2026-10-26T00:00:00Z')});await page.clock.pauseAt(new Date('2026-10-26T00:01:00Z'));
 await start.click();
 await expect.poll(()=>s.state.posted.length).toBe(1);await expect(page.locator('.generation-progress')).toHaveText(language==='ko'?'광고 이미지를 만들고 있어요':'Creating your ad image');await expect(page.locator('.generation-panel [role="status"]')).toHaveCount(1);
 await page.clock.fastForward(clientTimeout);if(clientTimeout===26000){s.state.postNetwork=true;s.state.postHold=false;}await expect.poll(()=>s.state.lookupReads).toBe(1);
 await expect(page.locator('.submission-failure [role="alert"]')).toHaveCount(0);
 await expect(page.locator('.generate-button')).toHaveCount(0);await expect(page.locator('.generation-progress')).toHaveText(language==='ko'?'광고 이미지를 만들고 있어요':'Creating your ad image');
 await page.clock.fastForward(2001);await expect.poll(()=>s.state.lookupReads).toBe(2);
 await page.clock.fastForward(4001);await expect.poll(()=>s.state.lookupReads).toBe(3);
 await page.clock.fastForward(40600-clientTimeout-6002); // 40.6 seconds after POST: durable record finally exists.
 s.state.job.requestId=s.state.posted[0].requestId;s.state.lookup='found';s.state.postHold=false;
 const completed={...s.state.job};s.state.job={...s.state.job,state:'running',artifact:null as any,artifactId:null as any};
 // Let mocked HTTP responses settle between clock advances; jumping 15s can
 // fire the GET timeout before Playwright delivers an already queued response.
 for(let i=0;i<20&&!s.state.reads;i++){await page.clock.fastForward(1001);await new Promise(resolve=>setTimeout(resolve,30));}
 await expect(page.locator('.submission-failure')).toHaveCount(0);await expect(page.locator('.generation-ad-preview')).toHaveCount(0);await expect(page.locator('.generation-progress')).toHaveText(language==='ko'?'광고 이미지를 만들고 있어요':'Creating your ad image');await expect(page.locator('.generation-panel [role="status"]')).toHaveCount(1);
 s.state.job=completed;for(let i=0;i<10&&!await page.locator('.generation-ad-preview').count();i++){await page.clock.fastForward(1001);await new Promise(resolve=>setTimeout(resolve,30));}
 await expect(page.locator('.generation-ad-preview')).toBeVisible();await expect(page.locator('.generation-progress')).toHaveCount(0);
 await expect(page.locator('.submission-failure')).toHaveCount(0);expect(s.state.posted).toHaveLength(1);expect(s.state.reads).toBeGreaterThan(0);
 await page.reload();await expect(page.locator('.generation-ad-preview')).toBeVisible();expect(s.state.posted).toHaveLength(1);const accept=page.locator('.generation-review-actions').getByRole('button',{name:language==='ko'?'사용확정':'Accept',exact:true});await expect(accept).toBeEnabled();await accept.click();const save=page.locator('.accepted-ad').getByRole('button',{name:language==='ko'?'이미지 저장 · 공유':'Save / share image',exact:true});await expect(save).toBeEnabled();const download=page.waitForEvent('download');const hasOptions=await page.evaluate(()=>typeof navigator.canShare==='function'&&!(window as Window&{AiadcastNative?:unknown}).AiadcastNative);await save.click();if(hasOptions)await page.getByRole('button',{name:language==='ko'?'이미지 저장':'Save image',exact:true}).click();expect((await download).suggestedFilename()).toMatch(/\.png$/);expect(s.state.posted).toHaveLength(1);expect(s.state.recommendationRequests).toBe(0);await expect(page.locator('.marketing-analysis,.ai-recommendation,.marketing-keywords')).toHaveCount(0);
});
test('unresolved admission stops bounded reads, preserves key and permits only recovery after reopening',async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];s.state.lookup='not-recorded';
 const {jobId,...pending}=s.pending;
 await page.clock.install({time:new Date('2026-10-26T00:00:00Z')});await page.clock.pauseAt(new Date('2026-10-26T00:01:00Z'));
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio',{...pending,submittedAt:'2026-10-26T00:00:00.000Z'});
 const options=page.locator('.new-ad-options');if(!await options.evaluate(e=>(e as HTMLDetailsElement).open))await options.locator(':scope > summary').click();
 await expect.poll(()=>s.state.lookupReads).toBe(1);
 for(const [i,ms] of [2001,4001,8001,15001,15001,15001,15001,15001,15001].entries()){await page.clock.fastForward(ms);await expect.poll(()=>s.state.lookupReads).toBe(i+2);}
 await expect(page.getByRole('alert')).toContainText('접수 확인이 지연');await expect(page.locator('.generate-button')).toBeDisabled();
 const count=s.state.lookupReads;await page.clock.fastForward(60000);expect(s.state.lookupReads).toBe(count);expect(s.state.writes).toBe(0);
 await page.reload();await expect.poll(()=>s.state.lookupReads).toBeGreaterThan(count);expect(s.state.writes).toBe(0);
 await page.evaluate(()=>location.hash='projects');const stopped=s.state.lookupReads;await page.clock.fastForward(60000);expect(s.state.lookupReads).toBe(stopped);expect(s.state.writes).toBe(0);
});

for(const language of ['ko','en'] as const)for(const [code,ko,en] of [
 ['PROVIDER_QUOTA_EXHAUSTED','잔액 또는 사용 한도','exhausted credits'],
 ['PROVIDER_TEMPORARY_RATE_LIMIT','일시 호출 제한','temporarily rate limiting'],
 ['PROVIDER_429_UNCLASSIFIED','세부 원인','reason is unconfirmed'],
 ['PROVIDER_RATE_LIMITED','세부 원인','reason is unconfirmed']
])test(`provider refusal guidance ${code} (${language}) stays read-only`,async({page})=>{
 const s=await setup(page,language);s.state.job={...s.state.job,state:'failed',artifact:null as any,artifactId:null as any,errorCode:code as any};const panel=await s.open();
 await expect(panel.getByRole('alert')).toContainText(language==='ko'?ko:en);expect(s.state.writes).toBe(0);
 await page.reload();await expect(page.getByRole('alert').filter({hasText:language==='ko'?ko:en})).toBeVisible();expect(s.state.writes).toBe(0);
});

for(const language of ['ko','en'] as const)test(`unaccepted result survives project library and screen history without generating (${language})`,async({page})=>{
 const s=await setup(page,language);await s.open();await expect(page.locator('.generation-ad-preview')).toBeVisible();
 await page.locator('a[href="#projects"]:visible').first().click();const leave=page.getByRole('dialog',{name:language==='ko'?'미확정 시안 나가기':'Leave unaccepted preview'});await expect(leave).toBeVisible();await leave.getByRole('button',{name:language==='ko'?'저장하지 않고 나가기':'Leave without saving',exact:true}).click();
 await expect(page.locator('.projects-page')).toBeVisible();await expect(page.locator('.project-tile')).toHaveCount(1);await page.locator('.project-tile').click();await expect(page.locator('.generation-ad-preview')).toBeVisible();expect(s.state.writes).toBe(0);
 const nav=page.getByRole('navigation',{name:language==='ko'?'화면 이동':'Screen history'});await nav.getByRole('button',{name:language==='ko'?'뒤로':'Back',exact:true}).click();await expect(page.locator('.projects-page')).toBeVisible();await nav.getByRole('button',{name:language==='ko'?'앞으로':'Forward',exact:true}).click();await expect(page.locator('.generation-ad-preview')).toBeVisible();expect(s.state.writes).toBe(0);
});

for(const language of ['ko','en'] as const)test(`single progress stops on offline and actual terminal failure (${language})`,async({page})=>{
 const s=await setup(page,language,true);s.state.historyJobs=[];s.state.lookup='not-recorded';s.state.postHold=true;
 const start=await legacyStudioGenerate(page,s);await start.click();await expect.poll(()=>s.state.posted.length).toBe(1);await expect(page.locator('.generation-progress')).toBeVisible();
 await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:false});window.dispatchEvent(new Event('offline'));});await expect(page.locator('.generation-progress')).toHaveCount(0);await expect(page.getByRole('alert')).toContainText(language==='ko'?'인터넷 연결':'internet connection');
 await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:true});window.dispatchEvent(new Event('online'));});await expect(page.locator('.generation-progress')).toBeVisible();s.state.job={...s.state.job,state:'failed',artifact:null as any,artifactId:null as any,errorCode:'PROVIDER_HTTP' as any};s.state.postHold=false;await expect(page.locator('.generation-result')).toContainText(language==='ko'?'실패':'Failed');await expect(page.locator('.generation-progress')).toHaveCount(0);expect(s.state.posted).toHaveLength(1);
});
test('legacy timed-out marker has the same progress and never starts a POST on reopen',async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];s.state.lookup='not-recorded';const {jobId,...pending}=s.pending;await restoreOwnedWorkspace(page,s.p,s.owner,'studio',{...pending,submissionFailure:{status:null,code:'SUBMISSION_TIMEOUT',at:'2026-10-26T00:00:00.000Z'}});await expect.poll(()=>s.state.lookupReads).toBeGreaterThan(0);await expect(page.locator('.generation-progress')).toHaveText('광고 이미지를 만들고 있어요');await expect(page.locator('.generation-panel [role="status"]')).toHaveCount(1);expect(s.state.posted).toHaveLength(0);
});

const legacyReadinessPath='http://127.0.0.1:5180/tests/fixtures/legacy-readiness.html';
async function legacyQueuedFixture(page:Page,s:Awaited<ReturnType<typeof setup>>,pending?:{requestId:string;key:string}){
 await page.goto(legacyReadinessPath);
 await page.waitForFunction(()=>typeof (window as any).loadLegacyReadiness==='function');
 if(pending)await page.evaluate(({owner,id,pending})=>localStorage.setItem(owner+':aiadcast.pending-generation.'+id,JSON.stringify({projectId:id,...pending})),{owner:s.owner,id:s.p.id,pending});
 await page.evaluate(project=>(window as any).loadLegacyReadiness(project),s.p);
 const start=page.getByRole('button',{name:'이전 방식 생성 요청',exact:true});await expect(start).toBeVisible();return start;
}

for(const end of ['cancel','hidden','leave','expired','account','edit'] as const)test(`legacy readiness retry cannot revive ${end} intent`,async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];
 const start=await legacyQueuedFixture(page,s);
 await page.clock.install();s.state.holdStatus=true;
 await start.click();
 const cancel=page.getByRole('button',{name:'생성 준비 취소',exact:true});
 await expect(cancel).toBeVisible();await expect.poll(()=>s.state.statusReads).toBe(1);
 await page.clock.fastForward(16000);expect(s.state.posted).toHaveLength(0);
 if(end==='cancel')await cancel.click();
 if(end==='hidden')await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});
 if(end==='leave'){
  await page.getByRole('link',{name:'테스트 화면 나가기',exact:true}).click();await expect(page).toHaveURL(/#home$/);
  s.state.holdStatus=false;await page.goBack();await expect(page).toHaveURL(legacyReadinessPath);
 }
 if(end==='edit')await page.getByRole('textbox',{name:'테스트 상품명',exact:true}).fill('새 상품');
 if(end==='expired')await page.clock.fastForward(45000);
 if(end==='account'){
  const other=mockSession('other-readiness-owner','admin','b');await authenticatedSession(page,other,{seed:false});
  await page.evaluate(session=>{sessionStorage.setItem('aiadcast.beta-session',JSON.stringify(session));window.dispatchEvent(new CustomEvent('aiadcast-session-change',{detail:{returnPage:'home'}}));},other);
 }
 s.state.holdStatus=false;
 if(end!=='leave')await expect(cancel).toHaveCount(0);
 const retry=page.getByRole('button',{name:'상태만 다시 확인',exact:true});
 // 자동 재확인이 먼저 끝나면 이 버튼은 누르기 전에 사라진다. 어느 쪽이든 준비가 끝난 상태여야 한다.
 if(await retry.count())await expect(async()=>{if(await retry.count())await retry.click({timeout:1000});await expect(page.locator('.generate-button')).toBeEnabled({timeout:1000});}).toPass({timeout:15000});
 await page.clock.fastForward(60000);expect(s.state.posted).toHaveLength(0);expect(s.state.writes).toBe(0);
});

test('legacy readiness retry with a prior unrecorded key never resubmits automatically',async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];s.state.lookup='not-recorded';const {jobId,...pending}=s.pending;
 const start=await legacyQueuedFixture(page,s,pending);
 s.state.statusFailure=503;await start.click();
 await expect.poll(()=>s.state.lookupReads).toBe(1);
 const statusOnly=page.getByRole('button',{name:'상태만 다시 확인',exact:true});await expect(statusOnly).toBeEnabled();
 s.state.statusFailure=0;await statusOnly.click();
 await expect(page.locator('.generate-button')).toBeEnabled();expect(s.state.posted).toHaveLength(0);expect(s.state.writes).toBe(0);
 expect(await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!).requestId,{owner:s.owner,id:s.p.id})).toBe(pending.requestId);
});

async function holdLocalPreparation(page:Page){
 await page.evaluate(()=>{
  const original=indexedDB.open.bind(indexedDB);(window as any).releasePreparation=[];
  indexedDB.open=((...args:Parameters<IDBFactory['open']>)=>{const request=original(...args);if(args[0].startsWith('aiadcast-editor-')&&location.hash==='#studio'){let handler:((event:Event)=>void)|null=null;Object.defineProperty(request,'onsuccess',{set(value){handler=value;}});request.addEventListener('success',event=>(window as any).releasePreparation.push(()=>handler?.call(request,event)));}return request;}) as IDBFactory['open'];
 });
}
test('legacy queued intent cannot POST if the same local preparation remains held at 61 seconds',async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];const start=await legacyQueuedFixture(page,s);
 await page.clock.install();
 await page.evaluate(()=>{
  const original=indexedDB.open.bind(indexedDB);(window as any).releasePreparation=[];
  indexedDB.open=((...args:Parameters<IDBFactory['open']>)=>{
   const request=original(...args);
   if(args[0].startsWith('aiadcast-editor-')){
    let handler:((event:Event)=>void)|null=null;Object.defineProperty(request,'onsuccess',{set(value){handler=value;}});
    request.addEventListener('success',event=>(window as any).releasePreparation.push(()=>handler?.call(request,event)));
   }
   return request;
  }) as IDBFactory['open'];
 });
 await start.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).releasePreparation.length)).toBeGreaterThan(0);
 await page.clock.fastForward(59000);await expect(page.getByRole('button',{name:'생성 준비 취소',exact:true})).toBeVisible();
 await page.clock.fastForward(2001);await expect(page.getByRole('button',{name:'생성 준비 취소',exact:true})).toHaveCount(0);
 await page.evaluate(()=>{for(const release of (window as any).releasePreparation)release();});
 await expect(page.locator('.generate-button')).toBeEnabled();expect(s.state.posted).toHaveLength(0);expect(s.state.writes).toBe(0);
});

for(const end of ['cancel','hidden','pagehide','account','project','input'] as const)test(`legacy preparation cancels on ${end} before dispatch`,async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];const start=await legacyStudioGenerate(page,s);await holdLocalPreparation(page);
 await start.click();await expect.poll(()=>page.evaluate(()=>(window as any).releasePreparation.length)).toBeGreaterThan(0);
 if(end==='cancel')await page.getByRole('button',{name:'생성 준비 취소',exact:true}).click();
 if(end==='hidden')await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
 if(end==='account'){const other=mockSession('async-other-owner','admin','b');await authenticatedSession(page,other,{seed:false});await page.evaluate(session=>{sessionStorage.setItem('aiadcast.beta-session',JSON.stringify(session));window.dispatchEvent(new CustomEvent('aiadcast-session-change',{detail:{returnPage:'home'}}));},other);}
 if(end==='pagehide')await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('pageshow'));});
 if(end==='project'){await page.locator('a[href="#projects"]:visible').first().click();await expect(page).toHaveURL(/#projects$/);await expect(page.locator('.projects-page')).toBeVisible();}
 if(end==='input'){await page.getByRole('button',{name:'입력 내용 수정',exact:true}).click();await page.getByLabel('상품명',{exact:true}).fill('다른 입력');}
 await page.evaluate(()=>{for(const release of (window as any).releasePreparation)release();});await page.waitForTimeout(300);expect(s.state.posted).toHaveLength(0);expect(s.state.writes).toBe(0);
});

test('legacy automatic readiness stops after two retries and a status-only check cannot create',async({page})=>{
 const s=await setup(page,'ko',true);s.state.historyJobs=[];const start=await legacyQueuedFixture(page,s);
 await page.clock.install();s.state.statusFailure=503;await start.click();
 await expect.poll(()=>s.state.statusReads).toBe(1);
 for(let n=2;n<=3;n++){
  for(let step=0;step<20&&s.state.statusReads<n;step++){await page.waitForTimeout(30);await page.clock.fastForward(101);}
  await expect.poll(()=>s.state.statusReads).toBe(n);
 }
 const statusOnly=page.getByRole('button',{name:'상태만 다시 확인',exact:true});await expect(statusOnly).toBeEnabled();
 await page.clock.fastForward(60000);expect(s.state.statusReads).toBe(3);expect(s.state.writes).toBe(0);
 s.state.statusFailure=0;await statusOnly.click();await expect(page.locator('.generate-button')).toBeEnabled();
 expect(s.state.statusReads).toBe(4);expect(s.state.posted).toHaveLength(0);expect(s.state.writes).toBe(0);
});

for(const gate of ['budget','auth','credits'] as const)test(`current form cannot bypass ${gate} gate`,async({page})=>{
 const s=await setup(page);s.state.historyJobs=[];
 await restoreOwnedWorkspace(page,s.p,s.owner,'studio');
 await page.getByRole('button',{name:'입력 내용 수정',exact:true}).click();
 await page.route('**/api/status',r=>{
  if(gate==='auth')return r.fulfill({status:401,json:{error:{code:'AUTH_REQUIRED'}}});
  const status=batchStatus(gate==='credits'?4:30);
  return r.fulfill({json:gate==='budget'?{...status,generation:{...status.generation,enabled:false,reason:'BUDGET_NOT_AVAILABLE'}}:status});
 });
 await page.locator('.consumer-create').getByRole('button',{name:'광고 생성',exact:true}).click();
 if(gate==='budget')await expect(page.getByRole('alert')).toContainText('생성 예산이 부족합니다');
 if(gate==='auth')await expect(page).toHaveURL(/#login$/);
 if(gate==='credits'){
  const dialog=page.getByRole('dialog',{name:'광고 생성 확인'});
  await expect(dialog.getByRole('button',{name:'확인',exact:true})).toBeDisabled();
  await expect(dialog.getByRole('button',{name:'크레딧 구매하기'})).toBeVisible();
 }
 expect(s.state.posted).toHaveLength(0);
 expect(s.state.writes).toBe(0);
});
