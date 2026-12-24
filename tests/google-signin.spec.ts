import {test,expect,type Page} from '@playwright/test';
import {createHash} from 'node:crypto';
import {starterProject} from '../src/consumer-campaign';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
import {openWorkspaceMenu} from './helpers/workspace-menu';
const account={token:'a'.repeat(43),expires:Date.now()+86400000,user:{id:'google-user-123',label:'member@example.com',role:'member'}};
async function setup(page:Page,{signed=false,enabled=true}={}){
 let starts=0,finishes=0;await page.context().route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname!=='127.0.0.1')return r.abort();if(u.pathname.startsWith('/api/'))return r.fulfill({status:503,json:{error:{code:'UNMOCKED'}}});return r.continue();});
 await page.addInitScript(({account,signed})=>{localStorage.setItem('aiadcast.ui-language','ko');if(signed)sessionStorage.setItem('aiadcast.beta-session',JSON.stringify(account));},{account,signed});
 await page.route('**/api/**',r=>{const p=new URL(r.request().url()).pathname;
  if(p==='/api/account/capabilities')return r.fulfill({json:{google:{enabled},email:{enabled:true},password:{enabled:true,test:true,adminReady:true,adminEmail:'owner@example.com'},checkout:{enabled:false,test:true,currency:'KRW'}}});
  if(p==='/api/auth/session')return r.fulfill({json:{user:account.user}});
  if(p==='/api/auth/google/start'){starts++;return r.fulfill({json:{state:'s'.repeat(43),proof:'p'.repeat(43),expires:Date.now()+600000,url:'https://accounts.google.com/o/oauth2/v2/auth?prompt=select_account'}});}
  if(p==='/api/auth/google/finish'){finishes++;return r.fulfill({json:account});}
  if(p==='/api/auth/logout')return r.fulfill({json:{signedOut:true}});
  if(p==='/api/membership/downloads')return r.fulfill({json:{downloads:[]}});
  if(p==='/api/projects')return r.fulfill({json:{projects:[]}});
  return r.fulfill({json:{generation:{enabled:false},wallet:{available:0,reserved:0},budget:{limitMicros:0}}});
 });return {starts:()=>starts,finishes:()=>finishes};
}
test('guest launch and deep links expose only sign-in and the public privacy policy; private recovery stays accessible',async({page},info)=>{
 await setup(page,{enabled:false});await page.goto('/#create');await expect(page.getByRole('heading',{name:'aiadcast',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeDisabled();await expect(page.locator('.create-page')).toHaveCount(0);await expect(page.getByRole('textbox')).toHaveCount(0);await expect(page.getByRole('link')).toHaveCount(1);await expect(page.getByRole('link',{name:'개인정보처리방침',exact:true})).toHaveAttribute('href','https://www.selluplabs.com/privacy/');
 await page.screenshot({path:info.outputPath('google-login-unconfigured.png')});await page.goto('/#account-recovery');await expect(page.getByRole('button',{name:'인증메일 받기'})).toBeVisible();await page.getByRole('button',{name:'기존 비밀번호로 로그인'}).click();await expect(page.getByRole('button',{name:'관리자 로그인'})).toBeVisible();
});
test('Google button coalesces clicks, retains browser-bound proof and asks Google for account selection',async({page},info)=>{
 const state=await setup(page);await page.goto('/');const button=page.getByRole('button',{name:'Google로 계속하기',exact:true});await expect(button).toBeEnabled();await page.screenshot({path:info.outputPath('google-login-ready.png')});
 await page.route('https://accounts.google.com/**',r=>r.fulfill({contentType:'text/html',body:'<h1>Mock Google account chooser</h1>'}));await button.evaluate((b:HTMLButtonElement)=>{b.click();b.click();});await expect(page).toHaveURL(/accounts.google.com.*select_account/);expect(state.starts()).toBe(1);
});
async function seedCallback(page:Page,state='s'.repeat(43)){
 await page.addInitScript(({state})=>sessionStorage.setItem('aiadcast.google-flow',JSON.stringify({state,proof:'p'.repeat(43),expires:Date.now()+600000})),{state});
}
test('verified callback enters home; logout and a fresh Google sign-in return to the same account',async({page})=>{
 const state=await setup(page);await seedCallback(page);await page.goto('/?google=1&state='+ 's'.repeat(43)+'&code=mock-code');await expect(page.getByRole('link',{name:'피드 광고 만들기',exact:true})).toBeVisible();expect(state.finishes()).toBe(1);await expect(page).toHaveURL(/#home$/);
 page.on('dialog',d=>d.accept());await openWorkspaceMenu(page);await page.getByRole('button',{name:'로그아웃',exact:true}).click();await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeVisible();expect(await page.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();
 await page.reload();
 await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toHaveAccessibleDescription('최근 로그인');
 await page.goto('/?google=1&state='+ 's'.repeat(43)+'&code=fresh-code');await expect(page.getByRole('link',{name:'피드 광고 만들기',exact:true})).toBeVisible();expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('aiadcast.beta-session')!).user.id)).toBe(account.user.id);
});
for(const format of ['create','carousel'] as const){
 test(`fresh login opens an empty ${format} form and keeps the saved ad`,async({page})=>{
  await setup(page);
  await page.goto('/#login');
  await page.evaluate(session=>sessionStorage.setItem('aiadcast.beta-session',JSON.stringify(session)),account);
  await page.reload();
  const prior=starterProject('food');
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPcUAAAAASUVORK5CYII=';
  prior.product={name:'prior.png',width:1,height:1,data:'data:image/png;base64,'+png,sha256:createHash('sha256').update(Buffer.from(png,'base64')).digest('hex')};
  prior.productName='지난 광고의 상품';
  prior.productProfile.material='이전 광고의 설명';
  const batchId='ads-'+'1'.repeat(64);
  const saved={...prior,id:batchId,name:'저장한 이전 광고',adBatch:{id:batchId,count:2}};
  // Older APKs have an account draft with no login identifier.
  await restoreOwnedWorkspace(page,saved,account.user.id,'create',undefined,{project:prior,step:0,industryChosen:true});
  await expect(page.getByLabel('상품명',{exact:true})).toHaveValue(prior.productName);
  await expect(page.locator('.create-page:visible .reference-photos img')).toHaveCount(1);
  await openWorkspaceMenu(page);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'로그아웃',exact:true}).click();
  await expect(page.getByRole('button',{name:'Google로 계속하기'})).toBeVisible();
  await seedCallback(page);
  await page.goto('/?google=1&state='+'s'.repeat(43)+'&code=fresh-code');
  await expect(page.locator('.creation-choices')).toBeVisible();
  await page.reload(); // A WebView reload after the callback must still start fresh.
  await page.locator(`.creation-choices a[href="#${format}"]`).click();
  const form=page.locator('.create-page:visible');
  const name=form.getByLabel('상품명',{exact:true});
  await expect(name).toHaveValue('');
  await expect(form.getByRole('button',{name:'상품',exact:true})).toHaveAttribute('aria-pressed','false');
  await expect(form.locator('.reference-photos img')).toHaveCount(0);
  await name.fill('이번 로그인에서 작성한 광고');
  await form.getByRole('button',{name:'상품',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('food');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('food-other');
  const custom=form.getByLabel('세부 항목 직접 입력 (선택)',{exact:true});
  await custom.fill('강아지사료');
  const notice=form.getByRole('alert').filter({hasText:'식품 광고 규제'});
  const inputBox=await custom.boundingBox(),noticeBox=await notice.boundingBox();
  expect(noticeBox!.y-inputBox!.y-inputBox!.height).toBeGreaterThanOrEqual(16);
  await page.reload();
  await expect(name).toHaveValue('이번 로그인에서 작성한 광고');
  await expect(custom).toHaveValue('강아지사료');
  await page.locator('.mobile-app-nav a[href="#projects"]').click();
  await page.getByRole('button',{name:/저장한 이전 광고/}).click();
  await expect(page).toHaveURL(/#studio$/);
 });
}
test('valid existing session opens home; mismatched callback never calls token exchange',async({page})=>{
 const state=await setup(page,{signed:true});await page.goto('/');await expect(page.locator('.home-page')).toBeVisible();expect(state.starts()).toBe(0);
 await page.evaluate(()=>sessionStorage.removeItem('aiadcast.beta-session'));await seedCallback(page,'different');await page.goto('/?google=1&state=wrong&code=untrusted');await expect(page.getByRole('alert')).toContainText('다시 시작');expect(state.finishes()).toBe(0);
});
test('email collision offers explicit ownership recovery without issuing a session',async({page})=>{
 await setup(page);await seedCallback(page);await page.route('**/api/auth/google/finish',r=>r.fulfill({status:409,json:{error:{code:'GOOGLE_ACCOUNT_LINK_REQUIRED'}}}));await page.goto('/?google=1&state='+ 's'.repeat(43)+'&code=mock');await expect(page.getByRole('link',{name:'기존 계정 확인'})).toBeVisible();expect(await page.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();await page.getByRole('link',{name:'기존 계정 확인'}).click();await expect(page.getByRole('button',{name:'인증메일 받기'})).toBeVisible();
});
test('native shell does not attempt an unsupported embedded Google OAuth flow',async({page})=>{
 const state=await setup(page);await page.addInitScript(()=>(window as any).AiadcastNative={postMessage(){}});await page.goto('/');await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeDisabled();await expect(page.getByRole('status')).toContainText('이 앱의 Google 로그인 연결');expect(state.starts()).toBe(0);
});
test('logout/session boundary during a pending Google exchange cannot install its late session',async({page})=>{
 await setup(page);await seedCallback(page);let release!:()=>void,started=false;const gate=new Promise<void>(r=>release=r);await page.route('**/api/auth/google/finish',async r=>{started=true;await gate;await r.fulfill({json:account});});
 await page.goto('/?google=1&state='+ 's'.repeat(43)+'&code=mock');await expect.poll(()=>started).toBe(true);
 await page.evaluate(()=>{sessionStorage.removeItem('aiadcast.beta-session');window.dispatchEvent(new CustomEvent('aiadcast-session-change',{detail:{returnPage:'login'}}));});release();await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeVisible();expect(await page.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();await expect(page.locator('.home-page')).toHaveCount(0);
});
for(const [status,code] of [[404,'ORDER_NOT_FOUND'],[409,'ORDER_EXPIRED']] as const)test('unavailable checkout link shows recovery without authenticating the customer '+code,async({page})=>{
 await setup(page);let receipts=0;await page.route('**/api/checkout/receipt',r=>{receipts++;return r.fulfill({status,json:{error:{code}}});});
 await page.addInitScript(()=>sessionStorage.setItem('aiadcast.browser-checkout',JSON.stringify({orderId:'invalid-order',ticket:'invalid-ticket'})));
 await page.goto('/?checkout=return&orderId=invalid-order');await expect(page.getByRole('alert')).toContainText('내 이용권에서 확인');await expect(page.getByRole('button',{name:'승인 결과 다시 확인'})).toHaveCount(0);await expect(page.getByRole('link',{name:'광고 만들기 계속'})).toHaveCount(0);expect(receipts).toBe(1);expect(await page.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();
 await page.goto('/#create');await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeVisible();await expect(page.locator('.create-page')).toHaveCount(0);
});
test('the free first ad is announced below the sign-in buttons on one line',async({page},info)=>{
 await setup(page);await page.goto('/');
 const button=page.getByRole('button',{name:'Google로 계속하기',exact:true}),offer=page.getByText('첫 가입 시 광고 이미지 1장 무료',{exact:true});
 await expect(offer).toBeVisible();const box=(await offer.boundingBox())!;
 expect(box.y).toBeGreaterThan((await button.boundingBox())!.y);expect(box.height).toBeLessThan(40);
 await page.screenshot({path:info.outputPath('google-login-free-ad.png')});
});
