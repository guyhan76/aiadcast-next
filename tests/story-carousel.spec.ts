import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {test,expect,type Page} from '@playwright/test';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {generationMatchKey} from '../src/generation-match';
import {carouselRecipeIds,type StoryPlan,type CarouselStyle} from '../src/story-carousel';
import {protectedScreen,mockSession} from './helpers/authenticated-session';

function storyPlan(count:number,style:CarouselStyle='story'):StoryPlan{
  return {version:3,style:style==='auto'?'story':style,compositionPolicy:'varied',referenceRoles:[],continuity:'같은 매장의 친구 둘과 흰 접시 한 개',cards:Array.from({length:count},(_,i)=>({
    caption:i===count-1?'한 판 더 주세요':`피자 이야기 ${i+1}`,
    scene:`같은 피자 매장에서 이어지는 장면 ${i+1}`,
    body:'매장에서 함께 나누는 피자.',purpose:i===0?'hook':i===count-1?'cta':'scene',layout:style==='editorial'?'editorial':'immersive',motion:'',
    primarySkill:carouselRecipeIds[i],accentSkills:[],composition:i===0?'hero':i===count-1?'closing':i%2?'editorial':'detail',modelPolicy:'new',referenceIds:[],protectedRegions:[]
  }))};
}

async function carouselFixture(page:Page,credits=100,language:'ko'|'en'='ko'){
  await protectedScreen(page,mockSession('carousel-owner'));
  await page.addInitScript(value=>localStorage.setItem('aiadcast.ui-language',value),language);
  const png=await sharp({create:{width:320,height:400,channels:4,background:'#a8472f'}}).png().toBuffer();
  const hash=createHash('sha256').update(png).digest('hex');
  // Transport-only images and a simulated wallet; no provider or paid API can be called.
  const submissions:any[]=[],plans:any[]=[],jobs:any[]=[];
  let batchId='';
  await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1},wallet:{available:0,reserved:0,credits:{available:credits,reserved:0}},budget:{limitMicros:1000000},assistant:{available:true}}}));
  await page.route('**/api/assistant',r=>{
    const body=r.request().postDataJSON();plans.push(body);
    return r.fulfill({json:{requestId:body.requestId,plan:storyPlan(body.count,body.style)}});
  });
  await page.route('**/api/ad-batches/*',r=>r.fulfill({json:{id:batchId,jobs:jobs.map(job=>({...job,artifact:null}))}}));
  await page.route('**/api/generations/carousel-card-*',r=>r.fulfill({json:{job:jobs.find(job=>r.request().url().endsWith(job.id))}}));
  await page.route('**/api/generations/carousel-card-*/accept',r=>{
    const id=new URL(r.request().url()).pathname.split('/').at(-2),job=jobs.find(job=>job.id===id);
    expect(r.request().postDataJSON().artifactId).toBe(job.artifactId);
    job.state='accepted';return r.fulfill({json:{job}});
  });
  await page.route('**/api/generations',r=>{
    if(r.request().method()!=='POST')return r.fulfill({json:{jobs:[]}});
    const body=r.request().postDataJSON();submissions.push(body);batchId=body.batch.id;
    const fingerprint=createHash('sha256').update(generationMatchKey(normalizeGenerationRequest(body.request))).digest('hex');
    for(let i=0;i<body.batch.count;i++)jobs.push({
      id:'carousel-card-'+i,projectId:batchId+'-'+(i+1),mode:'creative',state:'ready',sourceHash:null,
      requestFingerprint:fingerprint,artifactId:hash,composition:'complete-ad',compositionKey:body.request.output.compositionKey,
      model:'fixture',createdAt:'2026-11-28T00:00:00Z',creditUnit:'credit-v2',creditCost:5,creditCaptured:true,
      artifact:{id:hash,sha256:hash,width:320,height:400,role:'creative',dataUrl:'data:image/png;base64,'+png.toString('base64')}
    });
    return r.fulfill({json:{id:batchId}});
  });
  return {submissions,plans};
}

async function openCarousel(page:Page){
  await page.goto('/#create');
  const form=page.locator('.consumer-create');
  await form.getByRole('button',{name:'인스타 피드 캐러셀',exact:true}).click();
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('피자 이야기');
  await form.getByLabel('원하는 광고 한 줄',{exact:true}).fill('친구 둘이 마지막 피자 한 조각을 두고 한 판 더 주문해요.');
  return form;
}

