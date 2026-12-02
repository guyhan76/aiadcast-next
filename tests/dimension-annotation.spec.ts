import {test,expect,type Page} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('protected-dimension-annotation'));});
import sharp from 'sharp';
import {starterProject,prepareCampaign} from '../src/consumer-campaign';
import {annotationSnapshot} from '../src/dimension-annotation';
import type {Project} from '../src/model';
const owner='protected-dimension-annotation';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {reloadDraft} from './helpers/workspace';
const bytes=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#f4f0e8"/><text x="80" y="85" font-size="26">MOCK AD - NO AI ANALYSIS</text><path d="M96 300 L288 300 L384 220 L192 220Z" fill="#cca878"/><path d="M96 300 L288 300 L288 500 L96 500Z" fill="#b69163"/><path d="M288 300 L384 220 L384 400 L288 500Z" fill="#967346"/><text x="80" y="870" font-size="25">Price 19,800 KRW</text></svg>')).png().toBuffer(),hash=createHash('sha256').update(bytes).digest('hex');
const proposal=()=>({located:true,product:[.1,.2,.4,.35],axes:{width:[[.12,.5],[.36,.5]],depth:[[.36,.5],[.48,.4]],height:[[.48,.4],[.48,.22]]},protectedText:[[.1,.04,.8,.08],[.1,.82,.8,.08]],existingAnnotations:[],inset:[.65,.35,.3,.4]});
async function setup(page:Page,{available=true,fail=false,delay=false,missing=false,prelocated=false,historicalIntent='none' as 'none'|'main'|'inset',reviewOnly=false,dimensions=['300','200','100'],mode='none' as 'none'|'main'|'inset'}={}){
 let generations=0,analyses=0,accepts=0,job:any,release:(()=>void)|undefined;
 await page.route('**/api/**',async route=>{if(new URL(route.request().url()).pathname==='/api/auth/session')return route.fallback();
  const r=route.request(),path=new URL(r.url()).pathname,wallet={available:5,reserved:0,kind:'test'};let data:any={};
  if(path==='/api/status')data={generation:{enabled:true,photoPurposes:true},wallet,budget:{limitMicros:1000000,spentMicros:0,heldMicros:0}};
  else if(path==='/api/dimension-analysis'){
   if(r.method()==='GET')data={available,scope:'approved-reference-evaluation',reason:available?null:'REFERENCES_NOT_VERIFIED'};
   else{analyses++;expect(r.postDataJSON().source.sha256).toBe(hash);if(delay)await new Promise<void>(resolve=>release=resolve);if(fail)return route.fulfill({status:409,json:{error:{code:'DIMENSION_LOCATION_UNCERTAIN'}}});data={sourceHash:hash,proposal:missing?undefined:proposal(),verified:false};}
  }else if(path==='/api/generations'&&r.method()==='POST'){
   generations++;const body=r.postDataJSON();if(mode!=='none')expect(body.request.output.showDimensions).toBe(false);job={id:'annotation-fixture',projectId:body.projectId,requestIds:[body.requestId],state:'ready',mode:'creative',sourceHash:body.source.sha256,createdAt:'2026-10-17T00:00:00.000Z',model:'fixture',artifactId:hash,composition:'complete-ad',compositionKey:body.request.output.compositionKey,artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+bytes.toString('base64'),width:800,height:1000,role:'creative'},marketingPlan:body.request.marketingPlan};data={job,wallet};
  }else if(path.endsWith('/accept')){accepts++;expect(r.postDataJSON().artifactId).toBe(hash);job.state='accepted';data={job,wallet};}
  else if(path.startsWith('/api/generations/'))data={job,wallet};else if(path==='/api/generations')data={jobs:job?[job]:[]};else if(path==='/api/account/capabilities')data={email:{enabled:false},checkout:{enabled:false}};
  await route.fulfill({json:data});
 });
 // The current creation form offers AI labels. Preserve the legacy verified
 // compositor contract by restoring its existing owner-scoped draft instead.
 let draft=starterProject('boxes');draft.productName='박스 규격';draft.productProfile={...draft.productProfile,specType:'rectangular',material:'10개 19,800원'};
 draft.product={name:'source.png',data:'data:image/png;base64,'+bytes.toString('base64'),width:800,height:1000,sha256:hash};
 draft.dimensions={...draft.dimensions,width:dimensions[0],depth:dimensions[1],height:dimensions[2],displayUnit:'mm',visible:true};draft=prepareCampaign(draft);
 draft.dimensionAnnotation={method:'verified',mode,snapshot:prelocated?JSON.stringify({source:hash,dimensions,basis:'outer-body'}):annotationSnapshot(draft),...(prelocated?{proposal:proposal() as NonNullable<Project['dimensionAnnotation']>['proposal']}:{})};
 await restoreOwnedWorkspace(page,draft,owner);
 const entry=page.locator('.new-ad-options');
 if(!await entry.evaluate((el:HTMLDetailsElement)=>el.open))await entry.locator(':scope > summary').click();
 const start=entry.locator('.generate-button');await expect(start).toBeEnabled();await start.click();
 const state={counts:()=>({generations,analyses}),accepts:()=>accepts,release:()=>release?.(),recover:()=>{fail=false;}};
 if(reviewOnly||mode!=='none'&&(!available||missing))return state;
 const accept=page.getByRole('button',{name:'사용확정',exact:true});
 await expect(accept).toBeEnabled();await accept.click();await expect(page.locator('.accepted-ad canvas')).toBeVisible();
 await expect(page.locator('.dimension-annotation')).toHaveCount(0);
 const saved=()=>page.evaluate(scope=>new Promise<Project|undefined>((resolve,reject)=>{
  const open=indexedDB.open('aiadcast-workspace-drafts',1);open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{const db=open.result;const get=db.transaction('drafts').objectStore('drafts').get(scope);
   get.onsuccess=()=>{resolve(get.result?.editor);db.close();};get.onerror=()=>{db.close();reject(get.error);};};
 }),owner);
 await expect.poll(async()=>(await saved())?.generated?.asset.sha256).toBe(hash);
 const restored=(await saved())!;expect(restored.generated?.acceptedAt).toBeTruthy();expect(accepts).toBe(1);
 // The production result intentionally no longer exposes this retired panel.
 // Keep exercising its controls and real renderer with the actual saved ad.
 await page.goto('http://127.0.0.1:5180/tests/fixtures/dimension-annotation.html');
 await page.waitForFunction(()=>typeof (window as any).renderHistoricalAnnotation==='function');
 await page.evaluate(value=>(window as any).renderHistoricalAnnotation(value),historicalIntent==='none'?restored:{
  ...restored,dimensionAnnotation:{method:'verified',mode:historicalIntent,snapshot:annotationSnapshot(restored)}
 });
 return state;
}
async function png(page:Page,original=false){const event=page.waitForEvent('download');await page.getByRole('button',{name:original?'원본 광고 저장 · 사진 규격 표시 없음':'이미지 저장 · 공유',exact:true}).click();if(!original&&await page.locator('.result-export-options').count())await page.getByRole('button',{name:'이미지 저장',exact:true}).click();const file=await event;return readFile((await file.path())!);}
test('automatic-first selection, optional point adjustment, draft restore and both PNG modes need one analysis',async({page},info)=>{
 const state=await setup(page),panel=page.getByRole('region',{name:'광고 안 규격 표시'}),original=await png(page);
 await panel.getByRole('radio',{name:'본제품에 직접 표시',exact:true}).check();await expect(panel.getByRole('button',{name:'위치 수정',exact:true})).toBeVisible();
 const main=await png(page);expect(main.equals(original)).toBe(false);expect(state.counts()).toEqual({generations:1,analyses:1});
 await panel.getByRole('button',{name:'위치 수정',exact:true}).click();const point=panel.getByRole('button',{name:'가로 시작점',exact:true});await point.focus();await point.press('ArrowRight');await panel.getByRole('button',{name:'위치 적용',exact:true}).click();const adjusted=await png(page);expect(adjusted.equals(main)).toBe(false);
 await reloadDraft(page);await expect(panel.getByRole('radio',{name:'본제품에 직접 표시',exact:true})).toBeChecked();expect((await png(page)).equals(adjusted)).toBe(true);
 await panel.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true}).check();const inset=await png(page);expect(inset.equals(adjusted)).toBe(false);expect(state.counts()).toEqual({generations:1,analyses:1});
 await writeFile(info.outputPath('annotation-main-mock.png'),main);await writeFile(info.outputPath('annotation-inset-mock.png'),inset);await page.setViewportSize({width:360,height:900});await panel.screenshot({path:info.outputPath('annotation-controls-360.png')});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await panel.getByRole('radio',{name:'표시 없음',exact:true}).check();expect((await png(page)).equals(original)).toBe(true);expect(state.counts().analyses).toBe(1);
});
test('disabled analysis preserves inset intent and exports only the explicitly labeled original',async({page})=>{
 const state=await setup(page,{available:false}),panel=page.getByRole('region',{name:'광고 안 규격 표시'});
 await expect(panel).toContainText('일반 광고의 유료 분석은 켜져 있지 않습니다');await panel.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true}).check();await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeDisabled();expect((await png(page,true)).equals(bytes)).toBe(true);await panel.getByRole('button',{name:'자동 배치 가능 여부 다시 확인',exact:true}).click();await reloadDraft(page);await expect(panel.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true})).toBeChecked();await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeDisabled();expect(state.counts().analyses).toBe(0);
});
test('failed automatic location keeps original and does not silently retry or switch to manual-first',async({page})=>{
 const state=await setup(page,{fail:true}),panel=page.getByRole('region',{name:'광고 안 규격 표시'}),original=await png(page);
 await panel.getByRole('radio',{name:'본제품에 직접 표시',exact:true}).check();await expect(panel).toContainText('원본 광고는 유지됩니다');await expect(panel.getByRole('button',{name:'위치 수정',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeDisabled();expect((await png(page,true)).equals(bytes)).toBe(true);expect(state.counts().analyses).toBe(1);await reloadDraft(page);await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeDisabled();expect(state.counts().analyses).toBe(1);state.recover();await panel.getByRole('button',{name:'자동 배치 다시 요청',exact:true}).click();await expect(panel.getByRole('button',{name:'위치 수정',exact:true})).toBeVisible();await png(page);expect(state.counts().analyses).toBe(2);
});
test('stopping a pending analysis prevents a late response from changing the ad',async({page})=>{
 const state=await setup(page,{delay:true}),panel=page.getByRole('region',{name:'광고 안 규격 표시'}),original=await png(page);
 await panel.getByRole('radio',{name:'본제품에 직접 표시',exact:true}).check();await expect(panel.getByRole('button',{name:'요청 중단',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeDisabled();await panel.getByRole('button',{name:'요청 중단',exact:true}).click();state.release();await expect(panel.getByRole('radio',{name:'본제품에 직접 표시',exact:true})).toBeChecked();await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeDisabled();expect((await png(page,true)).equals(bytes)).toBe(true);expect(state.counts().analyses).toBe(1);
});

test('historical inset intent restores and only exports composed photo pixels and arrows after location',async({page},info)=>{
 const state=await setup(page,{historicalIntent:'inset',delay:true}),panel=page.getByRole('region',{name:'광고 안 규격 표시'});
 await expect(panel.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true})).toBeChecked();
 await expect(panel.getByRole('button',{name:'요청 중단',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'이미지 저장 · 공유',exact:true})).toBeDisabled();
 expect((await png(page,true)).equals(bytes)).toBe(true);
 await expect.poll(()=>state.counts().analyses).toBe(1);
 state.release();
 await expect(panel.getByRole('button',{name:'위치 수정',exact:true})).toBeVisible();
 const annotated=await png(page),original=await png(page,true);expect(original.equals(bytes)).toBe(true);expect(annotated.equals(original)).toBe(false);
 const image=await sharp(annotated).removeAlpha().raw().toBuffer({resolveWithObject:true});
 // Whole ad is uniformly contained at x=0,y=285,w=1080,h=1350. Inset samples come from the same product crop.
 const pixel=(x:number,y:number)=>{const at=(Math.round(y)*image.info.width+Math.round(x))*image.info.channels;return Array.from(image.data.subarray(at,at+3));};
 expect(pixel(1080*.71,285+1350*.58)).toEqual([182,145,99]);
 let arrows=0;for(let y=285+Math.round(1350*.36);y<285+1350*.69;y++)for(let x=Math.round(1080*.64);x<1080*.96;x++){const c=pixel(x,y);if(c[0]>150&&c[1]<110&&c[2]<60)arrows++;}expect(arrows).toBeGreaterThan(100);
 await reloadDraft(page);await expect(panel.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true})).toBeChecked();expect((await png(page)).equals(annotated)).toBe(true);expect(state.counts()).toEqual({generations:1,analyses:1});await writeFile(info.outputPath('inset-pixels-mock.png'),annotated);
});
test('pre-generation annotation unavailability prevents the paid generation dispatch',async({page})=>{
 const state=await setup(page,{mode:'inset',available:false});
 await expect(page.getByRole('alert')).toContainText('새 AI 생성을 요청하지 않았습니다');
 await expect(page.getByRole('button',{name:'사용확정',exact:true})).toHaveCount(0);
 expect(state.counts()).toEqual({generations:0,analyses:0});
 await page.getByRole('button',{name:'입력 내용 수정',exact:true}).click();
 await expect(page.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true})).toBeChecked();await reloadDraft(page);
 await expect(page.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true})).toBeChecked();expect(state.counts()).toEqual({generations:0,analyses:0});
});

