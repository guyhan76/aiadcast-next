import {test,expect} from '@playwright/test';
test.use({locale:'ko-KR'});
test.beforeEach(async({page})=>{
 await page.context().route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname!=='127.0.0.1')return r.abort();if(!u.pathname.startsWith('/api/'))return r.continue();if(u.pathname==='/api/account/capabilities')return r.fulfill({json:{google:{enabled:true},email:{enabled:true},password:{enabled:true,test:true,adminReady:true,adminEmail:'owner@example.com'},checkout:{enabled:false,test:true,currency:'KRW'}}});return r.fulfill({status:400,json:{error:{code:'EMAIL_TOKEN_INVALID'}}});});
});
test('fresh Korean device starts in Korean; explicit English and Korean choices persist',async({page},info)=>{
 await page.goto('/#login');await expect(page.locator('html')).toHaveAttribute('lang','ko');await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeEnabled();await page.screenshot({path:info.outputPath('korean-login.png')});
 expect(await page.evaluate(()=>localStorage.getItem('aiadcast.ui-language'))).toBeNull();
 await page.getByRole('combobox',{name:'앱 언어',exact:true}).selectOption('en');await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','en');await expect(page.getByRole('button',{name:'Continue with Google',exact:true})).toBeEnabled();
 await page.getByRole('combobox',{name:'App language',exact:true}).selectOption('ko');await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','ko');
});
test('a language link is remembered after the address is cleaned',async({page})=>{
 await page.goto('/?lang=en');await expect(page.locator('html')).toHaveAttribute('lang','en');await expect(page).not.toHaveURL(/lang=/);await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','en');
});
test.describe('install from an earlier version',()=>{
 test.use({storageState:{cookies:[],origins:[{origin:'http://127.0.0.1:4180',localStorage:[{name:'aiadcast.ui-language',value:'en'}]}]}});
 test('automatic English becomes Korean once, then a chosen English stays',async({page})=>{
  await page.goto('/');await expect(page.locator('html')).toHaveAttribute('lang','ko');await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','ko');
  await page.getByRole('combobox',{name:'앱 언어',exact:true}).selectOption('en');await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','en');
 });
});
for(const [name,languages,native,expected] of [
 ['English device',['en-US'],false,'en'],['unsupported device',['ja-JP'],false,'en'],['Japanese then Korean',['ja-JP','ko-KR','en-US'],false,'ko'],
 ['English-first browser',['en-US','ko-KR'],false,'en'],['Android app that moved English first',['en-US','ko-KR'],true,'ko'],['English Android app',['en-US'],true,'en'],
] as const)test('first language: '+name,async({page})=>{
 await page.addInitScript(({languages,native})=>{Object.defineProperty(navigator,'languages',{get:()=>languages});if(native)Object.assign(window,{AiadcastNative:{postMessage(){}}});},{languages,native});
 await page.goto('/');await expect(page.locator('html')).toHaveAttribute('lang',expected);
});
test('recovery, admin password and invalid verification remain English without changing tokens',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','en'));await page.goto('/#account-recovery');await expect(page.getByRole('button',{name:'Send verification email',exact:true})).toBeVisible();await page.getByRole('button',{name:'Sign in with existing password'}).click();await page.getByRole('button',{name:'Administrator sign-in',exact:true}).click();await expect(page.getByRole('heading',{name:'Administrator sign-in'})).toBeVisible();
 await page.goto('/#verify?token=mock-invalid');await expect(page.getByRole('heading',{name:'Verify your email'})).toBeVisible();await page.getByRole('button',{name:'Verify email',exact:true}).click();await expect(page.getByRole('alert')).toBeVisible();expect(await page.getByRole('alert').innerText()).not.toMatch(/[가-힣]/);expect(await page.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();
});
test('saved Korean preference is kept on an English device',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'languages',{get:()=>['en-US']}));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await page.goto('/#account-recovery');await expect(page.getByRole('button',{name:'인증메일 받기'})).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang','ko');
});
test('existing-account collision explains ownership recovery in English without a session',async({page},info)=>{
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','en'));const state='s'.repeat(43);await page.addInitScript(state=>sessionStorage.setItem('aiadcast.google-flow',JSON.stringify({state,proof:'p'.repeat(43),expires:Date.now()+600000})),state);
 await page.route('**/api/auth/google/finish',r=>r.fulfill({status:409,json:{error:{code:'GOOGLE_ACCOUNT_LINK_REQUIRED'}}}));await page.goto('/?google=1&state='+state+'&code=mock');await expect(page.getByRole('alert')).toHaveText('Verify your existing account to connect Google.');await expect(page.getByRole('link',{name:'Verify existing account'})).toBeVisible();expect(await page.evaluate(()=>sessionStorage.getItem('aiadcast.beta-session'))).toBeNull();await page.screenshot({path:info.outputPath('english-recovery.png')});
});
