import {selectCreationIndustry} from './helpers/industry';
import {waitForSavedDraft} from './helpers/workspace-menu';
// Korean UI scenarios explicitly select Korean; English cases override this choice.
test.beforeEach(async({page})=>{
 await page.addInitScript(()=>{
  if(localStorage.getItem('aiadcast.ui-language')===null)localStorage.setItem('aiadcast.ui-language','ko');
 });
});
import {authenticatedSession,mockSession} from './helpers/authenticated-session';
import {test,expect,type Page} from '@playwright/test';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {reloadDraft} from './helpers/workspace';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
import {prepareCampaign,starterProject} from '../src/consumer-campaign';
import {generationMatchKey} from '../src/generation-match';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
const first=await sharp({create:{width:340,height:250,channels:4,background:'#bc8552'}}).png().toBuffer();
const second=await sharp({create:{width:250,height:210,channels:4,background:'#bd8653'}}).png().toBuffer();
const ad=await sharp({create:{width:864,height:1536,channels:4,background:'#f2e6db'}}).png().toBuffer();
const hash=createHash('sha256').update(ad).digest('hex');
async function mocks(page:Page,{auth=false,enabled=true,admin=false,v2=false,uncertain=false}: {auth?:boolean;enabled?:boolean;admin?:boolean;v2?:boolean;uncertain?:boolean}={}){
 const adminWallet={available:0,reserved:0,kind:'test',unlimited:true};
 const state={posts:0,accepts:0,recommendationRequests:0,body:null as any,job:null as any,jobs:[] as any[]};
 await page.route('**/api/**',async route=>{const request=route.request(),path=new URL(request.url()).pathname;
 if(path.includes('/recommendations'))state.recommendationRequests++;
 const send=(body:any,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 if(path==='/api/account/capabilities')return send({email:{enabled:false},checkout:{enabled:false,test:true,currency:'KRW'}});
 if(path==='/api/status')return auth?send({error:{code:'AUTH_REQUIRED'}},401):send({mode:'local-development',commercialReady:false,generation:{...(v2?{creditQuote:{unit:'credit-v2',amount:10,policy:'delivered-2026-10-18'}}:{}),enabled,aiDimensionDisplay:true,photoPurposes:true,model:'gpt-image-2.5-sunburst',reason:enabled?null:'BUDGET_NOT_AVAILABLE'},wallet:v2?{available:0,reserved:0,credits:{available:state.posts?20:30,reserved:0},kind:'test'}:admin?adminWallet:{available:3,reserved:0,kind:'test'},budget:{limitMicros:1000000,spentMicros:0,heldMicros:0}});
 if(path==='/api/generations'&&request.method()==='POST'){state.posts++;state.body=request.postDataJSON();const body=state.body;
 state.job={...(v2?{creditUnit:'credit-v2',creditPolicy:'delivered-2026-10-18',creditCaptured:true,creditCost:10}:{}),...(admin?{creditPolicy:'admin-unlimited',creditCost:0}:{}),id:`consumer_fixture_${state.posts}`,projectId:body.projectId,requestIds:[body.requestId],state:'ready',mode:body.request.mode,sourceHash:body.source?.sha256??null,createdAt:'2026-10-13T00:00:00.000Z',model:'verification.fixture',artifactId:hash,dimensionDisplay:normalizeGenerationRequest(body.request).dimensionDisplay,...(body.request.mode==='creative'?{composition:'complete-ad',compositionKey:body.request.output.compositionKey}:{}),artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+ad.toString('base64'),width:864,height:1536,role:body.request.mode==='original'?'background':'creative'},marketingPlan:body.request.marketingPlan,errorCode:null};if(uncertain){state.job.state='uncertain';state.job.artifact=null;state.job.errorCode='PROVIDER_UNCERTAIN';}state.jobs.push(state.job);return send({job:state.job,wallet:v2?{available:0,reserved:0,credits:{available:20,reserved:0},kind:'test'}:admin?adminWallet:{available:2,reserved:1,kind:'test'}});}
 if(path.endsWith('/accept')){state.accepts++;state.job.state='accepted';state.job.dimensionReview=request.postDataJSON().dimensionReview;return send({job:state.job,wallet:v2?{available:0,reserved:0,credits:{available:20,reserved:0},kind:'test'}:admin?adminWallet:{available:2,reserved:0,kind:'test'}});}
 if(/^\/api\/generations\/consumer_fixture_\d+$/.test(path))return send({job:state.jobs.find(j=>path.endsWith('/'+j.id)),wallet:v2?{available:0,reserved:0,credits:{available:20,reserved:0},kind:'test'}:admin?adminWallet:{available:2,reserved:1,kind:'test'}});
 if(path==='/api/generations')return send({jobs:state.jobs.filter(j=>j.projectId===new URL(request.url()).searchParams.get('projectId'))});
 return send({error:{code:'TEST_ROUTE_UNAVAILABLE'}},404);
 });await authenticatedSession(page,mockSession(admin?'admin-budget-test':'consumer-user-123',admin?'admin':'member'),{seed:!auth});return state;
}
async function imageBatch(page:Page,enabled=true,admin=false){
 const state=await mocks(page,{admin});
 const batches=new Map<string,any>();
 const cost=admin?0:5;
 const wallet={available:0,reserved:0,unlimited:admin,credits:{available:admin?0:30,reserved:0},kind:'test'};
 await page.route('**/api/status',r=>r.fulfill({json:{
  generation:{enabled,reason:enabled?null:'BUDGET_NOT_AVAILABLE',batchVersion:1,photoPurposes:true,creditQuote:{unit:'credit-v2',amount:cost,policy:'delivered-2026-10-18'}},
  wallet,budget:{limitMicros:1000000,spentMicros:0,heldMicros:0}
 }}));
 await page.route('**/api/generations',async r=>{
  if(r.request().method()!=='POST')return r.fallback();
  const body=r.request().postDataJSON();
  expect(body.batch.count).toBe(1);
  expect(body.batch.quote.creditsUsed).toBe(cost);
  expect(body.requestId).toBe(body.batch.id);
  state.posts++;
  state.body=body;
  wallet.credits.available-=body.batch.quote.creditsUsed;
  const normalized=normalizeGenerationRequest(body.request);
  state.job={creditUnit:'credit-v2',creditCost:cost,creditCaptured:!admin,id:'consumer_fixture_'+state.posts,projectId:body.batch.id+'-1',requestId:body.requestId,state:'ready',mode:'creative',composition:'complete-ad',compositionKey:body.request.output.compositionKey,
   requestFingerprint:createHash('sha256').update(generationMatchKey(normalized)).digest('hex'),dimensionDisplay:normalized.dimensionDisplay,sourceHash:body.source?.sha256??null,model:'fixture',createdAt:'2026-12-02T00:00:00Z',artifactId:hash,
   artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+ad.toString('base64'),width:864,height:1536,role:'creative'}};
  state.jobs.push(state.job);batches.set(body.batch.id,state.job);
  return r.fulfill({status:202,json:{id:body.batch.id}});
 });
 await page.route('**/api/ad-batches/*',r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!;
  const result=batches.get(id);
  if(!result)return r.fulfill({status:404,json:{error:{code:'BATCH_NOT_FOUND'}}});
  return r.fulfill({json:{id,jobs:[{...result,artifact:null}]}});
 });
 await page.route('**/api/account/credits',r=>r.fulfill({json:{wallet,sales:[],orders:[],grants:[]}}));
 return state;
}
// 결과 그림은 PNG로 바꾼 뒤에 보인다. 크롬은 바쁠 때 이 변환을 몇 초 미루므로 5초로는 모자랄 때가 있다.
async function confirmImage(page:Page,state:Awaited<ReturnType<typeof imageBatch>>,resultTimeout=20_000){
 const consent=page.getByRole('dialog',{name:/^(광고 생성 확인|Confirm generation)$/});
 await expect(consent.locator('dd')).toHaveText(['30','5','25']);
 expect(state.posts).toBe(0);
 await consent.getByRole('button',{name:/^(확인|Confirm)$/}).click();
 await expect(page.locator('.batch-grid img')).toBeVisible({timeout:resultTimeout});
 expect(state.posts).toBe(1);
}
async function details(page:Page,service=true){await page.goto('/#create');const form=page.locator('.consumer-create');await selectCreationIndustry(form,service?'lodging':'boxes');await form.getByLabel(service?'서비스명':'상품명',{exact:true}).fill(service?'숲속 숙소':'우체국3호박스');await form.getByRole('textbox',{name:'상세설명',exact:true}).fill(service?'숲 전망의 객실, 1박 120,000원':'B골, 크라프트재질, 튼튼하고 습기에 강하다. 빠른배송. 10개 19,800원');return form;}

