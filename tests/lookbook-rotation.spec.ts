import galleryAds from '../src/assets/home-ad-gallery.json' with {type:'json'};
import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('protected-lookbook-rotation'));});

test('home gallery has its one-page title and sits one rem below the creation choices',async({page})=>{
 await page.goto('/');
 const gallery=page.getByRole('region',{name:'원페이지 광고 예시',exact:true});
 await expect(gallery.getByText('원페이지 광고 예시',{exact:true})).toBeVisible();
 const spacing=await gallery.evaluate(section=>{
  const choices=document.querySelector('.creation-choices')!;
  return (section.getBoundingClientRect().top-choices.getBoundingClientRect().bottom)
    /parseFloat(getComputedStyle(document.documentElement).fontSize);
 });
 expect(spacing).toBeCloseTo(1,1);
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

