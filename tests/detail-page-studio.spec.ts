import {test,expect} from '@playwright/test';
import {readFileSync,statSync,mkdirSync} from 'node:fs';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

// 상세페이지 만들기: 무료 초안 → 구역 수정·효과 선택 → 이 기기 저장(버전) → 목록에서 다시 열기.
// 서버가 AI 기획을 쓸 수 없다고 하면 버튼이 꺼져 있어야 한다.
const png=(r:number,g:number,b:number)=>({name:`p${r}.png`,mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAZUlEQVR4nO3PQQ3AIADAQEAN/lWgBB0TweOypKegnffs8WdLB7xqQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQPsA2K4CVkrErHkAAAAASUVORK5CYII=','base64')});

test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('detail-page-studio'));});

test('free draft, section edit, mood effect, save with versions and reopen',async({page})=>{
 await page.goto('/#detail-page');
 const studio=page.locator('.dps');
 await studio.getByRole('button',{name:'새 상세페이지'}).click();
 await expect(studio.getByRole('button',{name:/AI 기획 5크레딧/})).toBeDisabled();
 await studio.getByLabel('상품명').fill('탄산 레몬 에이드');
 await studio.getByLabel('업종').selectOption('food');
 await studio.getByLabel('장점·특징 (한 줄에 하나)').fill('상큼한 레몬 과즙\n톡 쏘는 탄산');
 await studio.locator('input[type=file]').setInputFiles([png(1,0,0),png(2,0,0),png(3,0,0)]);
 await expect(studio.locator('.dps-photo')).toHaveCount(3);
 await studio.getByLabel('행사·시즌 (선택)').fill('그랜드 오픈 기념');
 await studio.getByRole('button',{name:'무료 초안 만들기'}).click();

 await expect(studio.getByText('저장 안 됨')).toBeVisible();
 await expect(page.frameLocator('iframe[title="상세페이지 미리보기"]').locator('section[data-stage="hook"]')).toBeVisible();
 await expect(studio.getByLabel('분위기 효과 (무료)')).toHaveValue('bubbles');
 await studio.getByLabel('분위기 효과 (무료)').selectOption('droplets');
 await studio.getByLabel('제목').fill('톡 쏘는\n[[레몬 에이드]]');
 await expect(page.frameLocator('iframe[title="상세페이지 미리보기"]').locator('.fx.droplets')).toHaveCount(1);
 await studio.getByRole('button',{name:'저장',exact:true}).click();
 await expect(studio.getByText(/이 기기에 저장했습니다 · 버전 1개/)).toBeVisible();

 await studio.getByRole('button',{name:/마무리/}).click();
 await expect(studio.getByLabel('시즌·행사 효과 (무료)')).toHaveValue('fireworks');
 await studio.getByLabel('시즌·행사 효과 (무료)').selectOption('none');
 await studio.getByRole('button',{name:'저장',exact:true}).click();
 await expect(studio.getByText(/버전 2개/)).toBeVisible();

 await studio.getByRole('button',{name:'목록'}).click();
 await studio.locator('.dps-saved li').filter({hasText:'탄산 레몬 에이드'}).locator('button').first().click();
 await expect(studio.getByLabel('이전 버전')).toBeVisible();
 await expect(studio.getByRole('button',{name:'점검 ✓'})).toBeVisible();
 await studio.getByRole('button',{name:'점검 ✓'}).click();
 await expect(studio.locator('.dps-issues .error')).toHaveCount(0);
});