for(const count of [2,3,4,5,7,9,10]){
  test(`approve, edit, generate and save a ${count}-card feed carousel at five credits per image`,async({page},testInfo)=>{
    const {submissions,plans}=await carouselFixture(page);
    const form=await openCarousel(page),counts=form.getByRole('combobox',{name:'캐러셀 장수',exact:true});
    await expect(counts.locator('option')).toHaveText(['2장','3장','4장','5장','6장','7장','8장','9장','10장']);
    await expect(counts).toHaveValue('4');
    await counts.selectOption(String(count));
    await expect(form.locator('.carousel-count-summary span')).toHaveText(`${count}장 · 인스타 피드 4:5`);
    await expect(form.locator('.carousel-count-summary strong')).toHaveText(`${count*5}크레딧`);
    if(count===3)await form.locator('.carousel-count-section').screenshot({path:testInfo.outputPath('carousel-count-dropdown-ko.png')});
    const outputRatio=form.getByRole('combobox',{name:'출력 비율',exact:true});
    await expect(outputRatio).toHaveValue('4:5');
    await expect(outputRatio).toBeDisabled();
    await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByLabel('이미지에 넣을 문구')).toHaveCount(count);
    const scenes=dialog.getByRole('textbox',{name:'장면',exact:true});
    await expect(scenes).toHaveCount(count);
    await expect(dialog.locator('dd')).toHaveText(['100',String(count*5),String(100-count*5)]);
    expect(plans).toHaveLength(1);expect(plans[0].count).toBe(count);expect(plans[0].style).toBe('auto');expect(submissions).toHaveLength(0);
    const confirm=dialog.getByRole('button',{name:`캐러셀 ${count}장 생성`,exact:true});
    const last=dialog.getByLabel('이미지에 넣을 문구').nth(count-1);
    await last.fill('');await expect(confirm).toBeDisabled();
    await last.fill('같은 피자로 한 판 더!');
    await scenes.first().fill('같은 친구 둘이 빈 접시를 보며 마지막 피자 조각을 가리킨다.');
    await confirm.click();
    await expect.poll(()=>submissions.length).toBe(1);
    const body=submissions[0],approved=storyPlan(count);
    approved.cards[0].scene='같은 친구 둘이 빈 접시를 보며 마지막 피자 조각을 가리킨다.';
    approved.cards[count-1].caption='같은 피자로 한 판 더!';
    expect(body.request.output.format).toBe('4:5');
    expect(body.batch.count).toBe(count);
    expect(body.batch.storyPlan).toEqual(approved);
    expect(body.batch.quote).toMatchObject({count,ticketsUsed:0,creditsUsed:count*5,creditsAfter:100-count*5});
    const results=page.locator('.batch-results');
    await expect(results.locator('.batch-grid img')).toHaveCount(count);
    await results.getByLabel(`광고 ${count}`,{exact:true}).check();
    const download=page.waitForEvent('download');
    await results.getByRole('button',{name:'선택 저장 (1)',exact:true}).click();
    expect((await download).suggestedFilename()).toMatch(new RegExp(`-${String(count).padStart(2,'0')}\\.png$`));
    // A saved single card must survive project parsing, independently of the multi-card plan.
    await page.goto('/#projects');
    const saved=page.locator('.project-tile').filter({has:page.locator('.project-tile-caption strong',{hasText:new RegExp(`피자 이야기.* · ${count}$`)})});
    await expect(saved).toHaveCount(1);await saved.click();
    await expect(page.getByRole('heading',{name:'사용 확정한 광고'})).toBeVisible();
    expect(submissions).toHaveLength(1);
  });
}

