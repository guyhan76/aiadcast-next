import {test,expect,type Page} from '@playwright/test';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {protectedScreen,mockSession} from './helpers/authenticated-session';

const owner='precision-recovery-deadline';
const requestId='previous-precision-request',projectId='previous-precision-project';
const quote={unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'};
async function setup(page:Page,mode:'fresh'|'missing'|'timeout'|'conflict'|'finished'|'ready'|'expired'|'refused'|'lost'){
 const png=await sharp({create:{width:96,height:64,channels:4,background:'#537bac'}}).png().toBuffer();
 const hash=createHash('sha256').update(png).digest('hex'),sourceId='upload-'+hash;
 const key=owner+':selective-edit:'+sourceId,jobId='previous-precision-job';
 const pending={requestId,projectId,sourceHash:hash,...(mode==='finished'?{jobId}:{})};
 await protectedScreen(page,mockSession(owner));
 await page.addInitScript(({key,pending,mode})=>{
  localStorage.setItem('aiadcast.ui-language','ko');
  if(mode!=='fresh'&&!sessionStorage.getItem('precision-recovery-fixture-seeded')){
   localStorage.setItem(key,JSON.stringify(pending));
   sessionStorage.setItem('precision-recovery-fixture-seeded','1');
  }
 },{key,pending,mode});
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,selectiveEdit:true,selectiveEditProofVersion:1,creditQuote:quote},wallet:{available:0,reserved:0,credits:{available:30,reserved:0}},budget:{limitMicros:1000000}}}));
 let reads=0,posts=0,hold=mode==='timeout',found=mode==='finished'||mode==='ready';
 let release:()=>void=()=>{};
 const gate=new Promise<void>(r=>release=r);
 const historyJob={id:jobId,requestId,projectId,state:'failed',artifact:null,artifactId:null,errorCode:'EDIT_NOT_DELIVERED',selectiveEdit:{sourceHash:hash,sourceProjectId:sourceId,sourceJobId:sourceId}};
 await page.route('**/api/selective-edits/requests/*',async r=>{
  reads++;expect(new URL(r.request().url()).pathname.endsWith(requestId)).toBe(true);
  expect(new URL(r.request().url()).searchParams.get('sourceJobId')).toBe(sourceId);
  if(hold)await gate;
  await r.fulfill({json:found?{state:'found',jobId,projectId}:{state:'not-recorded',jobId:null}}).catch(()=>{});
 });
 const edited=await sharp({create:{width:96,height:64,channels:4,background:'#467734'}}).png().toBuffer();
 const resultHash=createHash('sha256').update(edited).digest('hex'),maskHash='a'.repeat(64);
 const recovered={...historyJob,state:'ready',errorCode:null,mode:'creative',model:'fixture',createdAt:new Date().toISOString(),artifactId:resultHash,
  artifact:{id:resultHash,sha256:resultHash,width:96,height:64,dataUrl:'data:image/png;base64,'+edited.toString('base64'),role:'creative'},
  selectiveEdit:{...historyJob.selectiveEdit,maskHash},
  preservation:{version:1,sourceHash:hash,maskHash,resultHash,width:96,height:64,selectedPixels:6144,changedSelectedPixels:6144,changedOutsidePixels:0,bounds:{x:0,y:0,width:96,height:64},semanticQuality:'not-assessed'}};
 await page.route('**/api/generations/'+jobId,r=>r.fulfill({json:{job:mode==='ready'||mode==='lost'?recovered:historyJob}}));
 await page.route('**/api/selective-edits/upload',async r=>{
  posts++;const body=r.request().postDataJSON();
  expect(body.requestId).toBe(requestId);expect(body.projectId).toBe(projectId);
  expect(body.sourceHash).toBe(hash);expect(body.creditQuote.amount).toBe(5);
  expect(body.prompt).toBe('가격을 139,000원으로 변경');
  if(mode==='conflict'){found=true;await r.fulfill({status:409,json:{error:{code:'IDEMPOTENCY_CONFLICT'}}});return;}
  if(mode==='expired'){await r.fulfill({status:410,json:{error:{code:'PROJECT_EXPIRED'}}});return;}
  if(mode==='refused'){await r.fulfill({status:413,json:{error:{code:'STORAGE_CAPACITY_UNAVAILABLE'}}});return;}
  if(mode==='lost'){found=true;await r.abort('failed');return;}
  await r.fulfill({status:202,json:{job:{...historyJob,state:'running',errorCode:null}}});
 });
 if(mode==='timeout')await page.clock.install();
 await page.goto('/#projects');
 await page.getByLabel('편집할 사진 또는 백업 파일').setInputFiles({name:'ad.png',mimeType:'image/png',buffer:png});
 const dialog=page.getByRole('dialog',{name:'정밀 편집'});
 if(mode==='ready')await expect(dialog.getByLabel('원본과 수정본 비교')).toBeVisible();else await expect(dialog.getByAltText('원본 광고')).toBeVisible();
 return {dialog,key,pending,hash,resultHash,originalData:'data:image/png;base64,'+png.toString('base64'),editedData:'data:image/png;base64,'+edited.toString('base64'),reads:()=>reads,posts:()=>posts,release:()=>{hold=false;release();}};
}

