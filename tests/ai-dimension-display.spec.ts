import {selectCreationIndustry} from './helpers/industry';
// Korean UI scenarios explicitly select Korean; English cases override this choice.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));});
import {test,expect,type Page} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await protectedScreen(page,mockSession('protected-ai-dimension-display'));});
import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {reloadDraft} from './helpers/workspace';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
import {generationMatchKey} from '../src/generation-match';
import {starterProject,prepareCampaign} from '../src/consumer-campaign';
const bytes=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="864" height="1536"><rect width="864" height="1536" fill="#eee8dc"/><text x="70" y="120" font-size="32">MOCK AI DISPLAY - NOT A LIVE RESULT</text><path d="M180 420 L540 420 L660 300 L300 300Z" fill="#bf9a64"/><path d="M180 420 L540 420 L540 800 L180 800Z" fill="#a98151"/><path d="M540 420 L660 300 L660 680 L540 800Z" fill="#806342"/><path d="M180 870 H540 M710 320 V700 M540 920 L660 800" stroke="#fff" stroke-width="8"/><text x="280" y="930" font-size="38">30 cm</text><text x="590" y="980" font-size="38">20 cm</text><text x="690" y="520" font-size="38">10 cm</text></svg>')).png().toBuffer(),hash=createHash('sha256').update(bytes).digest('hex');
async function setup(page:Page,{supported=true,lost=false,badHash=false}={}){
 const state={posts:0,accepts:0,analyses:0,batchReads:0,batchId:'',job:null as any,request:null as any,review:null as any};
 const wallet={available:0,reserved:0,credits:{available:34,reserved:0},kind:'test'};
 await page.route('**/api/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  if(path==='/api/auth/session')return route.fallback();
  const send=(json:unknown,status=200)=>route.fulfill({json,status});
  if(path==='/api/account/capabilities')return send({email:{enabled:false},checkout:{enabled:false,test:true,currency:'KRW'}});
  if(path==='/api/status')return send({generation:{enabled:true,...(supported?{batchVersion:1,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}:{creditQuote:{unit:'legacy-ticket',amount:1,policy:'legacy-accept-v1'}}),aiDimensionDisplay:supported,photoPurposes:true},wallet:supported?wallet:{available:3,reserved:0,credits:{available:0,reserved:0},kind:'test'},budget:{limitMicros:1000000,spentMicros:0,heldMicros:0}});
  if(path==='/api/dimension-analysis'){state.analyses++;return send({available:false});}
  if(path==='/api/generations'&&request.method()==='POST'){
   state.posts++;const body=request.postDataJSON(),r=normalizeGenerationRequest(body.request);state.request=r;
   expect(body.requestId).toBe(body.batch.id);expect(body.batch.quote.creditsUsed).toBe(5);
   state.batchId=body.batch.id;
   state.job={id:'ai-dimension-fixture',projectId:state.batchId+'-1',requestIds:[body.requestId],state:'ready',mode:'creative',sourceHash:body.source.sha256,createdAt:'2026-10-18T00:00:00.000Z',model:'fixture',creditUnit:'credit-v2',creditCaptured:true,creditCost:5,requestFingerprint:createHash('sha256').update(generationMatchKey(r)).digest('hex'),artifactId:hash,artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+bytes.toString('base64'),width:864,height:1536,role:'creative'},dimensionDisplay:{...r.dimensionDisplay,...(badHash?{inputHash:'a'.repeat(64)}:{})},composition:'complete-ad',compositionKey:r.output.compositionKey,marketingPlan:r.marketingPlan};
   return lost?route.abort('failed'):send({id:state.batchId},202);
  }
  if(path.startsWith('/api/ad-batches/')){
   expect(path).toBe('/api/ad-batches/'+state.batchId);
   state.batchReads++;
   if(lost&&state.batchReads===1)return send({error:{code:'BATCH_NOT_FOUND'}},404);
   return send({id:state.batchId,jobs:[{...state.job,artifact:null}]});
  }
  if(path.endsWith('/accept')){
   state.accepts++;state.review=request.postDataJSON().dimensionReview;
   expect(request.postDataJSON().artifactId).toBe(hash);
   expect(state.review).toEqual({inputHash:state.job.dimensionDisplay.inputHash,artifactHash:hash,values:true,axes:true,complete:true});
   state.job={...state.job,state:'accepted',dimensionReview:state.review};return send({job:state.job,wallet});
  }
  if(path==='/api/generations')return send({jobs:[],wallet});
  if(path==='/api/generations/ai-dimension-fixture')return send({job:state.job,wallet});
  return send({error:{code:'NOT_FOUND'}},404);
 });
 return state;
}