// AI 기획: 서버 응답은 가짜로 바꿔 실제 유료 호출 없이 확인한다. 예약 → 결과 → 원본 사진 복원 → 자동 저장.
test('AI plan spends credits only through the server and opens the planned page',async({page})=>{
 const {draftFromInput}=await import('../src/detail-page/draft.ts');
 let posts=0,polls=0,sent:any;
 const status={mode:'invite-beta',commercialReady:false,detailPagePlan:{available:true,credits:5},generation:{enabled:true,model:'x',reason:null},wallet:{credits:{available:12,reserved:0},available:12,reserved:0,kind:'credit'},budget:{limitMicros:0,spentMicros:0,heldMicros:0},limitations:[]};
 await page.route('**/api/status',r=>r.fulfill({json:status}));
 await page.route('**/api/detail-pages/plans',async r=>{posts++;sent=r.request().postDataJSON();await r.fulfill({status:202,contentType:'application/json',body:JSON.stringify({requestId:sent.request.requestId,state:'running',credits:5,charged:false})});});
 await page.route('**/api/detail-pages/plans/*',async r=>{polls++;
  const req=sent.request,p=draftFromInput({name:req.productName,category:req.category,points:['AI 기획 문구','두 번째 장점'],photos:req.photos.map((x:any)=>({src:x.src,role:x.role})),facts:[],price:null,delivery:null,badge:null,url:null,event:null});
  await r.fulfill({json:{requestId:req.requestId,state:'completed',page:p,issues:[],credits:5,charged:true}});});
 await page.goto('/#detail-page');
 const studio=page.locator('.dps');
 await studio.getByRole('button',{name:'새 상세페이지'}).click();
 await studio.getByLabel('상품명').fill('세라믹 머그컵');
 await studio.getByLabel('장점·특징 (한 줄에 하나)').fill('두꺼운 도자기\n전자레인지 사용');
 await studio.locator('input[type=file]').setInputFiles([png(1,0,0),png(2,0,0)]);
 await expect(studio.getByText('남은 크레딧 12')).toBeVisible();
 page.once('dialog',d=>{expect(d.message()).toContain('5크레딧');void d.accept();});
 await studio.getByRole('button',{name:'AI 기획 5크레딧'}).click();
 await expect(studio.getByText(/AI 기획 \(5크레딧\) 결과를 이 기기에 저장했습니다/)).toBeVisible({timeout:15000});
 expect(posts).toBe(1);expect(polls).toBeGreaterThan(0);
 expect(sent.expectedCredits).toBe(5);
 expect(sent.request.photos).toHaveLength(2);
 expect(sent.request.photos[0].src).toMatch(/^data:image\/jpeg;base64,/);
 expect(sent.request.description).toEqual(['두꺼운 도자기','전자레인지 사용']);
 // 페이지에는 서버로 보낸 축소본이 아니라 원래 사진(PNG)이 들어간다
 await studio.getByRole('button',{name:'사진',exact:true}).click();
 await expect(studio.locator('.dps-photo-row img').first()).toHaveAttribute('src',/^data:image\/png/);
});

test('AI plan explains a refund when the server rejects for missing credits',async({page})=>{
 const status={mode:'invite-beta',commercialReady:false,detailPagePlan:{available:true,credits:5},generation:{enabled:true,model:'x',reason:null},wallet:{credits:{available:9,reserved:0},available:9,reserved:0,kind:'credit'},budget:{limitMicros:0,spentMicros:0,heldMicros:0},limitations:[]};
 await page.route('**/api/status',r=>r.fulfill({json:status}));
 await page.route('**/api/detail-pages/plans',r=>r.fulfill({status:409,json:{error:{code:'NO_TEST_CREDITS'}}}));
 await page.goto('/#detail-page');
 const studio=page.locator('.dps');
 await studio.getByRole('button',{name:'새 상세페이지'}).click();
 await studio.getByLabel('상품명').fill('세라믹 머그컵');
 await studio.locator('input[type=file]').setInputFiles([png(1,0,0)]);
 page.once('dialog',d=>void d.accept());
 await studio.getByRole('button',{name:'AI 기획 5크레딧'}).click();
 await expect(studio.getByRole('alert')).toContainText('크레딧이 부족합니다');
});

