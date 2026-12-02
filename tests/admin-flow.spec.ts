import {selectCreationIndustry} from './helpers/industry';
import {openWorkspaceMenu} from './helpers/workspace-menu';
import {test,expect} from '@playwright/test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {BetaStore} from '../server/beta-store.mjs';
import {createBetaServer} from '../server/beta-server.mjs';
import {GenerationService} from '../server/generation-service.mjs';

// Real local HTTP/auth/SQLite, captured mail, and an injected image-provider fixture.
// This test is deliberately not evidence of live OpenAI or email-provider success.
test('server signup, operator allocation, generation review and PNG export work together',async({page,browser})=>{
 // Three browser sessions, real auth/SQLite and image export are separate async stages.
 test.setTimeout(60000);
 let finishProvider!:()=>void;const providerReady=new Promise<void>(resolve=>{finishProvider=resolve;});
 const dir=mkdtempSync(join(tmpdir(),'aiadcast-admin-browser-')),store=new BetaStore(dir,{monthlyBudgetMicros:1_000_000});
 const invite=store.provision({label:'Operator',credits:0});store.setRole(invite.userId,'admin');
 const mail:{email:string;url:string}[]=[],origin='https://beta.example.com',services=new Map<string,GenerationService>();let calls=0;
 const bytes=await sharp({create:{width:864,height:1536,channels:4,background:'#c0dbdf'}}).png().toBuffer();
 const app=createBetaServer({store,publicUrl:origin,accounts:{sendMail:async m=>{mail.push(m);}},generationHistoryReader:async actor=>{
  expect(actor.role).toBe('admin');
  const jobs=Array.from(services.entries()).flatMap(([userId,service])=>{
   const member=store.db.prepare('SELECT label FROM users WHERE id=?').get(userId);
   return service.history().jobs.map(job=>({id:job.id,userId,userLabel:member.label,state:job.state,createdAt:job.createdAt,model:job.model,outputFormat:job.outputFormat,errorCode:job.errorCode,costMicros:job.cost?.microUsd??null}));
  });
  return {jobs,nextCursor:null};
 },serviceFactory:u=>{
  const s=new GenerationService({databasePath:join(dir,u.id+'.sqlite'),managedBudgetIncrease:true,budgetMicros:u.budget,testCredits:u.credits,enabled:true,providerConfigured:true,adapter:{generate:async()=>{calls++;await providerReady;return {bytes,width:864,height:1536,mime:'image/png',sha256:createHash('sha256').update(bytes).digest('hex'),cost:{microUsd:1000},usage:{input_tokens:20,output_tokens:20},model:'gpt-image-2.5-sunburst',role:'creative',composition:'complete-ad',quality:'high',size:'864x1536'};}}});services.set(u.id,s);return s;
 }});
 await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));const port=(app.server.address() as {port:number}).port;
 const member=await browser.newContext({baseURL:'http://127.0.0.1:4180',viewport:{width:390,height:844}}),shop=await member.newPage(),proof=await member.newPage();
 const proxy=async(p:typeof page)=>{await p.route('**/api/**',async route=>{const request=route.request(),url=new URL(request.url());const response=await route.fetch({url:'http://127.0.0.1:'+port+url.pathname+url.search,headers:{...request.headers(),origin}});await route.fulfill({response});});};
 try{
  await Promise.all([proxy(page),proxy(shop),proxy(proof)]);
  await Promise.all([page,shop,proof].map(tab=>tab.addInitScript(()=>localStorage.setItem("aiadcast.ui-language","ko"))));
  // Establish the operator through the local store; the UI gate still verifies this real session over HTTP.
  await page.addInitScript(s=>sessionStorage.setItem('aiadcast.beta-session',JSON.stringify(s)),store.login(invite.invite));await page.goto('/#home');
  await openWorkspaceMenu(page);await page.locator('.app-header').getByRole('link',{name:'관리자',exact:true}).click();await expect(page.locator('.admin-page').getByText('회원 목록',{exact:true})).toBeVisible();
  await shop.goto('/#account-recovery');await shop.locator('.account-page').getByLabel('이메일',{exact:true}).fill('member@example.com');await shop.getByRole('button',{name:'인증메일 받기',exact:true}).click();await expect(shop.getByRole('heading',{name:'메일함을 확인해주세요'})).toBeVisible();
  await expect.poll(()=>mail.length).toBe(1);const token=new URLSearchParams(new URL(mail[0].url).hash.split('?')[1]).get('token');
  await proof.goto('/#verify?token='+token);await proof.getByRole('button',{name:'이메일 인증하기',exact:true}).click();await expect(proof.getByRole('heading',{name:'인증 완료'})).toBeVisible();expect(await proof.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();
  // The visible signup tab polls every three seconds and can already be home.
  // Assert the documented automatic return instead of clicking a button that
  // disappears when that successful exchange wins the race. Manual checking
  // remains covered by accounts-flow.spec.ts.
  await shop.bringToFront();await expect(shop).toHaveURL(/#home$/,{timeout:10000});
  expect(await shop.evaluate(()=>JSON.parse(sessionStorage.getItem('aiadcast.beta-session')??'null')?.user.label)).toBe('member@example.com');
  await page.locator('.admin-page').getByRole('button',{name:'새로고침',exact:true}).click();await page.locator('.admin-page').getByText('회원 테스트 설정',{exact:true}).click();await page.getByLabel('대상 회원',{exact:true}).selectOption({label:'member@example.com'});await page.getByRole('button',{name:'테스트 이용권 지급',exact:true}).click();await expect(page.locator('.admin-notice')).toContainText('지급했습니다');
  await page.getByLabel('월 공급사 배정액 USD',{exact:true}).fill('0.5');await page.getByRole('button',{name:'배정액 적용',exact:true}).click();await expect(page.locator('.admin-notice')).toContainText('배정을 적용했습니다');
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}await page.setViewportSize({width:390,height:844});
  await shop.goto('/#create');const wizard=shop.locator('.create-page');
  await selectCreationIndustry(wizard,'lodging');
  await wizard.getByRole('textbox',{name:'상세설명',exact:true}).fill('편안한 호텔 객실');
  await wizard.getByLabel('서비스명',{exact:true}).fill('테스트 호텔');
  await wizard.getByLabel('참조사진 추가').setInputFiles({name:'mock-room.png',mimeType:'image/png',buffer:bytes});
  await wizard.getByRole('combobox',{name:'출력 비율',exact:true}).selectOption('9:16');
  await wizard.getByRole('button',{name:'광고 생성',exact:true}).click();
  const quote=shop.getByRole('dialog',{name:'광고 생성 확인',exact:true});
  await expect(quote.locator('dd')).toHaveText(['0','0','0','1 / 1']);expect(calls).toBe(0);
  const dispatched=shop.waitForResponse(r=>new URL(r.url()).pathname==='/api/generations'&&r.request().method()==='POST');
  await quote.getByRole('button',{name:'확인',exact:true}).click();
  const response=await dispatched;expect(response.status()).toBe(202);
  const created=await response.json();expect(created.jobs).toHaveLength(1);
  expect(created.jobs[0]).toMatchObject({state:'running',creditUnit:'legacy-ticket',creditCaptured:false});
  expect(calls).toBe(1);
  const gallery=shop.locator('.batch-results');
  await expect(gallery.locator('.gallery-pending')).toContainText('준비 중');
  const ready=shop.waitForResponse(async r=>new URL(r.url()).pathname==='/api/ad-batches/'+created.id&&r.request().method()==='GET'&&(await r.json()).jobs?.[0]?.state==='ready');
  finishProvider();await ready;
  await expect(gallery.locator('.batch-grid img')).toBeVisible();
  await gallery.getByRole('button',{name:'1번 이미지 확대',exact:true}).click();
  const review=gallery.getByRole('dialog',{name:'광고 미리보기',exact:true});
  await expect(review.getByRole('img',{name:'광고 미리보기',exact:true})).toBeVisible();
  await review.getByRole('button',{name:'닫기',exact:true}).click();
  const download=shop.waitForEvent('download');
  shop.once('dialog',async dialog=>{expect(dialog.message()).toContain('이용권 1장');await dialog.accept();});
  await gallery.getByRole('button',{name:'선택 저장 (1)',exact:true}).click();
  const exported=await sharp((await(await download).path())!).metadata();
  expect(exported).toMatchObject({format:'png',width:1080,height:1920});expect(calls).toBe(1);
  const history=page.locator('.admin-history');await history.getByRole('button',{name:'다시 조회',exact:true}).click();const row=history.locator('.admin-history-row').filter({hasText:'member@example.com'});await expect(row.locator('summary')).toContainText('사용 확정');await row.locator('summary').click();await expect(row.getByText('$0.0010',{exact:true})).toBeVisible();
  const user=store.db.prepare("SELECT * FROM users WHERE label='member@example.com'").get();expect(services.get(user.id)!.wallet().available).toBe(0);expect(services.get(user.id)!.wallet().reserved).toBe(0);
 }finally{finishProvider();await member.close();await app.close();store.close();rmSync(dir,{recursive:true,force:true});}
});
