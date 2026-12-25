import {test,expect,type Page} from '@playwright/test';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {protectedScreen,mockSession} from './helpers/authenticated-session';

const owner='precision-recovery-deadline';
const requestId='previous-precision-request',projectId='previous-precision-project';
const quote={unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'};
async function setup(page:Page,mode:'fresh'|'missing'|'timeout'|'conflict'|'finished'|'ready'){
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
 await page.route('**/api/generations/'+jobId,r=>r.fulfill({json:{job:mode==='ready'?recovered:historyJob}}));
 await page.route('**/api/selective-edits/upload',async r=>{
  posts++;const body=r.request().postDataJSON();
  expect(body.requestId).toBe(requestId);expect(body.projectId).toBe(projectId);
  expect(body.sourceHash).toBe(hash);expect(body.creditQuote.amount).toBe(5);
  expect(body.prompt).toBe('가격을 139,000원으로 변경');
  if(mode==='conflict'){found=true;await r.fulfill({status:409,json:{error:{code:'IDEMPOTENCY_CONFLICT'}}});return;}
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
  await page.clock.runFor(21_000);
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
 const check=s.dialog.getByRole('button',{name:'결과 확인',exact:true});
 await expect(check).toBeEnabled();
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),s.key)).toEqual(s.pending);
 await check.click();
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

test('a held mobile headline correction keeps the instruction and accepts a fresh manual retry',async({page})=>{
 const s=await setup(page,'fresh');
 const prompt='"몰입감을 국대화한"-> "몰입감을 극대화한"으로 수정해주세요. 나머지는 모두 그대로 유지해주세요.';
 const ids:string[]=[];
 await page.route('**/api/selective-edits/upload',async route=>{
  const data=route.request().postDataJSON();
  expect(data.prompt).toBe(prompt);
  ids.push(data.requestId);
  const sourceId='upload-'+s.hash;
  const job={id:'held-copy-'+ids.length,projectId:data.projectId,requestId:data.requestId,state:'failed',
   artifact:null,artifactId:null,errorCode:'EDIT_POSE_QUALITY_FAILED',
   selectiveEdit:{sourceHash:s.hash,sourceProjectId:sourceId,sourceJobId:sourceId},
   editReview:{version:1,failedChecks:['requestedChangesApplied'],preview:s.originalData}};
  await route.fulfill({status:202,json:{job}});
 });
 const button=s.dialog.getByRole('button',{name:'수정하기 · 5 크레딧'});
 const field=s.dialog.getByRole('textbox');
 await field.fill(prompt);
 page.on('dialog',d=>d.accept());
 await button.click();
 await expect(s.dialog.getByText('검수에서 보류된 시안',{exact:true})).toBeVisible();
 await expect(field).toHaveValue(prompt);await expect(button).toBeEnabled();
 expect(await page.evaluate(key=>localStorage.getItem(key),s.key)).toBeNull();
 await button.click();
 await expect.poll(()=>ids.length).toBe(2);
 expect(ids[0]).not.toBe(ids[1]);
});

test('a closed editor comes back with one arrow or one tap, without choosing the photo again',async({page})=>{
 const s=await setup(page,'ready'),compare=s.dialog.getByLabel('원본과 수정본 비교'),nav=page.getByRole('navigation',{name:'화면 이동'});
 const kept=page.getByRole('list',{name:'하던 정밀 편집'}),forward=nav.getByRole('button',{name:'앞으로',exact:true});
 await expect(compare).toBeVisible();
 // 휴대폰 뒤로 가기는 창만 닫고, 앞으로 가기가 결과를 다시 연다.
 await page.evaluate(()=>window.dispatchEvent(new Event('aiadcast-native-back',{cancelable:true})));await expect(s.dialog).toHaveCount(0);
 await expect(page).toHaveURL(/#projects$/);await expect(kept.getByRole('listitem')).toHaveCount(1);if(process.env.MOTION_SHOTS)await page.screenshot({path:process.env.MOTION_SHOTS+'/kept.png'});
 await expect(forward).toBeEnabled();await forward.click();await expect(compare).toBeVisible();
 await s.dialog.getByRole('button',{name:'닫기'}).click();
 // 다른 화면에 갔다 와도, 앱을 다시 열어도 사진을 다시 고르지 않는다.
 await page.locator('nav').getByRole('link',{name:'이용권 안내',exact:true}).last().click();await expect(kept).toHaveCount(0);
 await nav.getByRole('button',{name:'뒤로',exact:true}).click();await kept.getByRole('button',{name:'결과 보기'}).click();await expect(compare).toBeVisible();
 await page.reload();await kept.getByRole('button',{name:'결과 보기'}).click();await expect(compare).toBeVisible();
 await expect(s.dialog.getByAltText('수정 결과',{exact:true})).toHaveAttribute('src',s.editedData);
 expect(s.posts()).toBe(0);
});

test('a JPEG from the gallery is kept as the exact picture that was ordered',async({page})=>{
 await setup(page,'fresh');const dialog=page.getByRole('dialog',{name:'정밀 편집'});await dialog.getByRole('button',{name:'닫기'}).click();
 let sent='',requested='';
 await page.route('**/api/selective-edits/upload',r=>{const b=r.request().postDataJSON();sent=b.sourceHash;requested=b.requestId;return r.fulfill({status:202,json:{job:{id:'jpeg-job',requestId:b.requestId,projectId:b.projectId,state:'running',artifact:null,artifactId:null,selectiveEdit:{sourceHash:b.sourceHash,sourceProjectId:b.sourceJobId,sourceJobId:b.sourceJobId}}}});});
 const jpeg=await sharp({create:{width:120,height:150,channels:3,background:'#b0643c'}}).composite([{input:Buffer.from('<svg width="120" height="150"><circle cx="50" cy="60" r="33" fill="teal"/></svg>')}]).jpeg().toBuffer();
 await page.getByLabel('편집할 사진 또는 백업 파일').setInputFiles({name:'phone.jpg',mimeType:'image/jpeg',buffer:jpeg});
 await dialog.getByRole('textbox').fill('배경을 밝게 바꿔 주세요');page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:/^수정하기/}).click();
 await expect(dialog.getByText('수정 시안 생성 중',{exact:true})).toBeVisible();await dialog.getByRole('button',{name:'닫기'}).click();
 const row=page.getByRole('list',{name:'하던 정밀 편집'}).getByRole('listitem');await expect(row).toHaveCount(1);await expect(row).toContainText('phone');
 await row.getByRole('button',{name:'결과 보기'}).click();await expect(dialog.getByAltText('원본 광고')).toBeVisible();
 expect(requested).not.toBe('');expect(await page.evaluate(hash=>localStorage.getItem('precision-recovery-deadline:selective-edit:upload-'+hash),sent)).toContain(requested);
});
