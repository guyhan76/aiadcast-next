import {createHash} from 'node:crypto';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {generationMatchKey} from '../src/generation-match';
import sharp from 'sharp';
import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
for(const language of ['ko','en'] as const){
 test(`home opens all three creation formats and preserves its navigation (${language})`,async({page})=>{
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/api/'))writes.push(r.url());});
  await protectedScreen(page,mockSession('home-locale-'+language));
  await page.addInitScript(l=>localStorage.setItem('aiadcast.ui-language',l),language);
  await page.goto('/');
  const heading=page.getByRole('heading',{level:1,name:language==='ko'?'어떤 광고를 만들까요?':'What would you like to create?',exact:true});
  const nav=page.locator('.mobile-app-nav');
  await expect(heading).toBeVisible();
  const choices=page.locator('.creation-choices');
  const labels=language==='ko'?['피드 광고 만들기','캐러셀 광고 만들기','릴스·숏츠 광고 만들기']:['Create a feed ad','Create a carousel ad','Create Reels & Shorts ads'];
  const headings=language==='ko'?['광고 이미지 만들기','캐러셀 이미지 만들기','릴스·숏츠 광고 만들기']:['Create an ad image','Create carousel images','Create Reels & Shorts ads'];
  await expect(choices.getByRole('link')).toHaveCount(4);
  for (const link of await choices.getByRole('link').all()) {
   await expect(link).toHaveAttribute('href',/#(?:create|carousel|shortform|detail-page)$/);
   await expect(link).toHaveCSS('background-color','rgb(245, 246, 247)');
   await expect(link).toHaveAccessibleDescription(/.+/);
   await expect(link.locator('img')).toHaveJSProperty('complete', true);
   expect(await link.locator('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await expect(nav.getByRole('link')).toHaveText(language==='ko'?['홈','내 프로젝트','이용권 안내','사용 안내']:['Home','My projects','Plans','How it works']);
  await expect(nav.locator('[aria-current=page]')).toHaveAttribute('href','#home');
  for(const [index,label] of labels.entries()){
   await choices.getByRole('link',{name:label,exact:true}).click();
   await expect(page.getByRole('heading',{name:headings[index],exact:true})).toBeVisible();
   if(index===0){
    const feed=page.getByRole('navigation',{name:language==='ko'?'피드 광고 형식':'Feed ad format',exact:true});
    await feed.getByRole('link',{name:language==='ko'?'원페이지 모션':'One-page motion',exact:true}).click();
    await expect(page.getByRole('heading',{name:language==='ko'?'원페이지 모션 광고 만들기':'Create a one-page motion ad',exact:true})).toBeVisible();
    await expect(feed.locator('[aria-current=page]')).toHaveAttribute('href','#feed-motion');
    await feed.getByRole('link',{name:language==='ko'?'정지 이미지':'Static image',exact:true}).click();
    await expect(page.getByRole('heading',{name:headings[index],exact:true})).toBeVisible();
   }
   if(index===2){
    await expect(page.getByRole('group',{name:language==='ko'?'숏폼 광고 유형':'Short-form ad type',exact:true}).getByRole('button')).toHaveCount(2);
   }
   if(index===1){
    const modes=page.getByRole('navigation',{name:language==='ko'?'캐러셀 제작 방식':'Carousel creation mode',exact:true});
    await modes.getByRole('link',{name:language==='ko'?'이미지·모션 카드':'Images and motion cards',exact:true}).click();
    await expect(page.getByRole('heading',{name:language==='ko'?'사진·영상 캐러셀 만들기':'Create a mixed-media carousel',exact:true})).toBeVisible();
    await expect(modes.locator('[aria-current=page]')).toHaveAttribute('href','#carousel-media');
   }
   await expect(choices).toHaveCount(0);
   await nav.locator('a[href="#home"]').click();
   await expect(heading).toBeVisible();
  }
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:900});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  for(const route of ['projects','guide']){
   await nav.locator('a[href="#'+route+'"]').click();
   await expect(nav.locator('[aria-current=page]')).toHaveAttribute('href','#'+route);
   await page.getByRole('button',{name:language==='ko'?'뒤로':'Back',exact:true}).click();
   await expect(heading).toBeVisible();
  }
  expect(writes).toEqual([]);
 });
}
test('home, repeated home taps, history and reload preserve the draft photo and text',async({page})=>{
 await protectedScreen(page,mockSession('home-unsaved'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.goto('/#home');
 const start=page.getByRole('link',{name:'피드 광고 만들기',exact:true});
 await start.click();
 const form=page.locator('.create-page');
 const name=form.getByLabel('상품명',{exact:true});
 await name.fill('보존할 상품');
 await form.getByRole('textbox',{name:'추가 요청',exact:true}).fill('입력 내용 보존');
 const photo=await sharp({create:{width:40,height:40,channels:3,background:'#b97842'}}).png().toBuffer();
 await form.getByLabel('참조사진 추가').setInputFiles({name:'retained.png',mimeType:'image/png',buffer:photo});
 const image=form.locator('.reference-photos img').first();
 await expect(image).toBeVisible();
 const original=await image.getAttribute('src');
 const nav=page.locator('.mobile-app-nav');
 await nav.locator('a[href="#projects"]').click();
 await nav.locator('a[href="#home"]').click();
 await nav.locator('a[href="#home"]').click();
 await start.click();
 await page.getByRole('link',{name:'aiadcast 홈',exact:true}).filter({visible:true}).first().click();
 await expect(start).toBeVisible();
 await page.getByRole('button',{name:'뒤로',exact:true}).click();
 await expect(page).toHaveURL(/#create$/);
 await page.getByRole('button',{name:'앞으로',exact:true}).click();
 await expect(start).toBeVisible();
 await start.click();
 await expect(name).toHaveValue('보존할 상품');
 await page.reload();
 await expect(name).toHaveValue('보존할 상품');
 await expect(form.getByRole('textbox',{name:'추가 요청',exact:true})).toHaveValue('입력 내용 보존');
 await expect(image).toHaveAttribute('src',original!);
 await form.getByRole('button',{name:'새 광고',exact:true}).click();
 await expect(name).toHaveValue('');
 await expect(form.getByRole('textbox',{name:'추가 요청',exact:true})).toHaveValue('');
 await expect(image).toHaveCount(0);
 await page.reload();
 await expect(name).toHaveValue('');
 await expect(image).toHaveCount(0);
});
for(const language of ['ko','en'])test(`home keeps empty and failed reads distinct without creating an ad (${language})`,async({page})=>{
 const requests:string[]=[];await protectedScreen(page,mockSession('home-read-'+language));await page.addInitScript(l=>localStorage.setItem('aiadcast.ui-language',l),language);
 page.on('request',r=>{if(r.url().includes('/api/'))requests.push(r.method()+' '+new URL(r.url()).pathname);});
 await page.goto('/#home');const home=page.locator('.creation-home');await expect(home).toBeVisible();expect(requests.some(p=>/credits|recommendations|generations/.test(p))).toBe(false);
 const projects=page.locator('.mobile-app-nav a[href="#projects"]');await projects.click();await expect(page.locator('.project-empty')).toBeVisible();await page.goBack();await expect(home).toBeVisible();
 await page.evaluate(()=>{const getAll=IDBObjectStore.prototype.getAll;IDBObjectStore.prototype.getAll=function(...args:any[]){if(this.name==='projects')throw new DOMException('Mock unreadable store','UnknownError');return (getAll as any).apply(this,args);};});await projects.click();await expect(page.locator('.projects-page').getByRole('alert')).toBeVisible();await expect(page.locator('.project-empty')).toHaveCount(0);await page.goBack();await expect(home).toBeVisible();
 await page.route('**/api/account/credits',r=>r.fulfill({status:503,json:{error:{code:'UNAVAILABLE'}}}));await page.getByRole('button',{name:language==='ko'?'메뉴 열기':'Open menu',exact:true}).click();await page.locator('.workspace-menu').getByRole('link',{name:language==='ko'?'내 이용권':'My Credits',exact:true}).click();await expect(page.locator('.credits-page').getByRole('alert')).toBeVisible();await expect(page.locator('.credit-summary')).toContainText(language==='ko'?'미조회':'Not checked');await page.goBack();await expect(home).toBeVisible();expect(requests.filter(p=>p.startsWith('POST'))).toEqual([]);
});
test('signed-out home does not expose workspace or trigger creation',async({page})=>{
 const writes:string[]=[];await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','en'));await page.route('**/api/**',r=>{if(r.request().method()!=='GET')writes.push(r.request().url());return r.fulfill({json:{google:{enabled:true}}});});await page.goto('/#home');await expect(page.getByRole('button',{name:'Continue with Google',exact:true})).toBeEnabled();await expect(page.locator('.create-page')).toHaveCount(0);expect(writes).toEqual([]);
});

test('a new feed image is recommended at 4:5 but an existing customer ratio remains selected',async({page})=>{
  await protectedScreen(page,mockSession('feed-default-ratio'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  await page.goto('/#create');
  const ratio=page.getByRole('combobox',{name:'출력 비율',exact:true});
  await expect(ratio).toHaveValue('4:5');
  await ratio.selectOption('1:1');
  await expect(ratio).toHaveValue('1:1');
  await page.reload();
  await expect(ratio).toHaveValue('1:1');
  await page.getByRole('button',{name:'새 광고',exact:true}).click();
  await expect(ratio).toHaveValue('4:5');
});

test('feed static editor never exposes carousel creation, including after switching routes',async({page})=>{
  const requests:string[]=[];
  await protectedScreen(page,mockSession('feed-carousel-route-separation'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/api/'))requests.push(r.url());});
  await page.goto('/#create');
  const form=page.locator('.consumer-create');
  await expect(form.getByRole('heading',{name:'광고 이미지 만들기',exact:true})).toBeVisible();
  await expect(form.getByRole('group',{name:'이미지 형식',exact:true})).toHaveCount(0);
  await expect(form.getByRole('button',{name:'인스타 피드 캐러셀',exact:true})).toHaveCount(0);
  await expect(form.locator('.carousel-questions')).toHaveCount(0);
  await expect(form.getByRole('button',{name:'광고 생성',exact:true})).toBeVisible();
  await page.goto('/#carousel');
  await expect(form.getByRole('heading',{name:'캐러셀 이미지 만들기',exact:true})).toBeVisible();
  await expect(form.getByRole('combobox',{name:'캐러셀 장수',exact:true})).toBeVisible();
  await form.getByLabel('무엇을 소개할까요?',{exact:true}).fill('보존할 보습 크림 소개 문구');
  await page.goto('/#create');
  await expect(form.getByRole('heading',{name:'광고 이미지 만들기',exact:true})).toBeVisible();
  await expect(form.getByRole('group',{name:'이미지 형식',exact:true})).toHaveCount(0);
  await expect(form.getByRole('combobox',{name:'캐러셀 장수',exact:true})).toHaveCount(0);
  await expect(form.getByRole('textbox',{name:'상세설명',exact:true})).toHaveValue('보존할 보습 크림 소개 문구');
  await expect(form.getByRole('button',{name:'광고 생성',exact:true})).toBeVisible();
  await page.reload();
  await expect(form.getByRole('heading',{name:'광고 이미지 만들기',exact:true})).toBeVisible();
  await expect(form.getByRole('button',{name:'인스타 피드 캐러셀',exact:true})).toHaveCount(0);
  await expect(form.locator('.carousel-questions')).toHaveCount(0);
  await expect(form.getByRole('textbox',{name:'상세설명',exact:true})).toHaveValue('보존할 보습 크림 소개 문구');
  expect(requests).toEqual([]);
});

async function lostFeedAdmissionFixture(page:import('@playwright/test').Page,mode:'lost'|'busy'){
  await protectedScreen(page,mockSession('image-submission-'+mode,'admin'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  const state={posts:0,reads:0,id:'',jobs:[] as any[]};
  const wallet={available:0,reserved:0,credits:{available:100,reserved:0},unlimited:true};
  await page.route('**/api/status',route=>route.fulfill({json:{generation:{enabled:true,batchVersion:1,model:'mock',reason:null},wallet,budget:{limitMicros:10000000,spentMicros:0,heldMicros:0},assistant:{available:false}}}));
  await page.route('**/api/ad-batches/*',route=>{
    state.reads++;
    if(mode==='busy'||state.reads===1)return route.fulfill({status:404,json:{error:{code:'BATCH_NOT_FOUND'}}});
    return route.fulfill({json:{id:state.id,jobs:state.jobs,wallet}});
  });
  await page.route('**/api/generations',route=>{
    if(route.request().method()!=='POST')return route.fulfill({json:{jobs:[]}});
    state.posts++;
    const request=route.request().postDataJSON(),id=request.batch?.id;
    state.id=id;
    state.jobs=Array.from({length:request.batch.count},(_,index)=>({
      id:'browser-admission-'+index,projectId:id+'-'+(index+1),
      mode:'creative',state:'running',sourceHash:null,createdAt:'2026-11-29T00:00:00.000Z',
      model:'fixture',artifactId:null,errorCode:null,
    }));
    if(mode==='busy')return route.fulfill({status:409,json:{error:{code:'GENERATION_ALREADY_RUNNING'}}});
    return route.abort('failed');
  });
  await page.goto('/#create');
  const form=page.locator('.consumer-create');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('우리 카페');
  await form.getByLabel('상세설명',{exact:true}).fill('직접 만든 커피와 편안한 좌석이 있는 카페를 소개합니다.');
  await form.getByRole('button',{name:'광고 생성',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'광고 생성 확인'});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:'확인',exact:true}).click();
  return {state,form};
}
test('lost image batch acknowledgement is recovered from a later GET without duplicate paid submissions',async({page})=>{
  const {state,form}=await lostFeedAdmissionFixture(page,'lost');
  await expect(page.getByRole('heading',{name:'생성된 광고 이미지',exact:true})).toBeVisible({timeout:20000});
  expect(state.posts).toBe(1);
  expect(state.reads).toBeGreaterThanOrEqual(2);
  expect(state.id).toMatch(/^ads-[a-f0-9]{64}$/);
  await expect(form.getByRole('alert')).toHaveCount(0);
});
test('a genuine concurrent generation 409 stays clear, with a single read-only reconciliation attempt',async({page})=>{
  const {state,form}=await lostFeedAdmissionFixture(page,'busy');
  await expect(form.getByRole('alert')).toContainText('다른 광고를 생성 중입니다.');
  expect(state.posts).toBe(1);
  expect(state.reads).toBe(1);
  await expect(page).toHaveURL(/#create$/);
});

test('dimension result uses an aligned two-row action grid before and after ordinary acceptance',async({page})=>{
 await protectedScreen(page,mockSession('dimension-action-grid','admin'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 const png=await sharp({create:{width:320,height:400,channels:4,background:'#224466'}}).png().toBuffer();
 const hash=createHash('sha256').update(png).digest('hex');
 const wallet={available:0,reserved:0,credits:{available:100,reserved:0},unlimited:true};
 let job:any,posts=0,accepts=0,analyses=0,batchId='';
 const editPrompts:string[]=[];
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,aiDimensionDisplay:true,coordinateDimensionOverlay:false,selectiveEdit:true,creditQuote:{unit:'credit-v2',amount:0,policy:'delivered-2026-10-18'},model:'fixture',reason:null},wallet,budget:{limitMicros:1000000,spentMicros:0,heldMicros:0},assistant:{available:false}}}));
 await page.route('**/api/assistant',r=>{analyses++;return r.fulfill({status:503,json:{error:{code:'DISABLED'}}});});
 await page.route('**/api/ad-batches/*',r=>r.fulfill({json:{id:batchId,jobs:job?[{...job,artifact:null}]:[]}}));
 await page.route('**/api/selective-edits/upload',r=>{
  const body=r.request().postDataJSON();editPrompts.push(body.prompt);
  const id='upload-'+body.sourceHash;
  return r.fulfill({json:{job:{id:'precision-fixture-'+editPrompts.length,projectId:body.projectId,requestId:body.requestId,state:'failed',errorCode:'EDIT_TARGET_UNCLEAR',selectiveEdit:{sourceJobId:id,sourceProjectId:id,sourceHash:body.sourceHash,maskHash:'a'.repeat(64),prompt:body.prompt}}}});
 });
 await page.route('**/api/generations/grid-dimension',r=>r.fulfill({json:{job}}));
 await page.route('**/api/generations/grid-dimension/accept',r=>{
  accepts++;const body=r.request().postDataJSON();
  expect(body.dimensionReview).toEqual({inputHash:job.dimensionDisplay.inputHash,artifactHash:hash,values:true,axes:true,complete:true});
  job={...job,state:'accepted',dimensionReview:body.dimensionReview};return r.fulfill({json:{job,wallet}});
 });
 await page.route('**/api/generations',r=>{
  if(r.request().method()!=='POST')return r.fulfill({json:{jobs:[]}});
  posts++;const b=r.request().postDataJSON(),request=normalizeGenerationRequest(b.request);
  expect(request.dimensionDisplay.layout).toBe('main');expect(request.output.manualDimensionBase).toBeUndefined();
  expect(request.specifications.map((v:any)=>v.value)).toEqual(['206.3','77.1','222.1']);
  batchId=b.batch.id;
  job={id:'grid-dimension',projectId:batchId+'-1',state:'ready',mode:'creative',sourceHash:request.source.sha256,requestFingerprint:createHash('sha256').update(generationMatchKey(request)).digest('hex'),artifactId:hash,composition:'complete-ad',compositionKey:request.output.compositionKey,dimensionDisplay:request.dimensionDisplay,model:'fixture',createdAt:'2026-11-30T00:00:00Z',creditUnit:'credit-v2',creditCost:0,creditCaptured:true,artifact:{id:hash,sha256:hash,width:320,height:400,role:'creative',dataUrl:'data:image/png;base64,'+png.toString('base64')}};
  return r.fulfill({json:{id:batchId}});
 });
 await page.goto('/#create');
 const form=page.locator('.consumer-create');
 await form.getByRole('button',{name:'상품',exact:true}).click();
 await form.getByLabel('분야',{exact:true}).selectOption('electronics');
 await form.getByLabel('세부 업종',{exact:true}).selectOption('digital');
 await form.getByLabel('상품명',{exact:true}).fill('미니PC 테스트');
 await form.getByLabel('상세설명',{exact:true}).fill('참조 사진과 동일한 미니PC');
 await form.getByLabel('참조사진 추가').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
 await form.getByRole('group',{name:'생성 장수',exact:true}).getByRole('button',{name:'1',exact:true}).click();
 await form.getByRole('button',{name:'규격 넣기',exact:true}).click();
 await form.getByLabel('규격 단위').selectOption('mm');
 for(const [axis,value] of [['가로','206.3'],['세로','77.1'],['높이','222.1']])await form.getByLabel(axis+' mm',{exact:true}).fill(value);
 await form.getByRole('radio',{name:'본제품에 직접 표시',exact:true}).check();
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await page.getByRole('dialog',{name:'광고 생성 확인'}).getByRole('button',{name:'확인',exact:true}).click();
 const grid=page.locator('.gallery-action-grid');
 const accept=grid.getByRole('button',{name:'시안 확정',exact:true});
 await expect(accept).toBeEnabled({timeout:20000});
 const checkLayout=async(names:string[])=>{
  const buttons=names.map(name=>grid.getByRole('button',{name,exact:true}));
  for(const width of [320,360,390,768]){
   await page.setViewportSize({width,height:900});
   for(const b of buttons)await expect(b).toBeVisible();
   const [a,b,c,d]=(await Promise.all(buttons.map(b=>b.boundingBox()))) as {x:number;y:number;width:number;height:number}[];
   expect(Math.abs(a.width-b.width)).toBeLessThan(1.1);expect(Math.abs(a.width-c.width)).toBeLessThan(1.1);
   expect(Math.abs(a.width-d.width)).toBeLessThan(1.1);expect(a.height).toBe(52);expect(b.height).toBe(52);expect(c.height).toBe(52);expect(d.height).toBe(52);
   expect(Math.abs(a.y-b.y)).toBeLessThan(1);expect(Math.abs(c.y-d.y)).toBeLessThan(1);
   expect(Math.abs(a.x-c.x)).toBeLessThan(1);expect(Math.abs(b.x-d.x)).toBeLessThan(1);expect(c.y-a.y-a.height).toBeGreaterThanOrEqual(9);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
 };
 await checkLayout(['시안 확정','시안 반려','정밀 편집','새 광고']);
 await expect(page.locator('.batch-results').getByRole('button',{name:'규격 확인',exact:true})).toHaveCount(0);
 await accept.click();
 await expect(grid.getByRole('button',{name:'선택 저장 (1)',exact:true})).toBeEnabled();
 await checkLayout(['선택 저장 (1)','선택 공유 (1)','정밀 편집','새 광고']);
 const editor=page.getByRole('dialog',{name:'정밀 편집',exact:true});
 const field=editor.getByRole('textbox',{name:'무엇을 바꿀까요?',exact:true});
 for(const [i,request] of ['가격을 599,000원으로 변경','상세 문구 수정','무료배송 삭제','가로 400mm로 변경'].entries()){
  await grid.getByRole('button',{name:'정밀 편집',exact:true}).click();
  await expect(field).toBeVisible();await expect(field).toHaveValue('');
  await expect(field).toHaveAttribute('placeholder',/가격.*상세.*무료배송.*가로 400mm/);
  const submit=editor.getByRole('button',{name:/수정하기/});
  await expect(submit).toBeDisabled();
  await field.fill(request);await expect(submit).toBeEnabled();
  page.once('dialog',d=>d.accept());await submit.click();
  await expect.poll(()=>editPrompts.length).toBe(i+1);
  await expect(editor.getByText('수정 대상을 구분하지 못했습니다.',{exact:false})).toBeVisible();
  await expect(field).toHaveValue(request);
  await editor.getByRole('button',{name:'닫기',exact:true}).click();
 }
 expect(editPrompts.slice(0,3)).toEqual(['가격을 599,000원으로 변경','상세 문구 수정','무료배송 삭제']);
 expect(editPrompts[3]).toContain('규격: 가로 400 mm / 세로 77.1 mm / 높이 222.1 mm');
 expect(editPrompts[3]).toContain('기존 규격: 가로 206.3 mm / 세로 77.1 mm / 높이 222.1 mm');
 expect(posts).toBe(1);expect(accepts).toBe(1);expect(analyses).toBe(0);
});
