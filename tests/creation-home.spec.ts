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
  await expect(choices.getByRole('link')).toHaveCount(3);
  for (const link of await choices.getByRole('link').all()) {
   await expect(link).toHaveAttribute('href',/#(?:create|carousel|shortform)$/);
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
