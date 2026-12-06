import {test,expect,type Page} from '@playwright/test';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {starterProject,prepareCampaign} from '../src/consumer-campaign';
import {selectCreationIndustry} from './helpers/industry';
import {generationMatchKey} from '../src/generation-match';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
import {reloadDraft} from './helpers/workspace';
const bytes=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="#f6f0e8"/><text x="60" y="95" font-size="30">MOCK AD · MANUAL POSITIONS · NO AI ANALYSIS</text><path d="M250 600 L700 600 L800 350 L350 350Z" fill="#c8a179"/><path d="M250 600 L700 600 L700 850 L250 850Z" fill="#a27e58"/></svg>')).png().toBuffer(),hash=createHash('sha256').update(bytes).digest('hex');
async function setup(page:Page,language:'ko'|'en',mode:'main'|'inset',supported=true,lost=false){
 const owner='manual-dimension-owner';await protectedScreen(page,mockSession(owner));await page.addInitScript(l=>localStorage.setItem('aiadcast.ui-language',l),language);
 let p=starterProject('boxes');p.locale=language;p.format='1:1';p.productName='Manual dimension fixture';p.productProfile={...p.productProfile,specType:'rectangular',material:'Source product'};p.dimensions={...p.dimensions,width:'364',depth:'266',height:'30.23',visible:true,displayUnit:'mm'};p.product={name:'reference.png',data:'data:image/png;base64,'+bytes.toString('base64'),width:1000,height:1000,sha256:hash};
 const annotation={method:'manual' as const,mode,snapshot:''};
 // Prepare the selected layout, then restore the saved manual annotation method.
 p=prepareCampaign({...p,dimensionAnnotation:annotation});
 p.dimensionAnnotation=annotation;
 expect(p.dimensions.visible).toBe(true);
 const state={posts:0,accepts:0,analysis:0,job:null as any,request:null as any,requests:[] as any[],jobs:[] as any[],reads:0};const wallet={available:5,reserved:0,kind:'test'};
 await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;if(path==='/api/auth/session')return route.fallback();
 if(path==='/api/status')return route.fulfill({json:{generation:{enabled:true,manualDimensionOverlay:supported,photoPurposes:true,aiDimensionDisplay:true},wallet,budget:{limitMicros:5000000,spentMicros:0,heldMicros:0}}});
 if(path==='/api/dimension-analysis'){state.analysis++;return route.fulfill({status:500,json:{error:{code:'FORBIDDEN_TEST_ANALYSIS'}}});}
 if(path==='/api/generations'&&req.method()==='POST'){state.posts++;const body=req.postDataJSON(),r=normalizeGenerationRequest(body.request);state.request=r;state.requests.push(body);state.job={id:'manual-dimension-fixture-'+state.posts,projectId:body.projectId,requestIds:[body.requestId],state:'ready',mode:'creative',sourceHash:hash,createdAt:'2026-10-25T00:00:00.000Z',model:'fixture',artifactId:hash,composition:'complete-ad',compositionKey:r.output.compositionKey,artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+bytes.toString('base64'),width:1000,height:1000,role:'creative'},marketingPlan:r.marketingPlan};state.jobs.push(state.job);if(lost&&state.posts===1)return route.abort('failed');return route.fulfill({json:{job:state.job,wallet}});}
 if(path.endsWith('/accept')){state.accepts++;state.job.state='accepted';return route.fulfill({json:{job:state.job,wallet}});}
 if(path==='/api/generations'){state.reads++;return route.fulfill({json:{jobs:state.jobs}});}
 if(path.startsWith('/api/generations/')){state.reads++;return route.fulfill({json:{job:state.jobs.find(j=>j.id===path.split('/').at(-1)),wallet}});}
 return route.fulfill({json:{}});});
 await restoreOwnedWorkspace(page,p,owner);const options=page.locator('.new-ad-options');if(!await options.evaluate(e=>(e as HTMLDetailsElement).open))await options.locator(':scope > summary').click();await page.locator('.generate-button').click();return {state,p,owner};
}
async function storedDraft(page:Page,owner:string){return page.evaluate(owner=>new Promise<any>((resolve,reject)=>{const r=indexedDB.open('aiadcast-workspace-drafts',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('drafts').objectStore('drafts').get(owner);q.onsuccess=()=>{db.close();resolve(q.result.editor);};q.onerror=()=>reject(q.error);};}),owner);}
type Language = 'ko' | 'en';
type Placement = 'main' | 'inset';