async function input(page:Page,layout='main',locale='ko'){
 const ko=locale==='ko';
 await page.goto('/?lang='+locale+'#create');
 const form=page.locator('.consumer-create');await selectCreationIndustry(form,'boxes');
 await form.getByLabel(ko?'상품명':'Product name',{exact:true}).fill('Dimension test product');
 await form.getByRole('textbox',{name:ko?'상세설명':'Description',exact:true}).fill('Keep the original product material and structure');
 await form.getByLabel(ko?'참조사진 추가':'Add reference photos').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:bytes});
 await form.getByRole('button',{name:ko?'규격 넣기':'Add dimensions',exact:true}).click();
 await form.getByLabel(ko?'규격 단위':'Dimension unit').selectOption('cm');
 for(const [axis,value] of [[ko?'가로':'Width','30'],[ko?'세로':'Depth','20'],[ko?'높이':'Height','10']])await form.getByLabel(axis+' cm',{exact:true}).fill(value);
 await expect(form.getByLabel(ko?'규격 표시 방법':'Dimension display method',{exact:true})).toHaveCount(0);
 await form.getByRole('radio',{name:layout==='main'?(ko?'본제품에 직접 표시':'On the main product'):(ko?'같은 제품 작은 사진에 표시':'On a small product photo'),exact:true}).check();
 return form;
}
async function start(page:Page,form:ReturnType<Page['locator']>,state:Awaited<ReturnType<typeof setup>>,ko=true){
 await form.getByRole('button',{name:ko?'광고 생성':'Generate ad',exact:true}).click();
 const consent=page.getByRole('dialog',{name:ko?'광고 생성 확인':'Confirm generation'});
 await expect(consent.locator('dd')).toHaveText(['34','5','29']);
 expect(state.posts).toBe(0);
 await consent.getByRole('button',{name:ko?'확인':'Confirm',exact:true}).click();
 return page.locator('.batch-results');
}
const acceptDesign=(page:Page,ko=true)=>page.getByRole('button',{name:ko?'시안 확정':'Accept design',exact:true});
const saveDesign=(page:Page,ko=true)=>page.getByRole('button',{name:ko?'선택 저장 (1)':'Save selected (1)',exact:true});
async function download(page:Page){const pending=page.waitForEvent('download');await saveDesign(page).click();return readFile((await(await pending).path())!);}

for(const layout of ['main','inset'])test(`explicit ${layout} AI display preserves intent, uses one general review and exports the same result after reload`,async({page},info)=>{
 const state=await setup(page),form=await input(page,layout);await reloadDraft(page);
 await expect(form.getByLabel('규격 표시 방법',{exact:true})).toHaveCount(0);
 const result=await start(page,form,state);await expect(result.locator('.batch-grid img')).toBeVisible();
 expect(state.request.output).toMatchObject({showDimensions:true,showDimensionLines:true});
 expect(state.request.dimensionDisplay).toMatchObject({layout,method:'ai'});
 expect(state.request.specifications.map((s:any)=>s.value)).toEqual(['300','200','100']);
 await expect(saveDesign(page)).toHaveCount(0);expect(state.accepts).toBe(0);expect(state.analyses).toBe(0);
 await expect(result.getByRole('group',{name:'AI 규격 표시 직접 검수'})).toHaveCount(0);
 await acceptDesign(page).click();await expect(saveDesign(page)).toBeEnabled();
 const before=await download(page);await page.reload();await expect(saveDesign(page)).toBeEnabled();const after=await download(page);
 expect(after).toEqual(before);expect(state.posts).toBe(1);expect(state.accepts).toBe(1);expect(state.analyses).toBe(0);
 await page.screenshot({path:info.outputPath('ai-dimension-'+layout+'-mock.png'),fullPage:true});
});

