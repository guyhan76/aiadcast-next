import galleryAds from '../src/assets/home-ad-gallery.json' with {type:'json'};
import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('protected-lookbook-rotation'));});

test('lookbook advances in order every five seconds and supports pause, manual selection and resume',async({page})=>{
 await page.emulateMedia({reducedMotion:'no-preference'});await page.clock.install();await page.goto('/');
 const gallery=page.locator('.home-showcase');await gallery.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
 await expect(gallery.locator('.campaign-navigation > span')).toHaveAttribute('aria-live','off');
 for(const name of [...galleryAds.slice(1),galleryAds[0]].map(ad=>ad.label[0])){await page.clock.runFor(5000);await expect(gallery.getByRole('tab',{name,exact:true})).toHaveAttribute('aria-selected','true');}
 await gallery.getByRole('button',{name:'자동 넘김 일시정지',exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(9000);await expect(gallery.getByRole('tab',{name:galleryAds[0].label[0],exact:true})).toHaveAttribute('aria-selected','true');
 await gallery.getByRole('tab',{name:galleryAds[2].label[0],exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(5000);await expect(gallery.getByRole('tab',{name:galleryAds[2].label[0],exact:true})).toHaveAttribute('aria-selected','true');
 await gallery.getByRole('button',{name:'자동 넘김 시작',exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(5000);await expect(gallery.getByRole('tab',{name:galleryAds[3].label[0],exact:true})).toHaveAttribute('aria-selected','true');
 await page.goto('/#projects');await expect(gallery).toBeHidden();await page.clock.runFor(12000);await page.goBack();await expect(gallery.getByRole('tab',{name:galleryAds[3].label[0],exact:true})).toHaveAttribute('aria-selected','true');
});

test('reduced-motion preference leaves the carousel still until the user starts it',async({page})=>{
 await page.clock.install();await page.goto('/');const gallery=page.locator('.home-showcase');await gallery.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
 await expect(gallery.getByRole('button',{name:'자동 넘김 시작',exact:true})).toBeVisible();await page.clock.runFor(9000);await expect(gallery.getByRole('tab',{name:galleryAds[0].label[0],exact:true})).toHaveAttribute('aria-selected','true');
 await gallery.getByRole('button',{name:'자동 넘김 시작',exact:true}).click();await page.mouse.move(0,0);await page.clock.runFor(5000);await expect(gallery.getByRole('tab',{name:galleryAds[1].label[0],exact:true})).toHaveAttribute('aria-selected','true');
});