async function confirmAndAccept(page: Page, language: Language, mode: Placement) {
 const ko = language === 'ko';
 const panel = page.locator('.manual-dimension-panel');
 const accept = page.getByRole('button', {name: ko ? '사용확정' : 'Accept', exact: true});
 await expect(panel).toBeVisible();
 await expect(accept).toBeDisabled();
 const surface = panel.locator('.manual-point-surface');
 async function mark(x: number, y: number) {
  const bounds = await surface.boundingBox();
  if (!bounds) throw new Error('Dimension reference image is unavailable');
  await surface.click({position: {x: Math.round(bounds.width * x), y: Math.round(bounds.height * y)}});
 }
 if (mode === 'inset') {
  await panel.getByRole('button', {name: ko ? '작은 사진의 상품 영역 선택' : 'Select inset product area'}).click();
  await mark(.15, .15);
  await mark(.94, .95);
  const placement = panel.getByRole('spinbutton');
  // Commit the same atomic input event as a pasted numeric value. Avoid the
  // separate focus/select/insert commands, which can race React's controlled
  // field updates while persisting the preceding inset coordinate.
  const setPlacement=(i:number,value:number)=>placement.nth(i).evaluate((element,value)=>{
   const input=element as HTMLInputElement;
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,String(value));
   input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertReplacementText',data:String(value)}));
  },value);
  await expect(placement.nth(2)).toHaveValue('34');
  await setPlacement(2,75);
  await expect(panel.getByText(ko?'작은 사진이 광고 안에 들어가도록 설정해주세요.':'Keep the inset inside the ad.',{exact:true})).toBeVisible();
  await expect(placement.nth(2)).toHaveValue('34');
  for (const [i, value] of [15,10,75,80].entries()) {
   await setPlacement(i,value);
   await expect(placement.nth(i)).toHaveValue(String(value));
   await expect.poll(async () => (await storedDraft(page,'manual-dimension-owner')).dimensionAnnotation.manual?.inset?.[i]).toBe(value / 100);
  }
 }
 // The square fixture has a long front edge, a slanted right edge and a vertical front edge.
 const points = [[.25,.60],[.70,.60],[.70,.60],[.80,.35],[.25,.60],[.25,.85]];
 for (const [index, [x,y]] of points.entries()) {
  await mark(x,y);
  await expect(panel.locator('.manual-point')).toHaveCount(index + 1);
 }
 await panel.getByRole('checkbox').click();
 await expect(panel.getByRole('checkbox')).toBeChecked();
 await panel.getByRole('button', {name: ko ? '위치 확인' : 'Confirm positions', exact: true}).click();
 await accept.click();
 await expect(page.locator('.accepted-ad')).toBeVisible();
}

async function download(page: Page, language: Language, original = false) {
 const ko = language === 'ko';
 const section = page.locator('.accepted-ad');
 const name = original ? (ko ? '원본 광고 저장 · 사진 규격 표시 없음' : 'Save original ad · no added photo dimensions')
                       : (ko ? '이미지 저장 · 공유' : 'Save / share image');
 const pending = page.waitForEvent('download');
 await section.getByRole('button', {name, exact: true}).click();
 if (!original && await page.evaluate(() => typeof navigator.canShare === 'function')) {
  await section.getByRole('button', {name: ko ? '이미지 저장' : 'Save image', exact: true}).click();
 }
 const result = await pending;
 if (original) expect(result.suggestedFilename()).toBe('aiadcast-original-unannotated.png');
 return readFile((await result.path())!);
}

for (const language of ['ko','en'] as const) for (const mode of ['main','inset'] as const) {
 test(`confirmed ${mode} annotations are exported and survive reload (${language})`, async ({page}, info) => {
  const {state,owner} = await setup(page,language,mode);
  await expect(page.locator('.generation-ad-preview')).toBeVisible();
  expect(state.request.output).toMatchObject({manualDimensionBase:true,showDimensions:false,showDimensionLines:false});
  expect(state.request.dimensionDisplay).toBeUndefined();
  await confirmAndAccept(page,language,mode);
  const png = await download(page,language);
  const result = page.locator('.accepted-ad');
  const canvas = await result.locator('canvas').evaluate((c:HTMLCanvasElement)=>c.toDataURL('image/png'));
  expect(png.equals(Buffer.from(canvas.split(',')[1],'base64'))).toBe(true);
  expect(png.equals(bytes)).toBe(false);
  const saved = await storedDraft(page,owner);
  expect(saved.dimensionAnnotation.manual.confirmed).toBe(true);
  await reloadDraft(page);
  expect((await download(page,language)).equals(png)).toBe(true);
  const preserved = await storedDraft(page,owner);
  expect(preserved.dimensionAnnotation).toEqual(saved.dimensionAnnotation);
  expect(preserved.dimensions).toEqual(saved.dimensions);
  expect(preserved.generated.asset).toEqual(saved.generated.asset);
  for (const width of [320,390,768]) {
   await page.setViewportSize({width,height:900});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
   await result.screenshot({path:info.outputPath(`saved-${mode}-${language}-${width}.png`)});
  }
  expect(state).toMatchObject({posts:1,accepts:1,analysis:0});
 });
}
test('unsupported server blocks manual base before generation and leaves the draft',async({page})=>{const {state}=await setup(page,'ko','main',false);await expect(page.getByRole('alert')).toBeVisible();expect(state.posts).toBe(0);expect(state.analysis).toBe(0);});

