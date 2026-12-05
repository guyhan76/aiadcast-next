import galleryAds from '../src/assets/home-ad-gallery.json' with {type:'json'};
import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('protected-lookbook-rotation'));});

test('home gallery title and bounds align with the creation choices at a one rem gap',async({page})=>{
 await page.goto('/');
 const gallery=page.getByRole('region',{name:'원페이지 광고 예시',exact:true});
 await expect(gallery.getByText('원페이지 광고 예시',{exact:true})).toBeVisible();
 const layout=await gallery.evaluate(section=>{
  const galleryBounds=section.getBoundingClientRect();
  const choices=document.querySelector('.creation-choices')!;
  const card=choices.querySelector('a')!.getBoundingClientRect();
  return {
   gapRem:(galleryBounds.top-choices.getBoundingClientRect().bottom)/parseFloat(getComputedStyle(document.documentElement).fontSize),
   leftOffset:galleryBounds.left-card.left,
   rightOffset:galleryBounds.right-card.right,
  };
 });
 expect(layout.gapRem).toBeCloseTo(1,1);
 expect(layout.leftOffset).toBeCloseTo(0,1);
 expect(layout.rightOffset).toBeCloseTo(0,1);
});

test('lookbook advances in order every five seconds and supports pause, manual selection and resume',async({page})=>{
 await page.emulateMedia({reducedMotion:'no-preference'});await page.clock.install();await page.goto('/');
 const gallery=page.locator('.home-showcase');await gallery.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
 await expect(gallery.locator('.campaign-navigation > span')).toHaveAttribute('aria-live','off');
 for(const {key} of [...galleryAds.slice(1),galleryAds[0]]){await page.clock.runFor(5000);await expect(gallery.locator('.campaign-preview figure')).toHaveAttribute('data-campaign',key);}
 await gallery.getByRole('button',{name:'자동 넘김 일시정지',exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(9000);await expect(gallery.locator('.campaign-preview figure')).toHaveAttribute('data-campaign',galleryAds[0].key);
 await gallery.getByRole('button',{name:'다음 광고',exact:true}).click();await gallery.getByRole('button',{name:'다음 광고',exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(5000);await expect(gallery.locator('.campaign-preview figure')).toHaveAttribute('data-campaign',galleryAds[2].key);
 await gallery.getByRole('button',{name:'자동 넘김 시작',exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(5000);await expect(gallery.locator('.campaign-preview figure')).toHaveAttribute('data-campaign',galleryAds[3].key);
 await page.goto('/#projects');await expect(gallery).toBeHidden();await page.clock.runFor(12000);await page.goBack();await expect(gallery.locator('.campaign-preview figure')).toHaveAttribute('data-campaign',galleryAds[3].key);
});

test('reduced-motion preference leaves the carousel still until the user starts it',async({page})=>{
 await page.clock.install();await page.goto('/');const gallery=page.locator('.home-showcase');await gallery.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
 await expect(gallery.getByRole('button',{name:'자동 넘김 시작',exact:true})).toBeVisible();await page.clock.runFor(9000);await expect(gallery.locator('.campaign-preview figure')).toHaveAttribute('data-campaign',galleryAds[0].key);
 await gallery.getByRole('button',{name:'자동 넘김 시작',exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(5000);await expect(gallery.locator('.campaign-preview figure')).toHaveAttribute('data-campaign',galleryAds[1].key);
});

