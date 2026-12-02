import {openWorkspaceMenu} from './helpers/workspace-menu';
import {test,expect,type Page} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('protected-showcase-review'));});
import {mkdir,readFile} from 'node:fs/promises';
import campaigns from '../src/assets/home-ad-gallery.json' with {type:'json'};

async function chooseLanguage(page:Page,language:'ko'|'en'){
 await openWorkspaceMenu(page);
 await page.getByRole('combobox',{name:/^(앱 언어|App language)$/}).selectOption(language);
 await page.getByRole('button',{name:/^(메뉴 닫기|Close menu)$/}).click();
}
test('single-file preview embeds all approved home advertisements',async({page})=>{
 expect(campaigns).toHaveLength(24);
 expect(new Set(campaigns.map(campaign=>campaign.key)).size).toBe(24);
 const html=await readFile('release/aiadcast-studio.html','utf8');
 await page.route('**/standalone.html',route=>route.fulfill({contentType:'text/html',body:html}));
 await page.goto('/standalone.html');
 const gallery=page.locator('.home-showcase');await expect(gallery.getByRole('tab')).toHaveCount(campaigns.length);
 await expect(gallery.locator('.showcase-channels li')).toHaveText(['인스타그램','유튜브','홈페이지','블로그','포스터','홍보브로셔']);await expect(gallery.locator('.showcase-ratios li')).toHaveText(['1:1','4:5','3:4','9:16','2:3','16:9','1.91:1']);
 if(page.viewportSize()!.width<600){const boxes=await gallery.locator('.showcase-channels li').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right};}));for(let i=0;i<6;i+=2){expect(Math.abs(boxes[i].y-boxes[i+1].y)).toBeLessThan(2);expect(boxes[i+1].x).toBeGreaterThan(boxes[i].x);}expect(Math.max(...boxes.map(b=>b.right))).toBeLessThanOrEqual(page.viewportSize()!.width);}
 for(const campaign of campaigns){
  await gallery.getByRole('tab',{name:campaign.label[0],exact:true}).click();
  const photo=gallery.locator('figure img');await expect(photo).toHaveAttribute('src',/^data:image\/webp;base64,/);
  await expect.poll(()=>photo.evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBe(campaign.width);
 }
});

