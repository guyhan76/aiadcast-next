import {selectCreationIndustry} from './helpers/industry';
// Korean UI scenarios explicitly select Korean; English cases override this choice.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));});
import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await protectedScreen(page,mockSession('protected-premium-flow'));});
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {generationMatchKey} from '../src/generation-match';
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const photos=await Promise.all(Array.from({length:11},async(_,i)=>({name:`ref-${i}.png`,mimeType:'image/png',buffer:await sharp({create:{width:120,height:160,channels:3,background:{r:i*20,g:55,b:110}}}).png().toBuffer()})));
const result=await sharp({create:{width:1024,height:1280,channels:3,background:'#2459aa'}}).png().toBuffer();
async function backup(page:import('@playwright/test').Page){const d=page.waitForEvent('download');await page.getByRole('button',{name:'프로젝트 백업',exact:true}).click();return JSON.parse(await readFile((await(await d).path())!,'utf8'));}
test('simple campaign supports 10 references, individual footer choices, reviewed generation and full-frame export',async({page})=>{
 let sent:any,job:any,accepts=0,posts=0;
 await page.addInitScript(()=>{const w=window as any;w.drawn=[];const original=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(value,x,y,max){w.drawn.push(value);return max===undefined?original.call(this,value,x,y):original.call(this,value,x,y,max);};});
 await page.route('**/api/**',route=>{if(new URL(route.request().url()).pathname==='/api/auth/session')return route.fallback();const req=route.request(),url=new URL(req.url());const respond=(b:any)=>route.fulfill({contentType:'application/json',body:JSON.stringify(b)});const wallet={available:0,reserved:0,credits:{available:posts?25:30,reserved:0},kind:'test'};
 if(url.pathname==='/api/status')return respond({mode:'local-development',commercialReady:false,generation:{enabled:true,photoPurposes:true,batchVersion:1,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},assistant:{available:false},wallet,budget:{limitMicros:1000000,spentMicros:0,heldMicros:0}});
 if(url.pathname==='/api/generations'&&req.method()==='POST'){
  posts++;sent=req.postDataJSON();const normalized=normalizeGenerationRequest(sent.request);
  expect(sent.requestId).toBe(sent.batch.id);expect(sent.batch.quote.creditsUsed).toBe(5);
  job={id:'premium_job_001',projectId:sent.batch.id+'-1',requestIds:[sent.requestId],composition:'complete-ad',compositionKey:sent.request.output.compositionKey,state:'ready',mode:'creative',sourceHash:sent.source.sha256,createdAt:new Date().toISOString(),model:'gpt-image-2.5-sunburst',creditUnit:'credit-v2',creditCost:5,creditCaptured:true,requestFingerprint:hash(Buffer.from(generationMatchKey(normalized))),artifactId:hash(result),artifact:{id:hash(result),sha256:hash(result),dataUrl:'data:image/png;base64,'+result.toString('base64'),width:1024,height:1280,role:'creative'}};
  return route.fulfill({status:202,json:{id:sent.batch.id}});
 }
 if(url.pathname==='/api/ad-batches/'+sent?.batch.id)return respond({id:sent.batch.id,jobs:[{...job,artifact:null}]});
 if(url.pathname==='/api/generations/premium_job_001')return respond({job,wallet});
 if(url.pathname==='/api/generations')return respond({jobs:job?[job]:[]});
 if(url.pathname.endsWith('/accept')){accepts++;job.state='accepted';return respond({job,wallet});}return route.fallback();});
 await page.goto('/#create');const wizard=page.locator('.create-page');await selectCreationIndustry(wizard,'boxes');
 await wizard.getByLabel('참조사진 추가').setInputFiles(photos);await expect(wizard.getByRole('alert')).toContainText('최대 10장');
 await expect(wizard.locator('.reference-item')).toHaveCount(10);await expect(wizard.getByLabel('참조사진 추가')).toHaveCount(0);
 await wizard.getByRole('button',{name:'2 대표 사진으로',exact:true}).click();
 await wizard.getByLabel(/^(상품명|서비스명)$/,{exact:true}).fill('리본 선물박스');await wizard.getByRole('textbox',{name:'상세설명',exact:true}).fill('검정색 자석 선물박스. '+ '소재 설명 '.repeat(40));
 await expect(wizard.locator('.creative-look-card')).toHaveCount(0);await wizard.getByRole('textbox',{name:'추가 요청',exact:true}).fill('박스의 접힘선을 보여주세요.');
 await wizard.locator('[data-order="2"] summary').click();await wizard.getByRole('textbox',{name:'회사명',exact:true}).fill('영화패키지');await wizard.getByRole('textbox',{name:'연락처',exact:true}).fill('1644-1410');await wizard.getByRole('textbox',{name:'이메일 주소',exact:true}).fill('hidden@example.com');await wizard.getByRole('textbox',{name:'홈페이지',exact:true}).fill('www.boxboy.co.kr');await wizard.getByRole('checkbox',{name:'이메일 주소 광고에 표시',exact:true}).uncheck();
 await page.goto('/#home');await page.goto('/#create');await expect(wizard.getByRole('textbox',{name:'회사명',exact:true})).toHaveValue('영화패키지');await expect(wizard.getByRole('checkbox',{name:'이메일 주소 광고에 표시',exact:true})).not.toBeChecked();
 await wizard.getByRole('combobox',{name:'출력 비율',exact:true}).selectOption('4:5');await wizard.getByRole('button',{name:'광고 생성',exact:true}).click();const quote=page.getByRole('dialog',{name:'광고 생성 확인',exact:true});
 await expect(quote.locator('dd')).toHaveText(['30','5','25']);expect(posts).toBe(0);
 await quote.getByRole('button',{name:'확인',exact:true}).click();
 const panel=page.locator('.batch-results');await expect(panel.locator('.batch-grid img')).toBeVisible();
 await expect(page.locator('.editor-details')).toHaveCount(0);
 expect(sent.request.creativeDirection.visual.id).toBe('auto');expect(sent.request.creativeDirection.additionalInstructions).toBe('박스의 접힘선을 보여주세요.');expect(sent.request.output.format).toBe('4:5');expect(sent.references).toHaveLength(9);expect(sent.source.sha256).toBe(hash(photos[1].buffer));expect(sent.request.references.map((a:any)=>a.sha256)).toEqual(sent.references.map((a:any)=>a.sha256));expect(sent.request.productProfile.material.length).toBeGreaterThan(160);
 await panel.getByRole('button',{name:'1번 이미지 확대',exact:true}).click();
 const review=panel.getByRole('dialog',{name:'광고 미리보기',exact:true});
 await expect(review.getByRole('img',{name:'광고 미리보기'})).toBeVisible();expect(accepts).toBe(0);
 await review.getByRole('button',{name:'닫기',exact:true}).click();
 const customerDownload=page.waitForEvent('download');
 await panel.getByRole('button',{name:'선택 저장 (1)',exact:true}).click();
 const customerPng=await readFile((await(await customerDownload).path())!);
 expect(await sharp(customerPng).metadata()).toMatchObject({format:'png',width:1080,height:1350});
 expect(accepts).toBe(1);expect(posts).toBe(1);
 await expect(panel.getByText('저장한 광고에서 다시 열 수 있습니다.',{exact:true})).toBeVisible();
 await page.goto('/#projects');
 const savedTile=page.locator('.project-tile').filter({has:page.locator('canvas[aria-label="저장한 광고 미리보기"]:visible')});
 await expect(savedTile).toContainText('리본 선물박스');
 await savedTile.click();await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeEnabled();
 await page.evaluate(()=>{location.hash='editor';});
 const saved=await backup(page);expect(saved.references).toHaveLength(9);expect(saved.footer.email).toBe(false);expect(saved.copy.ko.email).toBe('hidden@example.com');
 await page.evaluate(()=>(window as any).drawn=[]);const d=page.waitForEvent('download');await page.getByRole('button',{name:'PNG 내보내기',exact:true}).click();const png=await readFile((await(await d).path())!);const meta=await sharp(png).metadata();expect([meta.width,meta.height]).toEqual([1080,1350]);const pixel=await sharp(png).extract({left:50,top:600,width:1,height:1}).removeAlpha().raw().toBuffer();expect([...pixel]).toEqual([36,89,170]);expect(png).toEqual(customerPng);
 expect(sent.request.copy.contact).toBe('1644-1410');expect(sent.request.copy.website).toBe('www.boxboy.co.kr');expect(sent.request.copy.email).toBe('');
 // Finished-ad bitmaps are not overprinted with another local copy layer.
 const printed=await page.evaluate(()=>(window as any).drawn.join('\n'));expect(printed).not.toContain('hidden@example.com');expect(printed).not.toContain('1644-1410');expect(accepts).toBe(1);
 page.on('dialog',d=>d.accept());await page.getByLabel('프로젝트 파일 선택').setInputFiles({name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});await expect(page.getByRole('status').filter({hasText:'프로젝트를 열었습니다.'})).toBeVisible();const restored=await backup(page);expect(restored.references.map((a:any)=>a.sha256)).toEqual(saved.references.map((a:any)=>a.sha256));expect(restored.footer).toEqual(saved.footer);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
});
test('English product requires its photo and unavailable generation retains service inputs without writes',async({page})=>{
 let writes=0;
 await page.route('**/api/**',route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  if(request.method()!=='GET')writes++;
  if(path==='/api/auth/session'||path==='/api/account/capabilities')return route.fallback();
  return route.fulfill({status:503,json:{error:{code:'UNAVAILABLE'}}});
 });
 await page.goto('/?lang=en#create');
 const form=page.locator('.create-page'),submit=form.getByRole('button',{name:'Generate ad',exact:true});
 await selectCreationIndustry(form,'boxes');
 await form.getByRole('textbox',{name:'Product name',exact:true}).fill('Shipping box');
 await form.getByRole('textbox',{name:'Description',exact:true}).fill('Corrugated shipping box');
 await submit.click();
 await expect(form.getByRole('alert')).toContainText(/photo/i);
 expect(writes).toBe(0);
 await selectCreationIndustry(form,'yoga');
 const name=form.getByRole('textbox',{name:'Service name',exact:true});
 const details=form.getByRole('textbox',{name:'Description',exact:true});
 await name.fill('Studio Bloom');await details.fill('Private yoga classes');
 const message='Could not confirm submission. Retry with the same details.';
 await submit.click();await expect(form.getByRole('alert')).toHaveText(message);
 await form.locator('input[type=file]').first().setInputFiles(photos[0]);
 await expect(form.locator('.reference-item img')).toBeVisible();
 await submit.click();await expect(form.getByRole('alert')).toHaveText(message);
 await expect(name).toHaveValue('Studio Bloom');await expect(details).toHaveValue('Private yoga classes');
 await expect(page.getByRole('dialog',{name:'Confirm generation'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:/Save selected|Save \/ share image/})).toHaveCount(0);
 await expect(page.locator('.generation-ad-preview,.batch-grid img')).toHaveCount(0);
 expect(writes).toBe(0);
});