test('lost creation response recovers one unreviewed result by GET and never regenerates or analyses',async({page})=>{
 const state=await setup(page,{lost:true}),form=await input(page);
 const result=await start(page,form,state);await expect(result.locator('.batch-grid img')).toBeVisible();
 expect(state.batchReads).toBeGreaterThan(1);expect(state.posts).toBe(1);
 const reads=state.batchReads;await page.reload();await expect(result.locator('.batch-grid img')).toBeVisible();
 expect(state.batchReads).toBeGreaterThan(reads);
 await expect(acceptDesign(page)).toBeEnabled();await expect(saveDesign(page)).toHaveCount(0);
 expect(state.posts).toBe(1);expect(state.accepts).toBe(0);expect(state.analyses).toBe(0);
});

test('old server blocks only the unsupported AI display before paid dispatch and keeps inputs',async({page})=>{
 const state=await setup(page,{supported:false});
 let draft=starterProject('boxes');draft.productName='자동 치수선 시험 상품';draft.productProfile={...draft.productProfile,material:'원본 상품 재질과 구조 유지',specType:'rectangular'};
 draft.product={name:'fixture.png',data:'data:image/png;base64,'+bytes.toString('base64'),width:864,height:1536,sha256:hash};
 draft.dimensions={...draft.dimensions,width:'300',depth:'200',height:'100',displayUnit:'cm'};
 draft=prepareCampaign({...draft,dimensionAnnotation:{method:'ai',mode:'inset',snapshot:''}});
 await restoreOwnedWorkspace(page,draft,'protected-ai-dimension-display','studio');
 const startButton=page.locator('.new-ad-options .generate-button');await expect(startButton).toBeEnabled();await startButton.click();
 await expect(page.getByRole('alert')).toContainText('서버가 AI 자동 규격 표시를 지원하지 않습니다');
 expect(state.posts).toBe(0);expect(state.analyses).toBe(0);
 await page.getByRole('button',{name:'입력 내용 수정',exact:true}).click();const form=page.locator('.consumer-create');
 await expect(form.getByRole('radio',{name:'같은 제품 작은 사진에 표시',exact:true})).toBeChecked();
 await expect(form.getByLabel('가로 cm',{exact:true})).toHaveValue('30');
});

test('wrong result input hash cannot reach review acceptance or final image save',async({page})=>{
 const state=await setup(page,{badHash:true}),form=await input(page);
 const result=await start(page,form,state);await expect(result.getByRole('alert')).toContainText('결과를 불러오지 못했습니다');
 await expect(result.locator('.batch-grid img')).toHaveCount(0);
 await expect(acceptDesign(page)).toHaveCount(0);await expect(saveDesign(page)).toHaveCount(0);
 expect(state.accepts).toBe(0);expect(state.posts).toBe(1);expect(state.analyses).toBe(0);
});

for(const mode of ['main','inset'])test(`English ${mode} selection submits once with no manual controls`,async({page})=>{
 const state=await setup(page),form=await input(page,mode,'en');
 await expect(form.getByRole('radio',{name:mode==='main'?'On the main product':'On a small product photo',exact:true})).toBeChecked();
 await expect(form.getByText(/mark two endpoints/)).toHaveCount(0);
 const result=await start(page,form,state,false);await expect(result.locator('.batch-grid img')).toBeVisible();
 await result.getByRole('button',{name:'Enlarge image 1',exact:true}).click();
 const preview=result.getByRole('dialog',{name:'Ad preview'});
 await expect(preview.locator('.manual-dimension-panel')).toHaveCount(0);
 await expect(preview.getByRole('group',{name:'Review AI dimension display'})).toHaveCount(0);
 await preview.getByRole('button',{name:'Close',exact:true}).click();
 await expect(saveDesign(page,false)).toHaveCount(0);
 await acceptDesign(page,false).click();await expect(saveDesign(page,false)).toBeEnabled();
 expect(state.posts).toBe(1);expect(state.accepts).toBe(1);expect(state.request.dimensionDisplay.layout).toBe(mode);expect(state.analyses).toBe(0);
});
