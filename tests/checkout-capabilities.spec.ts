import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('checkout-capability-user'));});
const monthlyPrices=['₩39,800 / 월','₩89,500 / 월','₩159,000 / 월'];
const capabilities=(enabled:boolean)=>({email:{enabled:false},checkout:{enabled,test:true,currency:'KRW'}});
test('a web without card checkout shows the app prices and how to buy, never a plan choice or a dead pay button',async({page})=>{
 let release!:()=>void;const gate=new Promise<void>(r=>release=r);let posts=0;
 await page.route('**/api/**',async route=>{if(new URL(route.request().url()).pathname==='/api/auth/session')return route.fallback();if(route.request().method()==='POST')posts++;if(new URL(route.request().url()).pathname==='/api/account/capabilities'){await gate;return route.fulfill({json:capabilities(false)});}return route.fulfill({json:{}});});
 await page.goto('/#checkout');
 const prices=page.getByRole('list',{name:'크레딧 가격'}).getByRole('listitem');
 const check=async()=>{
  await expect(prices.locator('b')).toHaveText(['₩44,000']);
  await expect(page.locator('.checkout-page')).not.toContainText(/준비 중|확인 중|월간|연간|플러스/);
  await expect(page.locator('.checkout-page').getByRole('radio')).toHaveCount(0);
 };
 await check();const answered=page.waitForResponse('**/api/account/capabilities');release();await answered;await check();
 await expect(prices.first()).toContainText('이미지 20장');
 expect(posts).toBe(0);
});
for(const [device,userAgent,text,store] of [
 ['PC','Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36','웹에서는 아직 크레딧을 살 수 없어요','Google Play에서 앱 보기'],
 ['Android','Mozilla/5.0 (Linux; Android 16; SM-S938N) Chrome/140.0 Mobile Safari/537.36','크레딧은 aiadcast 앱에서 살 수 있어요','Google Play에서 앱 열기'],
 ['iPhone','Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile/15E148 Safari/604.1','아이폰과 아이패드에서는 아직 크레딧을 살 수 없어요',''],
])test(`the buying guide is true on ${device}`,async({browser,baseURL})=>{
 const context=await browser.newContext({userAgent,baseURL,locale:'ko-KR'});
 try{
  const page=await context.newPage();await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  await protectedScreen(page,mockSession('buying-guide-user'));await page.route('**/api/account/capabilities',r=>r.fulfill({json:capabilities(false)}));
  await page.goto('/#checkout');
  const guide=page.getByRole('region',{name:'크레딧 사는 방법'});await expect(guide).toContainText(text);
  const link=guide.getByRole('link');
  if(store){await expect(link).toHaveText(store);await expect(link).toHaveAttribute('href','https://play.google.com/store/apps/details?id=com.selluplabs.aiadcast.next');}
  else await expect(link).toHaveCount(0);
 }finally{await context.close();}
});
test('an old scheduled annual switch never brings annual plans or a plan choice back while web checkout is closed',async({page})=>{
 await page.route('**/api/account/capabilities',r=>r.fulfill({json:capabilities(false)}));
 await page.route('**/api/checkout/annual-switch',r=>r.fulfill({json:{selection:{sourceId:'old-test-order',effectiveAt:Date.now()-86400000,due:true,pack:'plan-ultra-annual',amount:1402800}}}));
 const answered=page.waitForResponse('**/api/checkout/annual-switch');
 await page.goto('/#plans');await answered;
 await expect(page.getByRole('heading',{name:'크레딧 가격',exact:true})).toBeVisible();
 await page.waitForTimeout(300);
 await expect(page.getByRole('list',{name:'크레딧 가격'}).getByRole('listitem')).toHaveCount(1);
 await expect(page.getByRole('list',{name:'월 요금제 가격'}).locator('b')).toHaveText(monthlyPrices);
 await expect(page.locator('.checkout-page').getByRole('radio')).toHaveCount(0);
 await expect(page.locator('.checkout-page')).not.toContainText(/전환 예약|준비 중|월 결제|1,402,800|연간/);
});
for(const failure of ['http','malformed','timeout'] as const)test(`checkout ${failure} failure shows only the app prices and allows an explicit read-only retry`,async({page})=>{
 let recovered=false,posts=0;let release!:()=>void;const gate=new Promise<void>(r=>release=r);
 if(failure==='timeout')await page.clock.install();
 await page.route('**/api/**',async route=>{if(new URL(route.request().url()).pathname==='/api/auth/session')return route.fallback();
  if(route.request().method()==='POST')posts++;
  if(new URL(route.request().url()).pathname!=='/api/account/capabilities')return route.fulfill({json:{}});
  if(recovered)return route.fulfill({json:capabilities(true)});
  if(failure==='timeout'){await gate;return route.fulfill({json:capabilities(false)}).catch(()=>{});}
  return route.fulfill({status:failure==='http'?503:200,json:failure==='http'?{error:{code:'UNAVAILABLE'}}:{checkout:{enabled:'true'}}});
 });
 await page.goto('/#checkout');
 if(failure==='timeout'){await expect(page.getByRole('list',{name:'크레딧 가격'})).toBeVisible();await page.clock.fastForward(11000);}
 await expect(page.getByRole('button',{name:'결제 연결 다시 확인',exact:true})).toBeEnabled();
 await expect(page.getByRole('list',{name:'크레딧 가격'}).getByRole('listitem')).toHaveCount(1);
 await expect(page.getByRole('list',{name:'월 요금제 가격'}).locator('b')).toHaveText(monthlyPrices);
 await expect(page.locator('.checkout-page').getByRole('radio')).toHaveCount(0);
 await expect(page.locator('.checkout-page')).not.toContainText(/준비 중|월 결제|연간/);
 recovered=true;release();await page.getByRole('button',{name:'결제 연결 다시 확인',exact:true}).click();
 await page.getByRole('radio',{name:/비즈니스/}).check();
 await expect(page.getByRole('button',{name:'결제',exact:true})).toBeDisabled();await page.getByRole('checkbox',{name:'수량·금액·환불 조건 확인',exact:true}).check();await expect(page.getByRole('button',{name:'결제',exact:true})).toBeEnabled();await expect(page.locator('#checkout-availability')).toContainText('테스트 결제 · 실제 청구 없음');
 await expect(page.getByRole('radio',{name:/비즈니스/})).toBeChecked();expect(posts).toBe(0);
});

test('checkout displays the full payment and keeps detailed refund terms available',async({page})=>{
 await page.route('**/api/account/capabilities',r=>r.fulfill({json:capabilities(true)}));
 await page.goto('/#checkout');
 const total=page.getByRole('region',{name:'결제 확인'});
 await expect(total).toContainText('₩39,800');
 await expect(total).toContainText('부가세 포함 · 자동결제 없음');
 const refund=page.locator('.checkout-refund');
 await expect(refund.locator('dl')).toBeHidden();
 await refund.locator('summary').click();
 await expect(refund.locator('dl')).toContainText('생성 실패·중복 결제');
 await expect(page.getByRole('button',{name:'연간',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'크레딧 추가',exact:true}).click();
 await expect(total).toContainText('100크레딧 충전');
 await expect(total).not.toContainText('자동결제');
});