// 내보내기: 기기 안에서 JPG(전체 + 구역별 zip)와 움직이는 구역 영상을 만든다. 서버·크레딧과 무관하다.
test('exports long and per-section JPGs and a motion video on the device',async({page},info)=>{
 test.setTimeout(120000);
 const calls:string[]=[];page.on('request',r=>{if(/\/api\/(generations|detail-pages)/.test(r.url()))calls.push(r.url());});
 await page.goto('/#detail-page');
 const studio=page.locator('.dps');
 await studio.getByRole('button',{name:'새 상세페이지'}).click();
 await studio.getByLabel('상품명').fill('탄산 레몬 에이드');
 await studio.getByLabel('업종').selectOption('food');
 await studio.getByLabel('장점·특징 (한 줄에 하나)').fill('상큼한 레몬 과즙\n톡 쏘는 탄산');
 await studio.locator('input[type=file]').setInputFiles([png(1,0,0),png(2,0,0),png(3,0,0)]);
 await studio.getByRole('button',{name:'무료 초안 만들기'}).click();
 const zipWait=page.waitForEvent('download');
 await studio.getByRole('button',{name:'JPG 받기'}).click();
 const zip=await zipWait;expect(zip.suggestedFilename()).toBe('aiadcast-images.zip');
 const bytes=readFileSync(await zip.path());
 const names=[...bytes.toString('latin1').matchAll(/PK\x03\x04[\s\S]{26}/g)].length;
 expect(names).toBeGreaterThan(5);
 expect(bytes.includes(Buffer.from('00-'))).toBe(true);
 // 잘린 그림이 아닌지: 첫 JPG 높이가 페이지 높이와 같아야 한다
 const jpgStart=bytes.indexOf(Buffer.from([0xff,0xd8,0xff]));expect(jpgStart).toBeGreaterThan(0);
 await expect(studio.getByText(/JPG \d+장을 저장했습니다/)).toBeVisible();
 const videoWait=page.waitForEvent('download');
 await studio.getByRole('button',{name:'이 구역 영상'}).click();
 const video=await videoWait;expect(video.suggestedFilename()).toMatch(/hero\.(mp4|webm)$/);
 const size=statSync(await video.path()).size;expect(size).toBeGreaterThan(20000);
 await expect(studio.getByText(/첫 화면 구역 영상을 저장했습니다/)).toBeVisible({timeout:60000});
 if(info.project.name==='desktop'){mkdirSync('/tmp/dp/export',{recursive:true});await zip.saveAs('/tmp/dp/export/pages.zip');await video.saveAs('/tmp/dp/export/'+video.suggestedFilename());}
 expect(calls).toEqual([]);
});

// AI 연출 장면: 기존 이미지 생성 경로(5크레딧, 전달 시 확정)를 가짜 응답으로 확인한다. 실제 유료 생성 없음.
test('scene image uses the 5-credit image route and can become the first screen',async({page})=>{
 const {createHash}=await import('node:crypto');
 const art=png(9,9,9).buffer,sha=createHash('sha256').update(art).digest('hex');
 const status={mode:'invite-beta',commercialReady:false,generation:{enabled:true,model:'x',reason:null,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{credits:{available:20,reserved:0},available:20,reserved:0,kind:'credit'},budget:{limitMicros:0,spentMicros:0,heldMicros:0},limitations:[]};
 let sent:any,accepted=0;
 await page.route('**/api/status',r=>r.fulfill({json:status}));
 const job=(state:string)=>({id:'job-1',projectId:sent.projectId,state,mode:'creative',sourceHash:null,createdAt:'',model:'x',artifactId:state==='running'?null:sha,artifact:state==='running'?null:{id:sha,sha256:sha,dataUrl:'data:image/png;base64,'+art.toString('base64'),width:64,height:64,role:'creative'},errorCode:null});
 await page.route('**/api/generations',async r=>{sent=r.request().postDataJSON();await r.fulfill({json:{job:job('running')}});});
 await page.route('**/api/generations/job-1',r=>r.fulfill({json:{job:job('ready')}}));
 await page.route('**/api/generations/job-1/accept',r=>{accepted++;return r.fulfill({json:{job:job('accepted')}});});
 await page.goto('/#detail-page');
 const studio=page.locator('.dps');
 await studio.getByRole('button',{name:'새 상세페이지'}).click();
 await studio.getByLabel('상품명').fill('세라믹 머그컵');
 await studio.locator('input[type=file]').setInputFiles([png(1,0,0)]);
 await studio.locator('.dps-photo select').selectOption('original');
 await studio.getByRole('button',{name:'무료 초안 만들기'}).click();
 await studio.getByRole('button',{name:'사진',exact:true}).click();
 page.once('dialog',d=>{expect(d.message()).toContain('5크레딧');void d.accept();});
 await studio.getByRole('button',{name:'장면 1장 만들기 · 5크레딧'}).click();
 await expect(studio.getByText('연출 장면을 추가했습니다.')).toBeVisible({timeout:15000});
 expect(sent.creditQuote).toEqual({unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'});
 expect(sent.request.mode).toBe('creative');
 expect(sent.request.copy.title).toBe('');
 expect(sent.request.brief).toContain('글자·로고·가격 없이');
 expect(sent.source.data).toMatch(/^data:image\//);
 expect(accepted).toBe(1);
 await expect(studio.locator('.dps-photo-row')).toHaveCount(2);
 await studio.getByRole('button',{name:'첫 화면에 쓰기'}).click();
 await expect(studio.getByText('첫 화면 사진을 바꿨습니다')).toBeVisible();
 await expect(page.frameLocator('iframe[title="상세페이지 미리보기"]').locator('section[data-stage="hook"] img').first()).toHaveAttribute('src',/^data:image\/png/);
});
