import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await protectedScreen(page,mockSession('protected-generation-ui'));});
import type {Page} from '@playwright/test';
import sharp from 'sharp';
import {generatedCompatibilityKey} from '../src/generated';
import {marketingPresentation} from '../src/marketing-presentation';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const originalBytes=await sharp({create:{width:480,height:320,channels:4,background:{r:191,g:87,b:45,alpha:1}}}).png().toBuffer();
const replacementBytes=await sharp({create:{width:480,height:320,channels:4,background:{r:13,g:170,b:92,alpha:1}}}).png().toBuffer();
const generatedBytes=await sharp({create:{width:600,height:400,channels:4,background:{r:25,g:91,b:200,alpha:1}}}).png().toBuffer();
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const originalPhoto={name:'source.png',mimeType:'image/png',buffer:originalBytes};
const expectedArtifactHash=hash(generatedBytes);
type MockJob={id:string;projectId:string;requestIds:string[];state:string;mode:string;sourceHash:string|null;createdAt:string;model:string;artifactId:string;artifact:Record<string,unknown>|null;errorCode:null;marketingPlan:unknown};
async function mockApi(page:Page,{dropResponse=false,corruptArtifact=false}={}){
 const state={generationPosts:0,acceptPosts:0,rejectPosts:0,historyReads:0,lastBody:null as Record<string,any>|null,job:null as MockJob|null,wallet:{available:10,reserved:0,kind:'test'}};
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/**',async route=>{if(new URL(route.request().url()).pathname==='/api/auth/session')return route.fallback();
  const req=route.request(),url=new URL(req.url());
  const respond=(body:unknown,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(url.pathname==='/api/status')return respond({mode:'local-development',commercialReady:false,generation:{enabled:true,model:'gpt-image-2.5-sunburst',reason:null},wallet:state.wallet,budget:{limitMicros:1000000,spentMicros:0,heldMicros:0},assistant:{available:false}});
  if(url.pathname==='/api/generations'&&req.method()==='POST'){
   state.generationPosts++;const body=req.postDataJSON();state.lastBody=body;
   state.wallet={available:9,reserved:1,kind:'test'};
   state.job={id:'generation_fixture_1',projectId:body.projectId,requestIds:[body.requestId],state:'ready',mode:body.request.mode,sourceHash:body.source?.sha256??null,createdAt:'2026-10-10T01:00:00.000Z',model:'gpt-image-2.5-sunburst',artifactId:expectedArtifactHash,artifact:{id:expectedArtifactHash,sha256:corruptArtifact?'c'.repeat(64):expectedArtifactHash,dataUrl:'data:image/png;base64,'+generatedBytes.toString('base64'),width:600,height:400,role:body.request.mode==='original'?'background':'creative'},errorCode:null,marketingPlan:body.request.marketingPlan};
   if(dropResponse)return route.abort('failed');
   return respond({job:state.job,wallet:state.wallet});
  }
  if(url.pathname==='/api/generations'&&req.method()==='GET'){state.historyReads++;return respond({jobs:state.job?[state.job]:[]});}
  if(url.pathname==='/api/generations/generation_fixture_1')return respond({job:state.job,wallet:state.wallet});
  if(url.pathname.endsWith('/accept')){state.acceptPosts++;state.job!.state='accepted';state.wallet={available:9,reserved:0,kind:'test'};return respond({job:state.job,wallet:state.wallet});}
  if(url.pathname.endsWith('/reject')){state.rejectPosts++;state.job!.state='rejected';state.job!.artifact=null;state.wallet={available:10,reserved:0,kind:'test'};return respond({job:state.job,wallet:state.wallet});}
  return respond({error:{code:'TEST_ENDPOINT_NOT_CONFIGURED'}},404);
 });
 await page.goto('/#editor');await page.locator('.editor-details > summary').click();
 await page.locator('.editor-container').getByLabel('참조사진 추가').setInputFiles(originalPhoto);
 const panel=page.getByRole('region',{name:'AI 광고 제작',exact:true});
 await expect(panel).toHaveCount(1);
 await expect(panel.getByText('생성 테스트 연결됨',{exact:true})).toBeVisible();
 return {state,panel};
}
async function backup(page:Page){const event=page.waitForEvent('download');await page.getByRole('button',{name:'프로젝트 백업',exact:true}).click();return JSON.parse(await readFile((await (await event).path())!,'utf8'));}

test('restored original background review preserves source bytes and accepted reapply does not charge twice',async({page})=>{
 const {state,panel}=await mockApi(page);
 // Fresh requests now use creative mode; retain coverage of the original-mode
 // job already paid/reserved before the upgrade without creating a new one.
 const original=await backup(page),requestId='legacy-original-request';
 state.job={id:'generation_fixture_1',projectId:original.id,requestIds:[requestId],state:'ready',mode:'original',sourceHash:original.product.sha256,createdAt:'2026-10-10T01:00:00.000Z',model:'fixture',artifactId:expectedArtifactHash,artifact:{id:expectedArtifactHash,sha256:expectedArtifactHash,dataUrl:'data:image/png;base64,'+generatedBytes.toString('base64'),width:600,height:400,role:'background'},errorCode:null,marketingPlan:undefined};state.wallet={available:9,reserved:1,kind:'test'};
 await page.evaluate(({id,requestId,key})=>localStorage.setItem('protected-generation-ui:aiadcast.pending-generation.'+id,JSON.stringify({projectId:id,jobId:'generation_fixture_1',requestId,key})),{id:original.id,requestId,key:generatedCompatibilityKey(original)});
 page.on('dialog',d=>d.accept());await restoreOwnedWorkspace(page,original,'protected-generation-ui','editor');await page.locator('.editor-details>summary').click();
 await expect(panel.getByText('결과를 확인해주세요',{exact:true})).toBeVisible();
 const accept=panel.getByRole('button',{name:'사용확정',exact:true});await expect(accept).toBeEnabled();expect(state.acceptPosts).toBe(0);await accept.click();
 await expect(panel.getByText('사용 확정한 시안',{exact:true})).toBeVisible();
 const saved=await backup(page);
 expect(Buffer.from(saved.product.data.split(',')[1],'base64')).toEqual(originalBytes);expect(saved.product.sha256).toBe(hash(originalBytes));
 expect(saved.background.image.sha256).toBe(expectedArtifactHash);expect(saved.generated.asset.sha256).toBe(expectedArtifactHash);expect(saved.generated.role).toBe('background');
 expect(saved.generated.sourceHash).toBe(saved.product.sha256);expect(state.job!.sourceHash).toBe(saved.product.sha256);
 await panel.getByRole('button',{name:'저장한 시안 다시 적용',exact:true}).click();
 await expect(panel.getByRole('button',{name:'저장한 시안 다시 적용',exact:true})).toBeEnabled();
 expect(state.generationPosts).toBe(0);expect(state.acceptPosts).toBe(1);expect((await backup(page)).product.data).toBe(saved.product.data);
});

test('accepted creative enables PNG with generated pixels while preserving the original for later edits',async({page})=>{
 const {state,panel}=await mockApi(page);
 await page.getByRole('radio',{name:'새로운 광고 이미지 만들기',exact:true}).check();
 await expect(page.getByRole('button',{name:'AI 시안 확인 후 저장',exact:true})).toBeDisabled();
 await panel.getByRole('button',{name:'AI 새 시안 요청 · 1개',exact:true}).click();
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeEnabled();
 await panel.getByRole('button',{name:'사용확정',exact:true}).click();
 const exportButton=page.getByRole('button',{name:'PNG 내보내기',exact:true});await expect(exportButton).toBeEnabled();
 const event=page.waitForEvent('download');await exportButton.click();const bytes=await readFile((await (await event).path())!);
 const pixel=await sharp(bytes).extract({left:540,top:1010,width:1,height:1}).removeAlpha().raw().toBuffer();expect([...pixel]).toEqual([25,91,200]);
 const saved=await backup(page);expect(saved.generated.role).toBe('creative');expect(saved.generated.asset.sha256).toBe(expectedArtifactHash);expect(Buffer.from(saved.product.data.split(',')[1],'base64')).toEqual(originalBytes);
 await page.getByRole('combobox',{name:'출력 비율',exact:true}).selectOption('4:5');await expect(exportButton).toBeEnabled();expect(state.acceptPosts).toBe(1);
});

test('changing the source while reviewing makes the old visual inapplicable',async({page})=>{
 const {state,panel}=await mockApi(page);
 await panel.locator('.generate-button').click();
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'1 사진 삭제',exact:true}).click();await page.locator('.editor-container').getByLabel('참조사진 추가').setInputFiles({name:'different.png',mimeType:'image/png',buffer:replacementBytes});
 await expect(panel.getByRole('alert')).toContainText('입력이 바뀌었습니다. 새 광고를 생성할 수 있으며 이전 결과와 차감 내역은 유지됩니다.');
 expect(state.generationPosts).toBe(1);
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeDisabled();
 const saved=await backup(page);expect(saved.product.sha256).toBe(hash(replacementBytes));expect(saved.generated).toBeUndefined();expect(state.acceptPosts).toBe(0);
});

test('a lost POST response is recovered through requestIds without another generation POST',async({page})=>{
 const {state,panel}=await mockApi(page,{dropResponse:true});
 await panel.locator('.generate-button').click();
 await expect(panel.getByText('결과를 확인해주세요',{exact:true})).toBeVisible();
 expect(state.historyReads).toBe(2);expect(state.generationPosts).toBe(1);expect(state.acceptPosts).toBe(0);
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeEnabled();await panel.getByRole('button',{name:'사용확정',exact:true}).click();
 await expect(panel.getByText('사용 확정한 시안',{exact:true})).toBeVisible();expect(state.generationPosts).toBe(1);expect(state.acceptPosts).toBe(1);
});

test('rejecting a ready visual restores the test credit without applying the artifact',async({page})=>{
 const {state,panel}=await mockApi(page);
 await panel.locator('.generate-button').click();await expect(panel.locator('.generation-status')).toContainText('테스트 이용권 9');
 await panel.getByRole('button',{name:'시안반려',exact:true}).click();
 await expect(panel.getByText('반려 · 이용권 복원',{exact:true})).toBeVisible();await expect(panel.locator('.generation-status')).toContainText('테스트 이용권 10');
 await expect(panel.locator('.generate-button')).toBeEnabled();
 const saved=await backup(page);expect(saved.generated).toBeUndefined();expect(saved.background.image).toBeNull();expect(state.rejectPosts).toBe(1);expect(state.acceptPosts).toBe(0);
});

test('artifact hash mismatch is detected before accepting a charge',async({page})=>{
 const {state,panel}=await mockApi(page,{corruptArtifact:true});
 await panel.locator('.generate-button').click();
 await expect(panel.getByRole('alert')).toContainText('파일 검증에 실패');
 await expect(panel.locator('.generation-ad-preview')).toHaveCount(0);
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeDisabled();
 expect(state.acceptPosts).toBe(0);expect(state.generationPosts).toBe(1);expect((await backup(page)).generated).toBeUndefined();
});

test('complete ad preview is composed before charging and matches PNG after local dimension edits',async({page})=>{
 const {state,panel}=await mockApi(page);const p=await backup(page);
 p.presentation='campaign';p.generation.mode='creative';p.productName='우체국3호박스';p.productProfile={category:'boxes',specType:'rectangular',material:'크라프트재질로 내구성이 튼튼하고 습기에 강하다. 택배물류 박스에 표준규격. 우체국박스로 믿을 수 있는 든든함. 빠른배송. B골 크라프트재질. 10개 19,800원'};
 p.dimensions={...p.dimensions,width:'340',depth:'250',height:'210',displayUnit:'mm',visible:true};
 p.copy.ko={title:p.productName,description:'박스와 브랜드의 분위기',company:'셀업랩스',contact:'010-5635-6211',email:'selluplabs@gmail.com',website:'https://aiadcast-next.onrender.com'};
 page.on('dialog',d=>d.accept());await page.getByLabel('프로젝트 파일 선택').setInputFiles({name:'postal-box.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))});
 await panel.getByRole('button',{name:'AI 새 시안 요청 · 1개',exact:true}).click();
 const preview=panel.getByRole('img',{name:'광고카피와 상품 정보가 합성된 광고 미리보기',exact:true});await expect(preview).toBeVisible();
 const first=await preview.getAttribute('src');expect(first).not.toBe(state.job!.artifact!.dataUrl);
 expect(await sharp(Buffer.from(first!.split(',')[1],'base64')).metadata()).toMatchObject({width:1080,height:1920});
 expect(state.generationPosts).toBe(1);expect(state.acceptPosts).toBe(0);
 const spec=panel.getByRole('checkbox',{name:'광고에 규격 표시',exact:false});await spec.uncheck();await expect(preview).toHaveCount(0);
 await expect(panel.getByRole('alert')).toContainText('입력이 바뀌었습니다.');
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeDisabled();
 expect(state.generationPosts).toBe(1);expect(state.acceptPosts).toBe(0);
 await spec.check();await expect(preview).toHaveAttribute('src',first!);expect(state.generationPosts).toBe(1);expect(state.acceptPosts).toBe(0);
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeEnabled();await panel.getByRole('button',{name:'사용확정',exact:true}).click();
 const saved=await backup(page);expect(saved.copy.ko.description).toContain('10개 19,800원');expect(saved.copy.ko.contact).toBe('010-5635-6211');
 const event=page.waitForEvent('download');await page.getByRole('button',{name:'PNG 내보내기',exact:true}).click();const bytes=await readFile((await(await event).path())!);
 expect(bytes).toEqual(Buffer.from(first!.split(',')[1],'base64'));expect(state.acceptPosts).toBe(1);expect(state.generationPosts).toBe(1);
});



test('result shows and exports the generation plan, retaining it after product name changes',async({page},info)=>{
 const {state,panel}=await mockApi(page);
 await page.getByRole('textbox',{name:'상품·서비스명',exact:true}).fill('상품 테스트 박스');
 await panel.locator('.generate-button').click();
 await expect(panel.getByRole('button',{name:'사용확정',exact:true})).toBeEnabled();
 await panel.getByRole('button',{name:'사용확정',exact:true}).click();
 await page.getByRole('button',{name:'게시글과 활용 방법 보기',exact:true}).click();
 const guide=page.locator('#publishing-tools details.marketing-analysis');
 await expect(guide).toBeVisible();
 await guide.locator(':scope > summary').click();
 const summary=guide.locator('.marketing-summary');
 await expect(summary).toBeVisible();
 const shown=marketingPresentation(state.lastBody!.request.marketingPlan,'ko');
 await expect(summary.locator('.marketing-keywords li')).toHaveText(shown.keywords);
 const labels={instagram:'인스타그램',website:'홈페이지·상품 상세페이지',blog:'블로그',lookbook:'룩북·상품 소개',brochure:'소개 자료'};
 const channels=shown.channels.filter(c=>c in labels).slice(0,3);
 expect(channels.length).toBeGreaterThan(0);
 await expect(summary.locator('.marketing-channels li strong')).toHaveText(channels.map(c=>labels[c as keyof typeof labels]));
 expect(state.lastBody!.request.marketingPlan.channels).toContain('youtube');
 const saved=await backup(page);expect(saved.generated.marketingPlan).toEqual(state.lastBody!.request.marketingPlan);
 const originalName=saved.generated.marketingPlan.input.name;saved.productName='변경 후 상품명';
 // Import validates image hashes asynchronously and then opens a confirmation dialog.
 // Hold file reading to exercise a slow device without sleeps or larger timeouts.
 await page.evaluate(()=>{const original=File.prototype.text;File.prototype.text=async function(){if(this.name==='changed.json')await new Promise<void>(resolve=>{(window as any).finishPlanImport=resolve;});return original.call(this);};});
 page.on('dialog',d=>d.accept());await page.getByLabel('프로젝트 파일 선택').setInputFiles({name:'changed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
 await expect.poll(()=>page.evaluate(()=>typeof(window as any).finishPlanImport)).toBe('function');
 await expect(page.locator('#main > [role="status"]')).not.toHaveText('프로젝트를 열었습니다.');
 await page.evaluate(()=>(window as any).finishPlanImport());
 await expect(page.locator('#main > [role="status"]')).toHaveText('프로젝트를 열었습니다.');
 await expect(page.getByRole('textbox',{name:'상품·서비스명',exact:true})).toHaveValue('변경 후 상품명');
 await page.getByRole('button',{name:'게시글과 활용 방법 보기',exact:true}).click();
 await expect(page.locator('#publishing-tools')).toHaveAttribute('open','');
 const publishing=page.locator('#publishing-guide');
 await expect(publishing).toContainText('생성 당시 정보');
 if(!await guide.evaluate(el=>(el as HTMLDetailsElement).open))await guide.locator(':scope > summary').click();
 await expect(publishing.locator('.marketing-summary .marketing-keywords li')).toHaveText(shown.keywords);
 await expect(publishing.locator('.marketing-summary')).not.toContainText('변경 후 상품명');
 const briefDownload=page.waitForEvent('download');
 await publishing.getByRole('button',{name:'광고 기획 저장',exact:true}).click();
 const brief=JSON.parse(await readFile((await (await briefDownload).path())!,'utf8'));
 expect(brief.generationSnapshot).toEqual(state.lastBody!.request.marketingPlan);
 expect(brief.guide.input.name).toBe('변경 후 상품명');
 expect((await backup(page)).generated.marketingPlan.input.name).toBe(originalName);
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:950});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
 await page.setViewportSize({width:390,height:844});await publishing.locator('.marketing-summary').screenshot({path:info.outputPath('aiadcast-patent-summary.png')});
 expect(state.generationPosts).toBe(1);expect(state.acceptPosts).toBe(1);
});