test('fresh precision editor opens with blank instructions and no paid request',async({page})=>{
 const s=await setup(page,'fresh');
 await expect(s.dialog.getByRole('textbox')).toHaveValue('');
 await expect(s.dialog.getByRole('button',{name:'수정하기 · 5 크레딧'})).toBeDisabled();
 await s.dialog.getByRole('textbox').fill('가격을 139,000원으로 변경');
 await expect(s.dialog.getByRole('button',{name:'수정하기 · 5 크레딧'})).toBeEnabled();
 expect(s.posts()).toBe(0);expect(s.reads()).toBe(0);
});

test('missing receipt restores instructions and explicit retry reuses the exact request ID',async({page})=>{
 const s=await setup(page,'missing');
 await expect(s.dialog.getByText('이전 접수 기록 없음',{exact:true})).toBeVisible();
 await expect(s.dialog.getByRole('textbox')).toHaveValue('');
 await s.dialog.getByRole('textbox').fill('가격을 139,000원으로 변경');
 const retry=s.dialog.getByRole('button',{name:'수정 다시 요청 · 5 크레딧'});
 await expect(retry).toBeEnabled();
 expect(s.posts()).toBe(0);
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),s.key)).toEqual(s.pending);
 page.once('dialog',d=>{expect(d.message()).toContain('기존 요청 번호');return d.accept();});
 await retry.click();await expect.poll(s.posts).toBe(1);
 await expect(s.dialog.getByText('수정 시안 생성 중',{exact:true})).toBeVisible();
 await expect(s.dialog.getByRole('button',{name:'수정하기 · 5 크레딧'})).toBeDisabled();
});

test('stalled lookup times out, preserves pending record and enables read-only recovery',async({page})=>{
 const s=await setup(page,'timeout');
 try{
  // React StrictMode can abort the initial effect; the existing poll starts
  // its replacement within ten seconds. Move the fake clock, not a real API.
  await page.clock.runFor(11_000);
  await expect.poll(s.reads).toBeGreaterThan(0);
  await page.clock.runFor(46_000);
  const check=s.dialog.getByRole('button',{name:'결과 확인',exact:true});
  await expect(s.dialog.getByText('조회가 지연됐습니다. 결과 확인을 다시 눌러주세요.')).toBeVisible();
  await expect(check).toBeEnabled();await expect(s.dialog.getByRole('textbox')).toBeVisible();
  await s.dialog.getByRole('textbox').fill('가격을 139,000원으로 변경');
  await expect(s.dialog.getByRole('button',{name:'수정하기 · 5 크레딧'})).toBeDisabled();
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),s.key)).toEqual(s.pending);
  expect(s.posts()).toBe(0);
  s.release();await check.click();
  await expect(s.dialog.getByRole('button',{name:'수정 다시 요청 · 5 크레딧'})).toBeEnabled();
  expect(s.posts()).toBe(0);
 }finally{s.release();}
});

test('late admission conflict never clears the pending ID or creates a second request',async({page})=>{
 const s=await setup(page,'conflict');
 await expect(s.dialog.getByText('이전 접수 기록 없음',{exact:true})).toBeVisible();
 await s.dialog.getByRole('textbox').fill('가격을 139,000원으로 변경');
 page.once('dialog',d=>d.accept());
 await s.dialog.getByRole('button',{name:'수정 다시 요청 · 5 크레딧'}).click();
 await expect.poll(s.posts).toBe(1);
 // The failed POST is followed by a read-only lookup, not another POST.
 await expect.poll(s.reads).toBeGreaterThanOrEqual(2);
 await expect(s.dialog.getByText(/수정본을 저장하지 못해 요청이 종료/)).toBeVisible();
 expect(await page.evaluate(key=>localStorage.getItem(key),s.key)).toBeNull();
 await expect(s.dialog.getByRole('button',{name:'수정하기 · 5 크레딧'})).toBeEnabled();
 expect(s.posts()).toBe(1);
});