test('eight inputs submit actual generation request once and a complete accepted PNG can be saved',async({page})=>{
 const state=await imageBatch(page),form=await details(page,false);
 await form.locator('[data-order="2"] summary').click();await form.getByLabel('회사명',{exact:true}).fill('테스트 업체');await form.getByLabel('연락처',{exact:true}).fill('010-0000-0000');await form.getByRole('textbox',{name:'이메일 주소',exact:true}).fill('example@example.com');
 await form.getByLabel('참조사진 추가').setInputFiles([{name:'front.png',mimeType:'image/png',buffer:first},{name:'side.png',mimeType:'image/png',buffer:second}]);
 await expect(form.locator('.reference-item')).toHaveCount(2);
 await form.getByRole('button',{name:'규격 넣기',exact:true}).click();await form.getByLabel('규격 단위').selectOption('mm');
 for(const [axis,value] of [['가로','340'],['세로','250'],['높이','210']])await form.getByLabel(axis+' mm',{exact:true}).fill(value);await form.getByRole('radio',{name:'본제품에 직접 표시',exact:true}).check();
 await form.getByRole('button',{name:'직접 입력',exact:true}).click();await form.getByRole('textbox',{name:'광고 제목',exact:true}).fill('보내는 마음까지, 든든하게.');await form.getByRole('textbox',{name:'광고 설명',exact:true}).fill('10개 19,800원 · 빠른배송');
 const ratio=form.locator('[data-order="8"] select').first();
 await expect(ratio.locator('..')).toContainText('출력 비율');
 await ratio.selectOption('9:16');await expect(ratio).toHaveValue('9:16');
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await confirmImage(page,state);
 const result=page.locator('.batch-results');
 await expect(page.locator('.marketing-analysis,.ai-recommendation,.automatic-proportion,.editor-details')).toHaveCount(0);
 expect(state.recommendationRequests).toBe(0);
 expect(state.body.source.sha256).toBe(createHash('sha256').update(first).digest('hex'));
 expect(state.body.references).toHaveLength(1);
 expect(state.body.references[0].sha256).toBe(createHash('sha256').update(second).digest('hex'));
 expect(state.body.request.copy.title).toBe('보내는 마음까지, 든든하게.');
 expect(state.body.request.creativeDirection.copyMode).toBe('manual');
 expect(state.body.request.output).toMatchObject({format:'9:16',showDimensions:true});
 expect(state.body.request.specifications.map((s:any)=>s.value)).toEqual(['340','250','210']);
 expect(state.job.dimensionDisplay).toMatchObject({method:'ai',layout:'main'});
 expect(state.accepts).toBe(0);
 const accept=result.getByRole('button',{name:'시안 확정',exact:true});
 await expect(accept).toBeEnabled();
 await accept.click();
 const save=result.getByRole('button',{name:'선택 저장 (1)',exact:true});
 await expect(save).toBeEnabled();
 expect(state.accepts).toBe(1);
 expect(state.job.dimensionReview).toMatchObject({artifactHash:hash,values:true,axes:true,complete:true});
 const pending=page.waitForEvent('download');await save.click();
 const exported=await pending;expect(exported.suggestedFilename()).toMatch(/\.png$/i);
 const metadata=await sharp((await exported.path())!).metadata();
 expect(metadata.format).toBe('png');expect(metadata.width!*16).toBe(metadata.height!*9);
 expect(state.accepts).toBe(1);expect(state.posts).toBe(1);
 await page.reload();await expect(result.locator('.batch-grid img')).toBeVisible();
 await result.getByRole('button',{name:'1번 이미지 확대'}).click();
 const preview=result.getByRole('dialog',{name:'광고 미리보기'});
 await preview.getByRole('button',{name:'광고 상세',exact:true}).click();
 await page.getByRole('button',{name:'입력 내용 수정',exact:true}).click();
 await expect(form.getByRole('textbox',{name:'광고 제목',exact:true})).toHaveValue('보내는 마음까지, 든든하게.');
 expect(state.posts).toBe(1);expect(state.accepts).toBe(1);expect(state.recommendationRequests).toBe(0);
});
for (const withPhoto of [false, true]) test(`service ad submits once with optional photo (attached=${withPhoto})`, async ({page}) => {
 const state = await imageBatch(page);
 const form = await details(page);
 await expect(form.locator('[data-order="3"] h2')).toContainText('선택');
 if (withPhoto) await form.getByLabel('참조사진 추가').setInputFiles({name:'space.png', mimeType:'image/png', buffer:first});
 await form.getByRole('button', {name:'광고 생성', exact:true}).click();
 await confirmImage(page,state);
 expect(state.posts).toBe(1);
 expect(state.accepts).toBe(0);
 expect(state.body.source?.sha256 ?? null).toBe(withPhoto ? createHash('sha256').update(first).digest('hex') : null);
 expect(state.body.request.subjectType).toBe('service');
 expect(state.body.request.specifications).toEqual([]);
 expect(state.body.request.output.showDimensions).toBe(false);
 expect(state.body.request.creativeDirection.copyMode).toBe('ai');
 await page.locator('.batch-results').getByRole('button',{name:'새 광고',exact:true}).click();
 await expect(page).toHaveURL(/#create$/);
 const fresh=page.locator('.consumer-create:visible');
 await expect(fresh.getByRole('heading',{name:'광고 이미지 만들기',exact:true})).toBeVisible();
 await expect(fresh.getByLabel('상세설명',{exact:true})).toHaveValue('');
 await expect(fresh.locator('.reference-item')).toHaveCount(0);
 expect(state.posts).toBe(1);
});
test('unauthenticated creation requires Google sign-in and never dispatches generation',async({page})=>{
 const state=await mocks(page,{auth:true});await page.goto('/#create');await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeVisible();await expect(page.locator('.consumer-create')).toHaveCount(0);expect(state.posts).toBe(0);
 await expect(page.getByRole('textbox')).toHaveCount(0);await page.reload();await expect(page.locator('.consumer-create')).toHaveCount(0);expect(state.posts).toBe(0);
});
test('budget blockage gives a clear reason and never dispatches a provider request',async({page})=>{
 const state=await imageBatch(page,false),form=await details(page);await form.getByLabel('참조사진 추가').setInputFiles({name:'space.png',mimeType:'image/png',buffer:first});await form.getByRole('button',{name:'광고 생성',exact:true}).click();await expect(page.getByText('생성 예산이 부족합니다. 관리자에게 확인해주세요. 추가 결제로 해결되지 않습니다.')).toBeVisible();expect(state.posts).toBe(0);
});

test('photo purpose survives draft reload and travels with the correct uploaded image',async({page},info)=>{
 const state=await imageBatch(page),form=await details(page,false);
 await form.getByLabel('참조사진 추가').setInputFiles([{name:'actual.png',mimeType:'image/png',buffer:first},{name:'design.png',mimeType:'image/png',buffer:second}]);
 await expect(form.locator('.reference-item')).toHaveCount(2);
 await form.getByLabel('2 사진 용도',{exact:true}).selectOption('style');
 await reloadDraft(page);await expect(form.getByLabel('2 사진 용도',{exact:true})).toHaveValue('style');
 await expect(form.getByLabel('1 사진 용도',{exact:true})).toHaveValue('subject');
 await form.locator('[data-order="3"]').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('photo-options.png')});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();await confirmImage(page,state);
 expect(state.body.request.source.purpose).toBe('subject');expect(state.body.request.references[0].purpose).toBe('style');
 expect(state.body.source.sha256).toBe(createHash('sha256').update(first).digest('hex'));
 expect(state.body.references[0].sha256).toBe(createHash('sha256').update(second).digest('hex'));
});