test('missing geometry cannot be accepted as a completed annotated ad and reload does not retry analysis',async({page})=>{
 const state=await setup(page,{mode:'inset',missing:true});
 await expect(page.locator('.dimension-annotation')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'사용확정',exact:true})).toBeDisabled();
 await expect(page.locator('.generation-error')).toContainText('원본 광고는 별도로 보존됩니다');
 await expect(page.getByRole('button',{name:'확대 검수',exact:true})).toBeDisabled();
 await expect(page.locator('.generation-ad-preview')).toHaveCount(0);
 await expect(page.locator('.accepted-ad')).toHaveCount(0);
 page.once('dialog',d=>d.accept());await page.reload();await expect(page.locator('.new-ad-options')).toHaveAttribute('open','');await expect(page.getByRole('button',{name:'사용확정',exact:true})).toBeDisabled();expect(state.counts()).toEqual({generations:1,analyses:0});expect(state.accepts()).toBe(0);
});

// This verifies annotation delivery in the real review/export path, not reconstruction of fixture geometry.
test('500x350x200 direct labels are composed before acceptance and exported from the same reviewed pixels',async({page},info)=>{
 await page.addInitScript(()=>{const original=CanvasRenderingContext2D.prototype.fillText;(window as any).__dimensionText=[];CanvasRenderingContext2D.prototype.fillText=function(text:string,...args:any[]){(window as any).__dimensionText.push(text);return (original as any).call(this,text,...args);};});
 const state=await setup(page,{mode:'main',prelocated:true,reviewOnly:true,dimensions:['500','350','200']});
 await expect(page.locator('.dimension-annotation')).toHaveCount(0);
 const accept=page.getByRole('button',{name:'사용확정',exact:true});await expect(accept).toBeEnabled();expect(state.accepts()).toBe(0);
 const painted=await page.evaluate(()=>(window as any).__dimensionText);for(const value of ['500 mm','350 mm','200 mm'])expect(painted).toContain(value);
 const reviewed=await page.locator('.generation-ad-preview').getAttribute('src');await page.locator('.generation-result').screenshot({path:info.outputPath('500x350x200-direct-review-mock.png')});
 await accept.click();await expect.poll(state.accepts).toBe(1);
 const exported=await png(page);expect(exported.equals(Buffer.from(reviewed!.split(',')[1],'base64'))).toBe(true);expect(state.counts()).toEqual({generations:1,analyses:0});await writeFile(info.outputPath('500x350x200-direct-labels-mock.png'),exported);
});