for(const language of ['ko','en'] as const)test(`lost response to manual export then edited request stays distinct (${language})`,async({page},info)=>{
 const {state}=await setup(page,language,'main',true,true);const ko=language==='ko';
 await expect(page.locator('.generation-ad-preview')).toBeVisible();
 expect(state.posts).toBe(1);expect(state.reads).toBeGreaterThan(0);
 await confirmAndAccept(page,language,'main');
 const exported=await download(page,language,true);expect(exported.equals(bytes)).toBe(true);
 await reloadDraft(page);expect((await download(page,language,true)).equals(exported)).toBe(true);
 const originalJob=structuredClone(state.jobs[0]);
 const quote={unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'};
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,creditQuote:quote},wallet:{available:0,reserved:0,credits:{available:30,reserved:0}},budget:{limitMicros:5000000}}}));
 let batchId='';
 await page.route('**/api/generations',async route=>{
  if(route.request().method()!=='POST')return route.fallback();
  const body=route.request().postDataJSON(), request=normalizeGenerationRequest(body.request);
  batchId=body.batch.id;
  state.posts++;state.requests.push(body);
  state.jobs.push({...originalJob,id:'revised-manual-job',projectId:batchId+'-1',state:'ready',requestId:batchId,requestIds:[batchId],
   requestFingerprint:createHash('sha256').update(generationMatchKey(request)).digest('hex'),compositionKey:request.output.compositionKey});
  return route.fulfill({status:202,json:{id:batchId}});
 });
 await page.route('**/api/ad-batches/*',r=>r.fulfill({json:{id:batchId,jobs:state.jobs.slice(1).map(j=>({...j,artifact:null}))}}));
 await page.getByRole('button',{name:ko?'입력 내용 수정':'Edit details',exact:true}).click();
 const form=page.locator('.consumer-create');
 await selectCreationIndustry(form,'boxes');
 const description='Changed factual material for a distinct request';
 await form.getByRole('textbox',{name:ko?'상세설명':'Description',exact:true}).fill(description);
 await form.getByRole('button',{name:ko?'광고 생성':'Generate ad',exact:true}).click();
 const consent=page.getByRole('dialog');
 await expect(consent).toBeVisible();
 expect(state.posts).toBe(1);
 await consent.getByRole('button',{name:ko?'확인':'Confirm',exact:true}).click();
 await expect.poll(()=>state.posts).toBe(2);
 expect(state.requests[1].requestId).toBe(batchId);
 expect(batchId).not.toBe(state.requests[0].requestId);
 expect(state.requests[1].request.productProfile.material).not.toBe(state.requests[0].request.productProfile.material);
 expect(state.jobs[0]).toEqual(originalJob);expect(state.jobs[0].state).toBe('accepted');
 expect(state.jobs[1].id).not.toBe(originalJob.id);
 expect(state.jobs[1].state).toBe('ready');expect(state.accepts).toBe(1);expect(state.analysis).toBe(0);
});

for (const language of ['ko','en'] as const) for (const mode of ['main','inset'] as const) {
 test(`original export preserves source bytes after ${mode} position review (${language})`, async ({page}) => {
  const {state} = await setup(page,language,mode);
  const original = page.getByRole('button',{name:language==='ko'?'원본 광고 저장 · 사진 규격 표시 없음':'Save original ad · no added photo dimensions',exact:true});
  await expect(page.locator('.manual-dimension-panel')).toBeVisible();
  await expect(original).toHaveCount(0);
  await confirmAndAccept(page,language,mode);
  expect((await download(page,language,true)).equals(bytes)).toBe(true);
  await reloadDraft(page);
  expect((await download(page,language,true)).equals(bytes)).toBe(true);
  expect(state).toMatchObject({posts:1,accepts:1,analysis:0});
 });
}
