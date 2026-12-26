import {test,expect,type Browser} from '@playwright/test';
import {mockSession} from './helpers/authenticated-session';
// 휴대폰 앱을 완전히 닫았다가 다시 열기: 창 저장은 사라지고 앱 전용 저장(localStorage)만 남는다.
const session={...mockSession('stay-signed-in-member'),expires:Date.now()+30*86400000};
async function open(browser:Browser,native:boolean,state?:Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>>,live=()=>true){
 const context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:844},...(state?{storageState:state}:{})}),page=await context.newPage();
 await page.addInitScript(on=>{localStorage.setItem('aiadcast.ui-language','ko');if(on)Reflect.set(window,'AiadcastNative',{postMessage(){}});},native);
 await context.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname,mine=live()&&r.request().headers().authorization==='Bearer '+session.token;
  if(path==='/api/auth/session'&&mine)return r.fulfill({json:{user:session.user}});
  if(path==='/api/account/capabilities')return r.fulfill({json:{google:{enabled:false},email:{enabled:false},checkout:{enabled:false,test:true,currency:'KRW'}}});
  return mine?r.fulfill({status:503,json:{error:{code:'UNMOCKED_TEST_REQUEST'}}}):r.fulfill({status:401,json:{error:{code:'AUTH_REQUIRED'}}});
 });
 await page.goto('http://127.0.0.1:5180/#home');
 return {context,page,close:async()=>{const kept=await context.storageState();await context.close();return kept;}};
}
const signIn=(page:import('@playwright/test').Page)=>page.evaluate(async s=>{const m=await import('/src/beta-session.ts' as string);m.setBetaSession(s);},session);
const home='어떤 광고를 만들까요?',login='Google로 계속하기';
test('closing the phone app keeps the member signed in until they sign out',async({browser})=>{
 const first=await open(browser,true);await expect(first.page.getByText(login)).toBeVisible();await signIn(first.page);await expect(first.page.getByText(home)).toBeVisible();
 const again=await open(browser,true,await first.close());await expect(again.page.getByText(home)).toBeVisible();
 await again.page.evaluate(async()=>{const m=await import('/src/beta-session.ts' as string);m.setBetaSession(null,'login');});
 const out=await open(browser,true,await again.close());await expect(out.page.getByText(login)).toBeVisible();await out.context.close();
});
test('a sign-in the server ended is forgotten instead of coming back',async({browser})=>{
 const first=await open(browser,true);await expect(first.page.getByText(login)).toBeVisible();await signIn(first.page);await expect(first.page.getByText(home)).toBeVisible();
 const ended=await open(browser,true,await first.close(),()=>false);await expect(ended.page.getByText(login)).toBeVisible();
 expect(await ended.page.evaluate(()=>localStorage.getItem('aiadcast.beta-session'))).toBeNull();await ended.context.close();
});
test('a web browser still signs out when it is closed',async({browser})=>{
 const first=await open(browser,false);await expect(first.page.getByText(login)).toBeVisible();await signIn(first.page);await expect(first.page.getByText(home)).toBeVisible();
 const again=await open(browser,false,await first.close());await expect(again.page.getByText(login)).toBeVisible();await again.context.close();
});