test('photo-backed creative request preserves source and reaches review and download without the retired original selector',async({page})=>{
 const state=await imageBatch(page),form=await details(page,false);
 await form.getByLabel('참조사진 추가').setInputFiles({name:'actual.png',mimeType:'image/png',buffer:first});
 await expect(form.locator('.reference-item')).toHaveCount(1);
 await expect(form.getByRole('button',{name:'실사 그대로 사용',exact:true})).toHaveCount(0);
 await form.getByRole('button',{name:'직접 입력',exact:true}).click();await form.getByRole('textbox',{name:'광고 제목',exact:true}).fill('확정 문구');
 await form.getByRole('combobox',{name:'출력 비율',exact:true}).selectOption('9:16');
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await confirmImage(page,state);
 const result=page.locator('.batch-results');
 await expect(result.getByRole('img',{name:'광고 1 미리보기'})).toBeVisible();expect(state.body.request.mode).toBe('creative');expect(state.body.source.sha256).toBe(createHash('sha256').update(first).digest('hex'));expect(state.body.request.copy.title).toBe('확정 문구');
 await expect(page.locator('.editor-container')).toHaveCount(0);
 const enlarge=result.getByRole('button',{name:'1번 이미지 확대'});
 await enlarge.click();
 const preview=result.getByRole('dialog',{name:'광고 미리보기'});
 await expect(preview.getByRole('img',{name:'광고 미리보기'})).toBeVisible();
 await preview.getByRole('button',{name:'닫기',exact:true}).click();
 expect(state.accepts).toBe(0);
 const download=page.waitForEvent('download');
 await result.getByRole('button',{name:'선택 저장 (1)',exact:true}).click();
 const exported=await download;
 expect(exported.suggestedFilename()).toMatch(/^aiadcast-.*-01\.png$/);
 expect(await sharp((await exported.path())!).metadata()).toMatchObject({width:1080,height:1920});
 expect(state.accepts).toBe(1);expect(state.posts).toBe(1);
 await enlarge.click();
 await preview.getByRole('button',{name:'광고 상세',exact:true}).click();
 await page.getByRole('button',{name:'입력 내용 수정',exact:true}).click();await expect(form.getByRole('button',{name:'실사 그대로 사용',exact:true})).toHaveCount(0);await expect(form.locator('.reference-item')).toHaveCount(1);await expect(form.getByRole('textbox',{name:'광고 설명',exact:true})).toHaveValue('');
});