test('verified terminal edit restores a blank editor without resubmitting',async({page})=>{
 const s=await setup(page,'finished');
 await expect(s.dialog.getByText(/수정본을 저장하지 못해 요청이 종료/)).toBeVisible();
 await expect(s.dialog.getByRole('textbox')).toHaveValue('');
 expect(await page.evaluate(key=>localStorage.getItem(key),s.key)).toBeNull();
 expect(s.posts()).toBe(0);
});

test('recover an existing verified edit and display the original/result comparison without charging again',async({page})=>{
 const s=await setup(page,'ready');
 await expect(s.dialog.getByAltText('원본',{exact:true})).toHaveAttribute('src',s.originalData);
 await expect(s.dialog.getByAltText('수정 결과',{exact:true})).toHaveAttribute('src',s.editedData);
 await expect(s.dialog.getByRole('button',{name:'수정본 저장',exact:true})).toBeEnabled();
 await expect(s.dialog.getByLabel('원본과 수정본 비교')).toBeVisible();
 expect(s.posts()).toBe(0);expect(s.reads()).toBeGreaterThan(0);
 const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),s.key);
 expect(saved.requestId).toBe(s.pending.requestId);expect(saved.sourceHash).toBe(s.hash);
});

test('server-refused replay exposes the actual safe HTTP error and restores same-ID retry',async({page})=>{
 const s=await setup(page,'refused');await expect(s.dialog.getByText('이전 접수 기록 없음',{exact:true})).toBeVisible();
 await s.dialog.getByRole('textbox').fill('가격을 139,000원으로 변경');
 page.once('dialog',d=>d.accept());await s.dialog.getByRole('button',{name:'수정 다시 요청 · 5 크레딧'}).click();
 await expect(s.dialog.getByRole('alert')).toContainText('HTTP 413 · STORAGE_CAPACITY_UNAVAILABLE');
 await expect(s.dialog.getByRole('button',{name:'수정 다시 요청 · 5 크레딧'})).toBeEnabled();
 expect(s.posts()).toBe(1);expect(s.reads()).toBeGreaterThanOrEqual(2);
 const record=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),s.key);
 expect(record.requestId).toBe(s.pending.requestId);expect(record.prompt).toBe('가격을 139,000원으로 변경');
});

test('authoritative expired-request response releases only the retired local receipt',async({page})=>{
 const s=await setup(page,'expired');await expect(s.dialog.getByText('이전 접수 기록 없음',{exact:true})).toBeVisible();
 await s.dialog.getByRole('textbox').fill('가격을 139,000원으로 변경');
 page.once('dialog',d=>d.accept());await s.dialog.getByRole('button',{name:'수정 다시 요청 · 5 크레딧'}).click();
 await expect(s.dialog.getByRole('alert')).toContainText('HTTP 410 · PROJECT_EXPIRED');
 await expect(s.dialog.getByRole('button',{name:'수정하기 · 5 크레딧'})).toBeEnabled();
 expect(await page.evaluate(key=>localStorage.getItem(key),s.key)).toBeNull();expect(s.posts()).toBe(1);
 await expect(s.dialog.getByRole('textbox')).toHaveValue('가격을 139,000원으로 변경');
});

test('lost submission response recovers the already-produced image without another paid request',async({page})=>{
 const s=await setup(page,'lost');await expect(s.dialog.getByText('이전 접수 기록 없음',{exact:true})).toBeVisible();
 await s.dialog.getByRole('textbox').fill('가격을 139,000원으로 변경');
 page.once('dialog',d=>d.accept());await s.dialog.getByRole('button',{name:'수정 다시 요청 · 5 크레딧'}).click();
 await expect(s.dialog.getByAltText('수정 결과',{exact:true})).toHaveAttribute('src',s.editedData);
 await expect(s.dialog.getByRole('button',{name:'수정본 저장',exact:true})).toBeEnabled();expect(s.posts()).toBe(1);
});