test('the accessible English carousel select keeps the standard-ad buttons and their supported selection',async({page},testInfo)=>{
  const {plans,submissions}=await carouselFixture(page,100,'en');
  await page.goto('/#create');
  await page.getByRole('button',{name:'Instagram feed carousel',exact:true}).click();
  const form=page.locator('.consumer-create'),counts=form.getByRole('combobox',{name:'Carousel card count',exact:true});
  await expect(counts).toHaveValue('4');
  await expect(counts.locator('option')).toHaveText(['2 cards','3 cards','4 cards','5 cards','6 cards','7 cards','8 cards','9 cards','10 cards']);
  await counts.selectOption('7');
  await expect(form.locator('.carousel-count-summary span')).toHaveText('7 cards · Instagram feed 4:5');
  await expect(form.locator('.carousel-count-summary strong')).toHaveText('35 credits');
  expect((await counts.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await form.locator('.carousel-count-section').screenshot({path:testInfo.outputPath('carousel-count-dropdown-en.png')});
  await form.getByRole('button',{name:'Standard ad',exact:true}).click();
  const standard=form.getByRole('group',{name:'Number of images',exact:true});
  await expect(counts).toHaveCount(0);
  await expect(standard.getByRole('button')).toHaveText(['1','2','4','6','8','10']);
  await expect(standard.getByRole('button',{name:'1',exact:true})).toHaveAttribute('aria-pressed','true');
  await standard.getByRole('button',{name:'6',exact:true}).click();
  await form.getByRole('button',{name:'Instagram feed carousel',exact:true}).click();
  await expect(counts).toHaveValue('6');
  await form.getByRole('button',{name:'Standard ad',exact:true}).click();
  await standard.getByRole('button',{name:'1',exact:true}).click();
  await form.getByRole('button',{name:'Instagram feed carousel',exact:true}).click();
  await expect(counts).toHaveValue('4');
  expect(plans).toHaveLength(0);expect(submissions).toHaveLength(0);
});

test('changing three cards to nine updates the quote and rejects a stale three-card plan before any image request',async({page})=>{
  const {submissions}=await carouselFixture(page);
  const planning:any[]=[];
  await page.route('**/api/assistant',r=>{
    const body=r.request().postDataJSON();planning.push(body);
    // The second response has the new request ID but a stale three-card plan.
    return r.fulfill({json:{requestId:body.requestId,plan:storyPlan(planning.length===2?3:body.count)}});
  });
  const form=await openCarousel(page),counts=form.getByRole('combobox',{name:'캐러셀 장수',exact:true});
  await counts.selectOption('3');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('이미지에 넣을 문구')).toHaveCount(3);
  await expect(dialog.locator('dd')).toHaveText(['100','15','85']);
  await dialog.getByRole('button',{name:'취소',exact:true}).click();
  await counts.selectOption('9');
  await expect(form.locator('.carousel-count-summary span')).toHaveText('9장 · 인스타 피드 4:5');
  await expect(form.locator('.carousel-count-summary strong')).toHaveText('45크레딧');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  await expect(form.getByRole('alert')).toContainText('장별 구성안을 확인하지 못했습니다');
  await expect(dialog).toHaveCount(0);expect(submissions).toHaveLength(0);
  expect(planning.map(request=>request.count)).toEqual([3,9]);
  expect(planning[1].requestId).not.toBe(planning[0].requestId);
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  await expect(dialog.getByLabel('이미지에 넣을 문구')).toHaveCount(9);
  await expect(dialog.locator('dd')).toHaveText(['100','45','55']);
  expect(planning[2].requestId).toBe(planning[1].requestId);
  expect(submissions).toHaveLength(0);
  await dialog.getByRole('button',{name:'캐러셀 9장 생성',exact:true}).click();
  await expect.poll(()=>submissions.length).toBe(1);
  expect(submissions[0].batch.storyPlan.cards).toHaveLength(9);
  expect(submissions[0].batch.count).toBe(9);
  expect(submissions[0].batch.quote).toMatchObject({count:9,creditsUsed:45,creditsAfter:55});
});

test('insufficient credit stops a ten-card plan before calling the planner or image generator',async({page})=>{
  const {plans,submissions}=await carouselFixture(page,40);
  const form=await openCarousel(page);
  await form.getByRole('combobox',{name:'캐러셀 장수',exact:true}).selectOption('10');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('10크레딧이 부족');
  await expect(dialog.getByRole('button',{name:'캐러셀 10장 생성',exact:true})).toBeDisabled();
  expect(plans).toHaveLength(0);expect(submissions).toHaveLength(0);
});

test('seasonal composition preserves edited supporting copy and final CTA in the actual batch',async({page})=>{
  const {plans,submissions}=await carouselFixture(page);
  const form=await openCarousel(page);
  await form.locator('summary').filter({hasText:'구성 방식 조정'}).click();
  await form.getByRole('combobox',{name:'캐러셀 구성',exact:true}).selectOption('seasonal');
  await form.getByLabel('추가 요청',{exact:true}).fill('겨울 선물 분위기로, 같은 상품을 서로 다른 공간에서 보여주세요.');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('textbox',{name:'짧은 설명',exact:true})).toHaveCount(4);
  expect(plans[0].style).toBe('seasonal');
  await dialog.getByRole('textbox',{name:'짧은 설명',exact:true}).nth(1).fill('입력한 제품 정보만 설명합니다.');
  await dialog.getByLabel('이미지에 넣을 문구').last().fill('상품을 자세히 살펴보세요');
  await dialog.getByRole('button',{name:'캐러셀 4장 생성',exact:true}).click();
  await expect.poll(()=>submissions.length).toBe(1);
  expect(submissions[0].batch.storyPlan).toMatchObject({version:3,style:'seasonal'});
  expect(submissions[0].batch.storyPlan.cards[1].body).toBe('입력한 제품 정보만 설명합니다.');
  expect(submissions[0].batch.storyPlan.cards[3]).toMatchObject({purpose:'cta',caption:'상품을 자세히 살펴보세요'});
});