test('photo size overflow shows a prominent red notice, retains valid previews and sends the attached original bytes',async({page})=>{
 test.setTimeout(60_000);
 const state=await imageBatch(page),form=await details(page,false);
 const front=Buffer.concat([first,Buffer.alloc(6*1024*1024-first.length)]),side=Buffer.concat([second,Buffer.alloc(6*1024*1024-second.length)]);
 await form.getByLabel('참조사진 추가').setInputFiles([{name:'front-6MB.png',mimeType:'image/png',buffer:front},{name:'side-6MB.png',mimeType:'image/png',buffer:side}]);
 const warning=form.locator('.reference-import-error'),title=warning.locator('.reference-error-title');
 await expect(warning).toBeVisible();await expect(title).toContainText('참조사진 전체 용량이 10MB를 초과했습니다.');
 await expect(title).toHaveCSS('color','rgb(185, 28, 28)');await expect(title.locator('strong')).toHaveCSS('font-weight','800');
 expect(await title.evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(20);
 await warning.screenshot({path:test.info().outputPath('photo-size-warning.png')});
 await expect(warning).toContainText('side-6MB.png');await expect(form.locator('.reference-item')).toHaveCount(1);await expect(form.locator('.reference-heading')).toContainText('1 / 10');
 await expect(form.locator('.reference-file-info')).toContainText('6.0 / 10MB');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();await confirmImage(page,state,20_000);
 expect(state.posts).toBe(1);expect(state.body.source.sha256).toBe(createHash('sha256').update(front).digest('hex'));expect(state.body.references).toHaveLength(0);
 expect(Buffer.from(state.body.source.data.split(',')[1],'base64').equals(front)).toBe(true);
});
test('when no photo fits, submitting repeats the red size reason and returns focus to attachments',async({page})=>{
 const state=await mocks(page),form=await details(page,false);
 await form.getByLabel('참조사진 추가').setInputFiles({name:'too-large.png',mimeType:'image/png',buffer:Buffer.alloc(10*1024*1024+1)});
 await expect(form.locator('.reference-import-error')).toContainText('10MB를 초과');await expect(form.locator('.reference-item')).toHaveCount(0);
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await expect(form.locator('.photo-upload-error')).toContainText('10MB를 초과');await expect(form.locator('.photo-upload-error')).toHaveCSS('color','rgb(185, 28, 28)');
 await expect(form.locator('[data-order="3"]')).toBeFocused();expect(state.posts).toBe(0);
});

// Reload without a timer or storage polling: the last visible photo edit must survive.
test('large photo drafts retain original bytes through immediate role changes and reloads',async({page})=>{
 test.setTimeout(60_000);
 const state=await imageBatch(page),form=await details(page,false);
 const large=Buffer.concat([first,Buffer.alloc(4*1024*1024-first.length)]);
 await form.getByLabel('참조사진 추가').setInputFiles([{name:'large.png',mimeType:'image/png',buffer:large},{name:'design.png',mimeType:'image/png',buffer:second}]);
 await expect(form.locator('.reference-item')).toHaveCount(2);
 for(const purpose of ['style','subject','style']){
  await form.getByLabel('2 사진 용도',{exact:true}).selectOption(purpose);
  await reloadDraft(page);await expect(form.getByLabel('2 사진 용도',{exact:true})).toHaveValue(purpose);
  await expect(form.locator('.reference-item img')).toHaveCount(2);
 }
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();await confirmImage(page,state,20_000);
 expect(state.posts).toBe(1);expect(Buffer.from(state.body.source.data.split(',')[1],'base64')).toEqual(large);
 expect(state.body.request.references[0].purpose).toBe('style');expect(state.body.references[0].sha256).toBe(createHash('sha256').update(second).digest('hex'));
});

test('draft storage failure stays visible and protects unsaved input until a successful retry',async({page})=>{
 await mocks(page);const form=await details(page);
 await waitForSavedDraft(page);
 await page.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  (window as any).failDraft=true;
  IDBObjectStore.prototype.put=function(...args:Parameters<IDBObjectStore['put']>){if(this.name==='drafts'&&(window as any).failDraft)throw new DOMException('Full','QuotaExceededError');return put.apply(this,args);};
 });
 await form.getByLabel('서비스명',{exact:true}).fill('저장 실패 시 지킬 이름');
 await expect(page.getByRole('alert')).toContainText('기기에 보관하지 못했습니다');
 expect(await page.evaluate(()=>{const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented;})).toBe(true);
 await page.evaluate(()=>{(window as any).failDraft=false;});
 await form.getByRole('textbox',{name:'상세설명',exact:true}).fill('저장 공간 복구 후 다시 저장');
 await waitForSavedDraft(page);
 await expect(page.getByRole('alert')).toHaveCount(0);
 await reloadDraft(page);await expect(form.getByLabel('서비스명',{exact:true})).toHaveValue('저장 실패 시 지킬 이름');
 await expect(form.getByRole('textbox',{name:'상세설명',exact:true})).toHaveValue('저장 공간 복구 후 다시 저장');
});

