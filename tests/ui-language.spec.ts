import {mockQuotedServiceSubmission} from './helpers/quoted-service-submission';
import {selectCreationIndustry} from './helpers/industry';
import {reloadDraft} from './helpers/workspace';
import {openWorkspaceMenu} from './helpers/workspace-menu';
import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await protectedScreen(page,mockSession('protected-ui-language'));});
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';

test.describe('Independent Korean and English interface',()=>{
 test.use({locale:'en-US'});
 test('uses browser language, persists the choice and keeps navigation readable on mobile',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('heading',{name:'What would you like to create?',exact:true})).toBeVisible();
  await openWorkspaceMenu(page);
  await page.getByRole('dialog',{name:'Menu',exact:true}).getByRole('combobox',{name:'App language',exact:true}).selectOption('ko');
  await page.getByRole('button',{name:'메뉴 닫기',exact:true}).click();
  await expect(page.getByRole('heading',{name:'어떤 광고를 만들까요?',exact:true})).toBeVisible();
  await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','ko');
  await openWorkspaceMenu(page);
  await page.getByRole('dialog',{name:'메뉴',exact:true}).getByRole('combobox',{name:'앱 언어',exact:true}).selectOption('en');
  await page.getByRole('button',{name:'Close menu',exact:true}).click();
  for(const route of ['home','create','projects','guide']){
   await page.goto('/#'+route);
   for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth),`${route} at ${width}`).toBeLessThanOrEqual(width);}
  }
  expect(errors).toEqual([]);
 });
 test('finds industries in English and keeps the chosen ad language independent of the UI',async({page})=>{
  const submit=await mockQuotedServiceSubmission(page);
  await page.goto('/#home');await page.locator('.creation-choices a[href="#create"]').click();
  const wizard=page.locator('.create-page');
  await selectCreationIndustry(wizard,'yoga');
  await wizard.getByLabel(/^(Product name|Service name)$/,{exact:true}).fill('Studio Bloom');
  await wizard.getByRole('textbox',{name:'Description',exact:true}).fill('Small-group yoga classes');


  await expect(wizard.getByRole('combobox',{name:'Ad copy language',exact:true})).toHaveValue('en');
  await wizard.getByRole('combobox',{name:'Ad copy language',exact:true}).selectOption('ko');
  await openWorkspaceMenu(page);await page.getByRole('dialog',{name:'Menu',exact:true}).getByRole('combobox',{name:'App language',exact:true}).selectOption('ko');await page.getByRole('button',{name:'메뉴 닫기',exact:true}).click();
  await openWorkspaceMenu(page);await page.getByRole('dialog',{name:'메뉴',exact:true}).getByRole('combobox',{name:'앱 언어',exact:true}).selectOption('en');await page.getByRole('button',{name:'Close menu',exact:true}).click();
  await expect(wizard.getByRole('combobox',{name:'Ad copy language',exact:true})).toHaveValue('ko');
  await wizard.locator('input[type=file]').first().setInputFiles({name:'studio.png',mimeType:'image/png',buffer:await sharp({create:{width:400,height:300,channels:4,background:'#b87844'}}).png().toBuffer()});
  await submit();
  await expect(page).toHaveURL(/#studio$/);await page.goto('/#editor');
  await page.locator('#publishing-tools > summary').click();const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save campaign brief',exact:true}).click();
  const brief=JSON.parse(await readFile((await (await download).path())!,'utf8'));
  expect(brief.request.output.locale).toBe('ko');expect(brief.request.productName).toBe('Studio Bloom');
  expect(brief.request.productProfile.category).toBe('yoga');expect(brief.request.specifications).toEqual([]);
  expect(brief.guide.input.category).toBe('yoga');expect(brief.guide.input.locale).toBe('ko');expect(brief.guide.target.label).toContain('요가');
 });
 test('English quick-edit examples remain usable without a paid AI call',async({page})=>{
  await page.goto('/#studio');await page.locator('.editor-details > summary').click();
  await page.locator('#creative-tools > summary').click();const director=page.getByRole('region',{name:'Describe your ad',exact:true});
  await director.getByRole('button',{name:'Change background color',exact:false}).click();
  await expect(director.getByRole('textbox',{name:'Your ad idea or change request'})).toHaveValue('Set the background to black');
  await director.getByRole('button',{name:'Save request',exact:true}).click();
  await director.getByRole('button',{name:'Apply change',exact:true}).click();
  await expect(director.getByText('Quick edit applied',{exact:true})).toBeVisible();
 });
 test('Android back saves changed edits before leaving the editor and allows exit at home',async({page})=>{
  await page.goto('/');
  expect(await page.evaluate(()=>window.dispatchEvent(new CustomEvent('aiadcast-native-back',{cancelable:true})))).toBe(true);
  const projects=page.locator('.mobile-app-nav a[href="#projects"]');
  const home=page.getByRole('heading',{name:'What would you like to create?',exact:true});
  const back=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('aiadcast-native-back',{cancelable:true})));
  await projects.click();await expect(page).toHaveURL(/#projects$/);
  await expect(projects).toHaveAttribute('aria-current','page');
  await page.evaluate(()=>{location.hash='editor';});await page.locator('.editor-details > summary').click();
  const name=page.getByRole('textbox',{name:'Project name',exact:true});
  await name.fill('Back navigation draft');
  // The undo state proves React processed the input, not just that a browser
  // replaced the field's DOM value before the synthetic native back event.
  await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeEnabled();
  await expect(name).toHaveValue('Back navigation draft');
  expect(await back()).toBe(false);
  await expect(page).toHaveURL(/#projects$/);
  await expect(projects).toHaveAttribute('aria-current','page');
  // Unaccepted drafts remain recoverable in the editor, separate from accepted ads.
  await expect(page.locator('.project-tile').filter({hasText:'Back navigation draft'})).toHaveCount(0);
  expect(await back()).toBe(false);
  await expect(page).toHaveURL(/#home$/);
  await expect(home).toBeVisible();
  expect(await back()).toBe(true);
  // Exercise a real reload, respecting the browser's pending-draft guard.
  await reloadDraft(page);
  await expect(home).toBeVisible();
  await page.evaluate(()=>{location.hash='editor';});
  await page.locator('.editor-details > summary').click();
  await expect(page.getByRole('textbox',{name:'Project name',exact:true})).toHaveValue('Back navigation draft');
 });
});