test('generated images open as source-only mixed cards and retain their AI-video return path after reload',async({page})=>{
  const {plans,submissions}=await carouselFixture(page);
  const form=await openCarousel(page);
  await form.getByRole('combobox',{name:'캐러셀 장수',exact:true}).selectOption('2');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'캐러셀 2장 생성',exact:true}).click();
  const results=page.locator('.batch-results');
  await expect(results.locator('.batch-grid img')).toHaveCount(2);
  await results.getByLabel('전체 선택',{exact:true}).check();
  await results.getByRole('button',{name:'이미지·영상으로 편집',exact:true}).click();
  await expect(page).toHaveURL(/#carousel-media$/);
  await expect(page.getByRole('heading',{name:'사진·영상 캐러셀 만들기',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/^\d+번 카드 선택$/})).toHaveCount(2);
  await expect(page.getByRole('checkbox',{name:'문구 표시',exact:true})).not.toBeChecked();
  await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveCount(0);
  await expect(page.locator('.mc-save-status')).toContainText('보관했습니다.');
  await page.getByRole('button',{name:'2번 카드 선택',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'문구 표시',exact:true})).not.toBeChecked();
  await page.getByRole('button',{name:'이 카드에 AI 움직임 만들기',exact:true}).click();
  await expect(page).toHaveURL(/#video$/);
  await expect(page.getByRole('link',{name:'캐러셀로 돌아가기',exact:true})).toHaveAttribute('href','#carousel-media');
  const originalTarget=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('aiadcast.carousel-video-return')!));
  expect(originalTarget.cardId).toBeTruthy();expect(originalTarget.owner).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('link',{name:'캐러셀로 돌아가기',exact:true})).toHaveAttribute('href','#carousel-media');
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('aiadcast.carousel-video-return')!))).toEqual(originalTarget);
  await page.getByRole('link',{name:'캐러셀로 돌아가기',exact:true}).click();
  await expect(page.getByRole('button',{name:/^\d+번 카드 선택$/})).toHaveCount(2);
  await expect(page.getByRole('checkbox',{name:'문구 표시',exact:true})).not.toBeChecked();
  expect(plans).toHaveLength(1);expect(submissions).toHaveLength(1);
});

test('a saved AI-video return target from another owner cannot change the current account route',async({page})=>{
  await carouselFixture(page);
  await page.addInitScript(()=>sessionStorage.setItem('aiadcast.carousel-video-return',JSON.stringify({owner:'another-account',cardId:'foreign-card'})));
  await page.goto('/#video');
  await expect(page.getByRole('link',{name:'숏폼 구성으로 돌아가기',exact:true})).toHaveAttribute('href','#shortform');
  await expect(page.getByRole('link',{name:'캐러셀로 돌아가기',exact:true})).toHaveCount(0);
});