test('server-confirmed administrator at zero credits can review and save without a credit charge',async({page})=>{
 const state=await imageBatch(page,true,true),form=await details(page);
 await form.getByLabel('참조사진 추가').setInputFiles({name:'space.png',mimeType:'image/png',buffer:first});
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'광고 생성 확인'});
 await expect(dialog.locator('dd')).toHaveText(['0','0','0']);
 await expect(dialog).toContainText('관리자 테스트 · 차감 없음');
 expect(state.posts).toBe(0);
 await dialog.getByRole('button',{name:'확인',exact:true}).click();
 const result=page.locator('.batch-results');
 await expect(result.getByRole('img',{name:'광고 1 미리보기'})).toBeVisible();
 await expect(result).not.toContainText('API 비용');
 expect(state.accepts).toBe(0);
 const download=page.waitForEvent('download');
 await result.getByRole('button',{name:'선택 저장 (1)',exact:true}).click();
 expect((await download).suggestedFilename()).toMatch(/\.png$/i);
 expect(state.posts).toBe(1);expect(state.accepts).toBe(1);expect(state.job.creditCost).toBe(0);
 expect(state.body.batch.quote.creditsUsed).toBe(0);expect(state.recommendationRequests).toBe(0);
});
test('budget-blocked administrator gets concise guidance without operating figures or generation',async({page},info)=>{
 const state=await mocks(page,{admin:true,enabled:false});let writes=0,statusReads=0;
 const figures={limitMicros:500000,spentMicros:50000,heldMicros:200000};
 await page.route('**/api/status',route=>{statusReads++;return route.fulfill({json:{mode:'invite-beta',commercialReady:false,generation:{enabled:false,batchVersion:1,reason:'BUDGET_NOT_AVAILABLE',model:'fixture',perRequestReservationUsd:.5},wallet:{available:0,reserved:0,unlimited:true,kind:'admin-test-unlimited'},budget:figures}});});
 page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.startsWith('/api/'))writes++;});
 const explanation='생성 예산이 부족합니다. 관리자에게 확인해주세요. 추가 결제로 해결되지 않습니다.';
 const form=await details(page);await form.getByLabel('참조사진 추가').setInputFiles({name:'space.png',mimeType:'image/png',buffer:first});await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await expect(form.getByRole('alert')).toHaveText(explanation);
 await expect(page.getByRole('dialog',{name:'광고 생성 확인'})).toHaveCount(0);
 expect(state.posts).toBe(0);expect(writes).toBe(0);
 // A historical result workspace still exposes the read-only status action and admin link.
 const draft=starterProject('lodging');draft.productName='숲속 숙소';draft.productProfile.material='숲 전망의 객실';
 await restoreOwnedWorkspace(page,prepareCampaign(draft),'admin-budget-test','studio');
 const panel=page.locator('.generation-panel');
 await expect(panel.getByText(explanation,{exact:true})).toBeVisible();
 await expect(panel.getByRole('note',{name:'이 계정의 생성 예산'})).toHaveCount(0);
 await expect(panel.getByRole('link',{name:'관리자 설정 확인'})).toHaveAttribute('href','#admin');
 await expect(panel).not.toContainText('관리자에게 한도 확인을 요청해주세요.');
 const previous=statusReads;
 await panel.getByRole('button',{name:'상태만 다시 확인',exact:true}).click();await expect.poll(()=>statusReads).toBeGreaterThan(previous);
 await expect(panel.getByText(explanation,{exact:true})).toBeVisible();
 await expect(panel.locator('.admin-budget-details')).toHaveCount(0);
 await expect(panel).not.toContainText(/500000|50000|200000|\$0\.50/);
 expect(state.posts).toBe(0);expect(writes).toBe(0);
 await page.setViewportSize({width:390,height:844});await panel.screenshot({path:info.outputPath('admin-budget-mobile-mock.png')});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test('five credits require explicit confirmation and saving the approved original twice never charges again',async({page})=>{
 const state=await imageBatch(page),form=await details(page);
 await form.getByLabel('참조사진 추가').setInputFiles({name:'space.png',mimeType:'image/png',buffer:first});
 const generate=form.getByRole('button',{name:'광고 생성',exact:true});
 await generate.click();
 const consent=page.getByRole('dialog',{name:'광고 생성 확인'});
 await expect(consent.locator('dd')).toHaveText(['30','5','25']);
 await consent.getByRole('button',{name:'취소',exact:true}).click();
 expect(state.posts).toBe(0);
 await generate.click();
 await confirmImage(page,state);
 expect(state.body.batch.quote.creditsUsed).toBe(5);
 expect(state.accepts).toBe(0);
 const save=page.getByRole('button',{name:'선택 저장 (1)',exact:true});
 for(let attempt=0;attempt<2;attempt++){
  const downloaded=page.waitForEvent('download');
  await save.click();
  expect((await downloaded).suggestedFilename()).toMatch(/\.png$/i);
  await expect(page.getByText('저장한 광고에서 다시 열 수 있습니다.',{exact:true})).toBeVisible();
  expect(state.accepts).toBe(1);
  expect(state.posts).toBe(1);
 }
 await page.goto('/?lang=ko#credits');
 await expect(page.locator('.credit-summary dd')).toHaveText('25 크레딧');
 expect(state.recommendationRequests).toBe(0);
});