test('supplied advertisements keep original ratios, localized navigation and no duplicate overlay copy',async({page},testInfo)=>{
 test.setTimeout(90000);
 await page.goto('/#home');await page.evaluate(()=>document.fonts.ready);
 const gallery=page.locator('.home-showcase');
 await expect(gallery.getByRole('tab')).toHaveCount(campaigns.length);
 for(const [groupIndex,kind] of [...new Set(campaigns.map(c=>c.kind))].entries())
  await expect(gallery.locator('.campaign-category-group').nth(groupIndex).getByRole('tab')).toHaveCount(campaigns.filter(c=>c.kind===kind).length);
 for(const locale of ['ko','en'] as const){
  await chooseLanguage(page,locale);
  await page.evaluate(()=>document.fonts.ready);
  await expect(gallery).toHaveAccessibleName(locale==='ko'?'프리미엄 광고 예시':'Premium ad examples');
  await expect(gallery.getByText(locale==='ko'?'콘셉트 예시':'Concept examples',{exact:true})).toHaveCount(0);
  await expect(gallery.locator('.showcase-provenance')).toHaveCount(0);
  for(const name of (locale==='ko'?['상품','서비스']:['Products','Services']))
   await expect(gallery.getByText(name,{exact:true})).toHaveCount(0);
  const dir=`artifacts/showcase/${testInfo.project.name}-${locale}`;await mkdir(dir,{recursive:true});
  for(const campaign of campaigns){
   const label=campaign.label[locale==='ko'?0:1];await gallery.getByRole('tab',{name:label,exact:true}).click();
   const poster=gallery.locator(`figure[data-campaign="${campaign.key}"]`);
   await expect(poster.locator('img')).toHaveJSProperty('complete',true);
   const img=poster.locator('img');
   await expect(img).toHaveAttribute('alt',campaign.alt[locale==='ko'?0:1]);
   await expect(poster.locator('figcaption')).toHaveCount(0);
   expect(await img.evaluate((el:HTMLImageElement)=>[el.naturalWidth,el.naturalHeight])).toEqual([campaign.width,campaign.height]);
   const tabGeometry=await gallery.getByRole('tab',{name:label,exact:true}).evaluate(el=>el.scrollWidth<=el.clientWidth+1);expect(tabGeometry).toBe(true);
   const box=await img.boundingBox();expect(box).not.toBeNull();
   expect(Math.abs(box!.width/box!.height-campaign.width/campaign.height)).toBeLessThan(.015);
   await poster.screenshot({path:`${dir}/${campaign.key}.png`});
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 }
 await chooseLanguage(page,'ko');
 await gallery.getByRole('tab',{name:campaigns[0].label[0],exact:true}).click();
 await page.screenshot({path:`artifacts/showcase/${testInfo.project.name}-home.png`,fullPage:true});
});

test('keyboard, previous/next and enlarged inspection preserve selected campaign and return focus',async({page})=>{
 await page.goto('/');const gallery=page.locator('.home-showcase');
 await gallery.getByRole('tab',{name:campaigns[0].label[0],exact:true}).focus();await page.keyboard.press('ArrowRight');
 await expect(gallery.getByRole('tab',{name:campaigns[1].label[0],exact:true})).toBeFocused();
 await gallery.getByRole('button',{name:'다음 광고',exact:true}).click();await expect(gallery.getByRole('tab',{name:campaigns[2].label[0],exact:true})).toHaveAttribute('aria-selected','true');
 await gallery.getByRole('button',{name:'이전 광고',exact:true}).click();
 const enlarge=gallery.getByRole('button',{name:campaigns[1].label[0]+' 광고 확대 보기',exact:true});await enlarge.click();
 const dialog=page.getByRole('dialog',{name:campaigns[1].label[0]+' 광고',exact:true});await expect(dialog).toBeVisible();
 await expect(dialog.locator('figure')).toHaveAttribute('data-campaign',campaigns[1].key);
 await expect(dialog.locator('figure figcaption')).toHaveCount(0);
 await dialog.getByRole('button',{name:'확대',exact:true}).click();await expect(dialog.locator('.image-review-content')).toHaveClass(/zoomed/);
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(enlarge).toBeFocused();
 await enlarge.click();
 expect(await page.evaluate(()=>window.dispatchEvent(new CustomEvent('aiadcast-native-back',{cancelable:true})))).toBe(false);
 await expect(dialog).toHaveCount(0);await expect(page).toHaveURL(/#home$/);
});


test('export complete Korean posters for enlarged review',async({browser},testInfo)=>{
 test.skip(testInfo.project.name!=='desktop','Export once at desktop resolution');test.setTimeout(90000);
 const context=await browser.newContext({viewport:{width:1440,height:1100},deviceScaleFactor:2,locale:'ko-KR',reducedMotion:'reduce'});
 try{
  const page=await context.newPage();await protectedScreen(page,mockSession('showcase-export-user'));await page.goto('http://127.0.0.1:4180/?lang=ko#home');await page.evaluate(()=>document.fonts.ready);
  const gallery=page.locator('.home-showcase');await mkdir('artifacts/showcase/posters',{recursive:true});
  for(const campaign of campaigns){
   await gallery.getByRole('tab',{name:campaign.label[0],exact:true}).click();
   const poster=gallery.locator(`figure[data-campaign="${campaign.key}"]`);
   await expect.poll(()=>poster.locator('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(campaign.width);
   await poster.screenshot({path:`artifacts/showcase/posters/${campaign.key}.png`});
  }
 }finally{await context.close();}
});

test('separate portfolio still labels its original concepts and links back to the home examples',async({page})=>{
 await page.goto('/#home');
 await page.getByRole('link',{name:'전체 포트폴리오 보기',exact:true}).click();
 const portfolio=page.locator('.portfolio-page');
 await expect(portfolio.getByRole('heading',{name:'산업별 포트폴리오',exact:true})).toBeVisible();
 await expect(portfolio.locator('.portfolio-card').first().getByText('디자인 콘셉트',{exact:true})).toBeVisible();
 await expect(portfolio.locator('.portfolio-card figure figcaption').first()).toBeVisible();
 await portfolio.getByRole('link',{name:'홈으로',exact:true}).click();
 const gallery=page.locator('.home-showcase');
 await expect(gallery).toBeVisible();
 await expect(gallery.locator('figure figcaption')).toHaveCount(0);
});

test('all 24 sanitized gallery positions are reachable and manual navigation wraps',async({page})=>{
 await page.goto('/#home');const gallery=page.locator('.home-showcase');
 await expect(gallery.getByRole('tab')).toHaveCount(24);
 const previous=gallery.getByRole('button',{name:'이전 광고',exact:true});
 const next=gallery.getByRole('button',{name:'다음 광고',exact:true});
 const figure=gallery.locator('.campaign-preview figure');
 await expect(figure).toHaveAttribute('data-campaign',campaigns[0].key);
 await previous.click();
 await expect(figure).toHaveAttribute('data-campaign',campaigns[23].key);
 await expect(gallery.locator('.campaign-navigation > span')).toContainText('24 / 24');
 await next.click();
 await expect(figure).toHaveAttribute('data-campaign',campaigns[0].key);
 await expect(gallery.locator('.campaign-navigation > span')).toContainText('1 / 24');
});
