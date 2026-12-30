import {test,expect,type Page} from '@playwright/test';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

async function visitor(page:Page){
 const writes:string[]=[];
 await page.route('**/api/**',r=>{
  if(r.request().method()!=='GET')writes.push(r.request().url());
  if(new URL(r.request().url()).pathname==='/api/account/capabilities')return r.fulfill({json:{google:{enabled:true},email:{enabled:false},checkout:{enabled:false,test:true,currency:'KRW'}}});
  return r.fulfill({status:401,json:{error:{code:'AUTH_REQUIRED'}}});
 });
 return writes;
}
const google=(page:Page)=>page.getByRole('button',{name:'Google로 계속하기',exact:true});

test('a newcomer sees examples first and signs in only to make an ad',async({page},info)=>{
 const writes=await visitor(page);
 await page.goto('/');
 await expect(page.getByRole('heading',{level:1,name:'상품 사진 한 장으로 광고를 만드세요'})).toBeVisible();
 await expect(page.locator('.home-showcase').first()).toBeVisible();await expect(google(page)).toHaveCount(0);
 await expect(page.getByText('새로 가입하면 광고 이미지 1장 무료',{exact:true})).toBeInViewport();
 for(const width of [320,390]){await page.setViewportSize({width,height:700});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await page.screenshot({path:info.outputPath('guest-home.png')});
 await page.getByRole('link',{name:'내 상품 광고 만들기',exact:true}).click();
 await expect(google(page)).toBeVisible();await expect(page.getByText('새로 가입하면 광고 이미지 1장 무료',{exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('sign-in.png')});
 await page.goBack();await expect(page.locator('.guest-home')).toBeVisible();
 expect(writes).toEqual([]);
});
test('account routes still ask for sign-in and never show the guest home',async({page})=>{
 await visitor(page);
 for(const route of ['home','create','credits','projects','admin','checkout']){
  await page.goto('about:blank');await page.goto('/#'+route);
  await expect(google(page)).toBeVisible();await expect(page.locator('.guest-home')).toHaveCount(0);
 }
});
test('someone who signed in here before goes straight to sign-in and can still open the examples',async({page})=>{
 await visitor(page);await page.addInitScript(()=>{for(const origin of [location.origin,''])localStorage.setItem('aiadcast.last-login.'+origin,'google');});
 await page.goto('/');await expect(page.getByRole('button',{name:/Google로 계속하기/})).toBeVisible();
 await expect(page.getByText(/광고 이미지 1장 무료/)).toHaveCount(0);
 await page.getByRole('link',{name:'광고 예시 보기'}).click();await expect(page.locator('.guest-home')).toBeVisible();
 await page.getByRole('link',{name:'로그인',exact:true}).click();await expect(page.getByRole('button',{name:/Google로 계속하기/})).toBeVisible();
});
test('a signed-in member gets the studio home, not the guest home',async({page})=>{
 const session=mockSession('guest-home-member');await protectedScreen(page,session);
 for(const route of ['/#home','/#examples']){await page.goto('about:blank');await page.goto(route);await expect(page.locator('.app-header')).toBeVisible();await expect(page.locator('.guest-home')).toHaveCount(0);}
});
test.describe('an English phone',()=>{
 test.use({locale:'en-US'});
 test('reads the same guest home in English',async({page})=>{
  await visitor(page);await page.goto('/');
  await expect(page.getByRole('heading',{level:1,name:'Turn one product photo into an ad'})).toBeVisible();
  await expect(page.getByText('New members get 1 free ad image',{exact:true})).toBeVisible();
 });
});