test('English photo creation reviews and saves a complete ad without duplicate requests',async({page})=>{
 const state=await imageBatch(page);
 await page.goto('/?lang=en#create');
 const form=page.locator('.consumer-create');
 await selectCreationIndustry(form,'lodging');
 await form.getByRole('textbox',{name:'Service name',exact:true}).fill('Forest stay');
 await form.getByRole('textbox',{name:'Description',exact:true}).fill('Quiet rooms surrounded by trees');
 await form.getByRole('combobox',{name:'Output ratio',exact:true}).selectOption('9:16');
 await form.getByRole('combobox',{name:'Ad copy language',exact:true}).selectOption('en');
 await form.locator('input[type=file]').first().setInputFiles({name:'room.png',mimeType:'image/png',buffer:first});
 await expect(form.locator('.reference-item img')).toBeVisible();
 await form.getByRole('button',{name:'Generate ad',exact:true}).click();
 await confirmImage(page,state);
 expect(state.body.request.output).toMatchObject({locale:'en',format:'9:16',showDimensions:false});
 expect(state.body.source.sha256).toBe(createHash('sha256').update(first).digest('hex'));
 const result=page.locator('.batch-results');
 await result.getByRole('button',{name:'Enlarge image 1',exact:true}).click();
 const preview=result.getByRole('dialog',{name:'Ad preview'});
 await expect(preview.getByRole('img',{name:'Ad preview'})).toBeVisible();
 await preview.getByRole('button',{name:'Close',exact:true}).click();
 expect(state.accepts).toBe(0);
 const download=page.waitForEvent('download');
 await result.getByRole('button',{name:'Save selected (1)',exact:true}).click();
 const path=await (await download).path();
 expect(await sharp(path!).metadata()).toMatchObject({format:'png',width:1080,height:1920});
 expect(state.job.state).toBe('accepted');
 expect(state.accepts).toBe(1);
 expect(state.posts).toBe(1);
});

async function editBatchInputs(page:Page){
 const result=page.locator('.batch-results');
 await expect(result.locator('.batch-grid img')).toBeVisible();
 // The unaccepted review remains intact; navigate back to the saved input form.
 const back=page.getByRole('button',{name:'뒤로',exact:true});await expect(back).toBeEnabled();
 await back.click();
 await expect(page).toHaveURL(/#create$/);
 const form=page.locator('.consumer-create');
 await expect(form.locator('.reference-item')).toHaveCount(1);
 await expect(form.getByRole('textbox',{name:'상세설명',exact:true})).toHaveValue(/19,800원/);
 return form;
}
async function submitEditedQuote(page:Page,state:Awaited<ReturnType<typeof imageBatch>>,admin:boolean,previous:number,double=false){
 const dialog=page.getByRole('dialog',{name:'광고 생성 확인',exact:true});
 const amount=admin?['0','0','0']:[String(30-5*previous),'5',String(25-5*previous)];
 await expect(dialog.locator('dd')).toHaveText(amount);expect(state.posts).toBe(previous);
 const confirm=dialog.getByRole('button',{name:'확인',exact:true});
 if(double)await confirm.evaluate((b:HTMLButtonElement)=>{b.click();b.click();});
 else await confirm.click();
 await expect(page.locator('.batch-grid img')).toBeVisible();
 expect(state.posts).toBe(previous+1);
}
for(const admin of [true,false])test(`edited unaccepted result generates a fresh request for ${admin?'admin':'member'}`,async({page})=>{
 const state=await imageBatch(page,true,admin),form=await details(page,false);
 await form.getByLabel('참조사진 추가').setInputFiles({name:'actual.png',mimeType:'image/png',buffer:first});
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await submitEditedQuote(page,state,admin,0);
 const firstBody=structuredClone(state.body),firstJob=structuredClone(state.job);
 await editBatchInputs(page);
 await form.getByRole('textbox',{name:'상세설명',exact:true}).fill('수정한 상품 정보, 20개 29,800원');
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await submitEditedQuote(page,state,admin,1);
 expect(state.body.requestId).not.toBe(firstBody.requestId);expect(state.body.source).toEqual(firstBody.source);
 expect(state.body.request.output.compositionKey).not.toBe(firstBody.request.output.compositionKey);
 expect(state.jobs).toHaveLength(2);expect(state.jobs[0]).toEqual(firstJob);expect(state.jobs[1].id).not.toBe(firstJob.id);expect(state.accepts).toBe(0);
});

async function legacyConsumer(page:Page,admin:boolean,uncertain=false){
 const state=await mocks(page,{admin,uncertain});
 const owner=admin?'admin-budget-test':'consumer-user-123';
 const draft=starterProject('boxes');draft.name='이전 상품 광고';draft.productName='상자';
 draft.productProfile.material='크라프트 상자, 10개 19,800원';
 draft.product={name:'actual.png',data:'data:image/png;base64,'+first.toString('base64'),sha256:createHash('sha256').update(first).digest('hex'),width:340,height:250};
 const project=prepareCampaign(draft);
 await restoreOwnedWorkspace(page,project,owner,'studio');
 const start=page.locator('.generation-panel .generate-button');await expect(start).toBeEnabled();await start.click();
 await expect.poll(()=>state.posts).toBe(1);
 return {state,owner,project};
}
async function editLegacyFacts(page:Page,replacement?:string){
 await page.evaluate(()=>{location.hash='editor';});
 const editor=page.locator('.editor-container');
 await editor.locator('.editor-details > summary').click();
 const facts=editor.getByRole('textbox',{name:'상품 상세설명',exact:true});
 await expect(facts).toBeEditable();
 if(replacement)await facts.fill(replacement);
 return editor;
}
for(const prior of ['ready','running','uncertain'])test(`legacy edit resubmission does not duplicate ${prior==='ready'?'unchanged ready':prior} work`,async({page})=>{
 const {state}=await legacyConsumer(page,true);
 await expect(page.locator('.generation-ad-preview')).toBeVisible();
 const original=state.job.id;
 state.job.state=prior;
 const editor=await editLegacyFacts(page,prior==='ready'?undefined:'수정한 요청');
 const panel=editor.locator('.generation-panel');
 const status=prior==='ready'?'결과를 확인해주세요':prior==='running'?'시안 제작 중':'결과 미확인 · 이용권 변동 없음';
 await expect(panel.getByText(status,{exact:true})).toBeVisible();
 await expect(panel.locator('.generate-button')).toBeDisabled();
 await panel.locator('.generate-button').evaluate((button:HTMLButtonElement)=>button.click());
 if(prior==='ready')await expect(panel.locator('.generation-ad-preview')).toBeVisible();
 else await expect(panel.locator('.generation-ad-preview')).toHaveCount(0);
 expect(state.job.id).toBe(original);expect(state.posts).toBe(1);expect(state.accepts).toBe(0);
});

test('edited delivered credit result requires new charge consent and coalesces duplicate clicks',async({page})=>{
 const state=await imageBatch(page),form=await details(page,false);
 await form.getByLabel('참조사진 추가').setInputFiles({name:'actual.png',mimeType:'image/png',buffer:first});
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await submitEditedQuote(page,state,false,0);
 const original=structuredClone(state.job);
 await editBatchInputs(page);
 await form.getByRole('textbox',{name:'상세설명',exact:true}).fill('수정한 광고 내용');
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'광고 생성 확인'}).locator('dd')).toHaveText(['25','5','20']);
 expect(state.posts).toBe(1);
 await submitEditedQuote(page,state,false,1,true);
 expect(state.jobs[0]).toEqual(original);expect(state.accepts).toBe(0);
 expect(state.body.batch.quote.creditsUsed).toBe(5);
});

for(const adLocale of ['ko','en'] as const)for(const ui of ['ko','en'] as const)test(`result analysis UI ${ui} with ad ${adLocale} is collapsed, localized and read-only`,async({page})=>{
 const state=await mocks(page);
 const draft=starterProject('fashion');draft.locale=adLocale;draft.productName='ACME Hoodie';draft.productProfile.material='Premium cotton clothing';
 draft.product={name:'shirt.png',data:'data:image/png;base64,'+first.toString('base64'),sha256:createHash('sha256').update(first).digest('hex'),width:340,height:250};
 // Publishing moved to the editor; its guide can be checked without approving or charging for the preview.
 await restoreOwnedWorkspace(page,prepareCampaign(draft),'consumer-user-123','editor');
 const editor=page.locator('.editor-container');
 await editor.locator('.editor-details > summary').click();
 const start=editor.locator('.generation-panel .generate-button');await expect(start).toBeEnabled();await start.click();
 await expect(editor.locator('.generation-ad-preview')).toBeVisible();
 const stored=JSON.stringify(state.job.marketingPlan);
 expect(state.job.marketingPlan.input.locale).toBe(adLocale);
 await editor.getByRole('combobox',{name:'앱 언어',exact:true}).selectOption(ui);
 await editor.getByRole('button',{name:ui==='ko'?'게시글과 활용 방법 보기':'View post copy and publishing tips',exact:true}).click();
 const analysis=editor.locator('#publishing-tools .marketing-analysis');
 await expect(analysis.locator(':scope > summary')).toHaveText(ui==='ko'?'활용 가이드':'Usage guide');
 await expect(analysis).not.toHaveAttribute('open','');await expect(analysis.locator('.marketing-summary')).toBeHidden();
 if(adLocale===ui){for(const width of [320,768]){await page.setViewportSize({width,height:900});await analysis.scrollIntoViewIfNeeded();await page.screenshot({path:test.info().outputPath(`result-${ui}-${width}.png`),fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}}
 await analysis.locator(':scope > summary').click();
 await expect(analysis.locator('.marketing-channels li')).toHaveCount(3);
 await expect(analysis.locator('.marketing-evidence')).toHaveCount(0);
 await expect(analysis).toContainText(ui==='ko'?'AI 이미지 분석이나 검색량 검증 결과는 아닙니다':'not AI image analysis or verified search volumes');
 const phrases=analysis.locator('.marketing-keywords li');
 await expect(phrases).toHaveText(adLocale==='ko'
  ?['ACME Hoodie','후드티','후드 상의','후드 스웨트셔츠','캐주얼 후드티','후드 의류']
  :['ACME Hoodie','hoodie','hooded top','hooded sweatshirt','casual hoodie','hooded clothing']);
 expect(state.posts).toBe(1);expect(JSON.stringify(state.job.marketingPlan)).toBe(stored);expect(state.accepts).toBe(0);expect(state.recommendationRequests).toBe(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const language of ['ko','en'] as const)test(`photo guidance and visible creative request preserve separate facts (${language})`,async({page})=>{
 const state=await imageBatch(page);await page.goto('/?lang='+language+'#create');
 const form=page.locator('.consumer-create'),ko=language==='ko';await selectCreationIndustry(form,'boxes');
 const description=form.getByRole('textbox',{name:ko?'상세설명':'Description',exact:true}),note=form.getByRole('textbox',{name:ko?'추가 요청':'Additional requests',exact:true});
 await expect(note).toBeVisible();await expect(note).toBeEditable();expect(await note.evaluate(el=>!!el.closest('details'))).toBe(false);
 expect(await description.evaluate(el=>el.closest('label')?.nextElementSibling?.contains(document.querySelector('[data-order="5"] textarea[maxlength="600"]')))).toBe(true);
 await description.fill('Cotton hoodie, navy');await note.fill('Warm studio lighting');
 for(const width of [320,390,768]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
 await page.setViewportSize({width:test.info().project.name==='mobile'?390:1440,height:900});await note.evaluate(el=>el.scrollIntoView({block:'center'}));await page.screenshot({path:`/tmp/uncertain-form-${language}-${test.info().project.name}.png`});
 await expect(form.locator('.photo-usage')).toHaveText(ko?'실제 상품 사진을 한 장 이상 첨부해주세요.':'Add at least one photo of the actual product.');
 await expect(form.locator('.reference-file-info')).toContainText('10MB');
 await form.getByLabel(ko?'상품명':'Product name',{exact:true}).fill('Hoodie');await form.getByLabel(ko?'참조사진 추가':'Add reference photos').setInputFiles({name:'product.png',mimeType:'image/png',buffer:first});
 await form.getByRole('button',{name:ko?'광고 생성':'Generate ad',exact:true}).click();await confirmImage(page,state);
 expect(state.body.request.creativeDirection.additionalInstructions).toBe('Warm studio lighting');expect(JSON.stringify(state.body.request.attributes)).toContain('Cotton hoodie, navy');
 const result=page.locator('.batch-results');
 await result.getByRole('button',{name:ko?'1번 이미지 확대':'Enlarge image 1',exact:true}).click();
 const preview=result.getByRole('dialog',{name:ko?'광고 미리보기':'Ad preview'});
 await preview.getByRole('button',{name:ko?'광고 상세':'Ad details',exact:true}).click();
 await expect(page.locator('.generation-ad-preview')).toBeVisible();
 const navigation=page.locator('nav:visible').getByRole('link',{name:ko?'내 프로젝트':'My projects',exact:true}).first();
 await navigation.click();
 const leave=page.getByRole('dialog',{name:ko?'미확정 시안 나가기':'Leave unaccepted preview'});
 await leave.getByRole('button',{name:ko?'저장하지 않고 나가기':'Leave without saving',exact:true}).click();
 await expect(page).toHaveURL(/#projects$/);
 await page.goto('/#create');
 await expect(description).toHaveValue('Cotton hoodie, navy');await expect(note).toHaveValue('Warm studio lighting');
 expect(state.accepts).toBe(0);expect(state.posts).toBe(1);
});
for(const admin of [false,true])test(`persisted uncertain result never redispatches after edit or reload (${admin?'admin':'member'})`,async({page})=>{
 const {state,project,owner}=await legacyConsumer(page,admin,true);
 const message=admin?'결과 미확인 · 이용권 변동 없음':'결과 미확인 · 이용권 복원';
 await expect(page.getByText(message,{exact:true})).toBeVisible();
 await expect(page.locator('.generate-button')).toHaveCount(0);
 await expect(page.locator('.generation-ad-preview')).toHaveCount(0);expect(state.posts).toBe(1);
 const original=state.body.requestId;
 await reloadDraft(page);
 await expect(page.getByText(message,{exact:true})).toBeVisible();
 const editor=await editLegacyFacts(page,'Changed product facts');
 await expect(editor.getByText(message,{exact:true})).toBeVisible();
 await expect(editor.locator('.generate-button')).toBeDisabled();
 await editor.locator('.generate-button').evaluate((button:HTMLButtonElement)=>button.click());
 await page.evaluate(()=>{location.hash='studio';});
 await expect(page.getByText(message,{exact:true})).toBeVisible();
 const saved=await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem(owner+':aiadcast.pending-generation.'+id)!),{owner,id:project.id});
 expect(saved.requestId).toBe(original);expect(saved.jobId).toBe(state.job.id);
 expect(state.posts).toBe(1);expect(state.accepts).toBe(0);
});

for(const language of ['ko','en'] as const)test(`storage preflight rejection is explicit and does not leave an uncertain request (${language})`,async({page})=>{
 await imageBatch(page);
 await page.route('**/api/ad-batches/*',r=>r.fulfill({status:404,json:{error:{code:'BATCH_NOT_FOUND'}}}));
 let posts=0;await page.route('**/api/generations',route=>{if(route.request().method()!=='POST')return route.fallback();posts++;return route.fulfill({status:413,contentType:'application/json',body:JSON.stringify({error:{code:'STORAGE_CAPACITY_UNAVAILABLE'}})});});
 await page.goto('/?lang='+language+'#create');const ko=language==='ko',form=page.locator('.consumer-create');
 await selectCreationIndustry(form,'boxes');await form.getByLabel(ko?'상품명':'Product name',{exact:true}).fill('Hoodie');
 await form.getByRole('textbox',{name:ko?'상세설명':'Description',exact:true}).fill('Cotton hoodie');
 await form.getByLabel(ko?'참조사진 추가':'Add reference photos').setInputFiles({name:'product.png',mimeType:'image/png',buffer:first});
 await form.getByRole('button',{name:ko?'광고 생성':'Generate ad',exact:true}).click();
 const quote=page.getByRole('dialog',{name:ko?'광고 생성 확인':'Confirm generation'});await expect(quote.locator('dd')).toHaveText(['30','5','25']);expect(posts).toBe(0);
 await quote.getByRole('button',{name:ko?'확인':'Confirm',exact:true}).click();
 await expect(form.getByRole('alert')).toHaveText(ko?'이미지를 저장할 서버 공간이 부족합니다. 관리자에게 문의해주세요.':'Server storage is full. Contact your administrator.');
 expect(posts).toBe(1);expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('pending-generation.')))).toEqual([]);
 await expect(page.locator('.generation-ad-preview')).toHaveCount(0);
 await expect(page).toHaveURL(/#create$/);await page.reload();
 await expect(form.getByRole('textbox',{name:ko?'상세설명':'Description',exact:true})).toHaveValue('Cotton hoodie');await expect(form.locator('.reference-item')).toHaveCount(1);expect(posts).toBe(1);
});
