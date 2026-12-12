import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {test,expect,type Page} from '@playwright/test';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {generationMatchKey} from '../src/generation-match';
import {carouselRecipeIds,type StoryPlan,type CarouselStyle} from '../src/story-carousel';
import {protectedScreen,mockSession} from './helpers/authenticated-session';

function storyPlan(count:number,style:CarouselStyle='story',references:{id:string;purpose:'subject'|'style'}[]=[]):StoryPlan{
  return {version:3,style:style==='auto'?'story':style,compositionPolicy:'varied',referenceRoles:references.map(ref=>({referenceId:ref.id,role:ref.purpose,summary:'첨부한 원본 사진'})),continuity:'같은 매장의 친구 둘과 흰 접시 한 개',cards:Array.from({length:count},(_,i)=>({
    caption:i===count-1?'한 판 더 주세요':`피자 이야기 ${i+1}`,
    scene:`같은 피자 매장에서 이어지는 장면 ${i+1}`,
    body:'매장에서 함께 나누는 피자.',purpose:i===0?'hook':i===count-1?'cta':'scene',layout:style==='editorial'?'editorial':'immersive',motion:'',
    primarySkill:carouselRecipeIds[i],accentSkills:[],composition:i===0?'hero':i===count-1?'closing':i%2?'editorial':'detail',modelPolicy:'new',referenceIds:references.map(ref=>ref.id),protectedRegions:[]
  }))};
}

async function carouselFixture(page:Page,credits=100,language:'ko'|'en'='ko'){
  await protectedScreen(page,mockSession('carousel-owner'));
  await page.addInitScript(value=>localStorage.setItem('aiadcast.ui-language',value),language);
  const variantImages=await Promise.all(['#a8472f','#246f81'].map(background=>sharp({create:{width:320,height:400,channels:4,background}}).png().toBuffer()));
  // Transport-only images and a simulated wallet; no provider or paid API can be called.
  const submissions:any[]=[],plans:any[]=[],jobs:any[]=[];
  let batchId='';
  await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1},wallet:{available:0,reserved:0,credits:{available:credits,reserved:0}},budget:{limitMicros:1000000},assistant:{available:true}}}));
  await page.route('**/api/assistant',r=>{
    const body=r.request().postDataJSON();plans.push(body);
    return r.fulfill({json:{requestId:body.requestId,plan:storyPlan(body.count==='auto'?6:body.count,body.style,body.references)}});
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
    for(let i=0;i<body.batch.count;i++){
      const png=variantImages[i%variantImages.length],hash=createHash('sha256').update(png).digest('hex');
      jobs.push({
      id:'carousel-card-'+i,projectId:batchId+'-'+(i+1),mode:'creative',state:'ready',sourceHash:null,
      requestFingerprint:fingerprint,artifactId:hash,composition:'complete-ad',compositionKey:body.request.output.compositionKey,
      model:'fixture',createdAt:'2026-11-28T00:00:00Z',creditUnit:'credit-v2',creditCost:5,creditCaptured:true,
      artifact:{id:hash,sha256:hash,width:320,height:400,role:'creative',dataUrl:'data:image/png;base64,'+png.toString('base64')}
      });
    }
    return r.fulfill({json:{id:batchId}});
  });
  return {submissions,plans};
}

test('chosen trust objective and square placement reach the image carousel planner',async({page})=>{
  const {plans,submissions}=await carouselFixture(page);
  await page.goto('/#image-carousel');
  const form=page.locator('.consumer-create:visible');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('동네 식당');
  await form.getByLabel('상세설명',{exact:true}).fill('주방에서 직접 준비하는 점심 메뉴를 소개해 주세요.');
  await form.getByLabel('목적 선택').selectOption('trust');
  const ratio=form.getByLabel('출력 비율',{exact:true});
  await expect(ratio.locator('option:checked')).toHaveText('4:5 · 인스타그램 이미지 피드');
  await ratio.selectOption({label:'1:1 · 링크드인 · 페이스북 피드'});
  await form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true}).click();
  await expect.poll(()=>plans.length).toBe(1);
  expect(plans[0]).toMatchObject({count:'auto',format:'1:1',planVersion:3});
  expect(JSON.parse(plans[0].brief).objective).toBe('trust');
  expect(submissions).toHaveLength(0);
});

test('a photo and a custom carousel prompt can be reviewed, edited, reopened and submitted once',async({page})=>{
 const {plans,submissions}=await carouselFixture(page);
 await page.goto('/#image-carousel');
 const form=page.locator('.consumer-create:visible');
 await form.getByLabel('상품명',{exact:true}).fill('화덕 피자');
 await form.getByLabel('상세설명',{exact:true}).fill('점심 피자를 소개합니다.');
 const buffer=await sharp({create:{width:160,height:160,channels:3,background:'#eec'}}).png().toBuffer();
 await form.getByLabel('참조사진 추가').setInputFiles({name:'pizza.png',mimeType:'image/png',buffer});
 const review=form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true});
 await review.click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByLabel('이미지에 넣을 문구')).toHaveCount(6);
 expect(JSON.parse(plans[0].brief).authorPrompt).toBeUndefined();
 await dialog.getByRole('button',{name:'취소',exact:true}).click();
 await form.getByRole('button',{name:'프롬프트 직접 입력',exact:true}).click();
 const prompt='1장 — 소개\n제목: 점심에 만나는 피자\n2장 — 문의\n장면: 오븐에서 나온 피자';
 await form.getByLabel('내 프롬프트',{exact:true}).fill(prompt);
 await review.click();
 await expect(dialog.getByLabel('이미지에 넣을 문구').first()).toHaveValue('점심에 만나는 피자');
 expect(plans[0].references).toHaveLength(1);
 expect(JSON.parse(plans[1].brief).authorPrompt).toBe(prompt);
 const scene='피자 한 조각의 단면';
 await dialog.getByRole('region',{name:'2번 카드 구성',exact:true}).getByText('장면·사진 자세히',{exact:true}).click();
 await dialog.getByRole('region',{name:'2번 카드 구성',exact:true}).getByRole('textbox',{name:/^장면/}).fill(scene);
 await dialog.getByRole('button',{name:'취소',exact:true}).click();
 await review.click();
 await expect(dialog.getByRole('region',{name:'2번 카드 구성',exact:true}).getByRole('textbox',{name:/^장면/,includeHidden:true})).toHaveValue(scene);
 expect(plans).toHaveLength(2);
 expect(submissions).toHaveLength(0);
 await dialog.getByRole('button',{name:'캐러셀 2장 생성',exact:true}).click();
 await expect.poll(()=>submissions.length).toBe(1);
 expect(submissions[0].batch.storyPlan.cards[1].scene).toBe(scene);
});

async function openCarousel(page:Page){
  await page.goto('/#carousel');
  const form=page.locator('.consumer-create');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('피자 이야기');
  await form.getByLabel('무엇을 소개할까요?',{exact:true}).fill('친구 둘이 마지막 피자 한 조각을 두고 한 판 더 주문해요.');
  return form;
}

async function revealCarouselQuestions(page:Page){
  const questions=page.locator('.consumer-create .carousel-questions');
  // Scroll normally; keep the real sticky submit bar in place for this check.
  await questions.evaluate(element=>{
    const bar=element.closest('form')!.querySelector('.wizard-actions')!,box=element.getBoundingClientRect();
    const bottom=['sticky','fixed'].includes(getComputedStyle(bar).position)?Math.min(innerHeight,bar.getBoundingClientRect().top):innerHeight;
    window.scrollBy({top:box.top-Math.max(16,(bottom-box.height)/2),behavior:'instant'});
  });
  await expect.poll(()=>questions.evaluate(element=>{
    const bar=element.closest('form')!.querySelector('.wizard-actions')!,box=element.getBoundingClientRect();
    const bottom=['sticky','fixed'].includes(getComputedStyle(bar).position)?Math.min(innerHeight,bar.getBoundingClientRect().top):innerHeight;
    const fields=[...element.querySelectorAll('textarea')],last=fields.at(-1)!.getBoundingClientRect();
    return {
      wholeQuestionAreaVisible:box.top>=8&&box.bottom<=bottom-8,
      actionAboveSubmit:last.bottom<=bottom-8,
      inputsReceivePointer:fields.every(field=>{const rect=field.getBoundingClientRect();return [rect.top+12,rect.bottom-12].every(y=>document.elementFromPoint(rect.left+rect.width/2,y)===field);})
    };
  })).toEqual({wholeQuestionAreaVisible:true,actionAboveSubmit:true,inputsReceivePointer:true});
  const action=questions.locator('textarea').last(),value=await action.inputValue();
  await action.click({position:{x:18,y:18}});await expect(action).toBeFocused();
  await action.press('ControlOrMeta+End');await action.press('Space');await expect(action).toHaveValue(value+' ');
  await action.press('Backspace');await expect(action).toHaveValue(value);
  return questions;
}

test('three questions restore with business details and send every reference and the selected count to AI planning',async({page},testInfo)=>{
  const {plans,submissions}=await carouselFixture(page);
  await page.goto('/#carousel');
  const form=page.locator('.consumer-create');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('health');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('hospital');
  await form.getByRole('checkbox',{name:'위 내용을 확인했으며 광고 제작 시 반영하겠습니다.',exact:true}).check();
  await form.getByRole('button',{name:'확인하고 진행',exact:true}).click();
  const introduction=form.getByLabel('무엇을 소개할까요?',{exact:true});
  const emphasis=form.getByLabel('무엇을 강조할까요?',{exact:true});
  const action=form.getByLabel('손님이 무엇을 하면 좋을까요?',{exact:true});
  await form.getByRole('button',{name:'직접 쓰기',exact:true}).click();
  await expect(form.getByLabel('원하는 광고 한 줄',{exact:true})).toHaveCount(0);
  await expect(form.getByLabel('추가 요청',{exact:true})).toHaveCount(0);
  await expect(introduction).toHaveAttribute('placeholder','예: 얼굴 탄력과 처짐으로 고민하는 고객을 위한 성형외과 리프팅 진료를 소개해주세요. 피부 고민에 공감하고 상담 예약으로 이어지는 광고를 만들어주세요.');
  await expect(emphasis).toHaveAttribute('placeholder','예: 실제 병원 사진과 의료진 정보를 활용해 전문적이고 신뢰감 있는 분위기를 보여주세요. 개인별 고민을 확인하는 상담을 중심으로 구성하고, 과장된 시술 효과는 표현하지 마세요.');
  await expect(action).toHaveAttribute('placeholder','예: 병원 홈페이지에서 진료 정보를 확인하고 상담을 예약하도록 안내해주세요.');
  await expect(introduction).toHaveAttribute('maxlength','2000');
  await expect(emphasis).toHaveAttribute('maxlength','600');
  await expect(action).toHaveAttribute('maxlength','400');
  await form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true}).click();
  await expect(form.getByRole('alert')).toHaveText('소개할 내용을 입력해주세요.');
  await expect(introduction).toBeFocused();expect(plans).toHaveLength(0);
  await form.getByLabel('서비스명',{exact:true}).fill('리팅 진료 안내');
  const questions={introduction:'리팅성형외과의 리프팅 진료를 신뢰감 있게 소개해주세요.',emphasis:'첨부한 의료진 소개와 실제 전후 사진을 강조해주세요.',action:'마지막에는 홈페이지 상담 예약을 안내해주세요.'};
  await introduction.fill(questions.introduction);await emphasis.fill(questions.emphasis);await action.fill(questions.action);
  await form.locator('summary').filter({hasText:'회사 정보'}).click();
  await form.getByLabel('회사명',{exact:true}).fill('리팅성형외과의원');
  await form.getByLabel('연락처',{exact:true}).fill('02-1234-5678');
  await form.getByLabel('이메일 주소',{exact:true}).fill('clinic@example.com');
  await form.getByLabel('홈페이지',{exact:true}).fill('https://clinic.example.com/consult');
  await form.getByRole('combobox',{name:'캐러셀 장수',exact:true}).selectOption('8');
  const images=await Promise.all(['#d9cdf5','#e9ecf2'].map(background=>sharp({create:{width:240,height:320,channels:4,background}}).png().toBuffer()));
  await form.getByLabel('참조사진 추가').setInputFiles(images.map((buffer,i)=>({name:`source-${i+1}.png`,mimeType:'image/png',buffer})));
  await expect(form.locator('.reference-photos img')).toHaveCount(2);
  // Read back the actual persisted workspace before reloading the production screen.
  await expect.poll(()=>page.evaluate(()=>new Promise<string>((resolve,reject)=>{
    const request=indexedDB.open('aiadcast-workspace-drafts',1);
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{const db=request.result,read=db.transaction('drafts').objectStore('drafts').getAll();read.onerror=()=>reject(read.error);read.onsuccess=()=>{resolve(read.result.find(value=>value.wizard?.project.carouselAction)?.wizard.project.carouselAction??'');db.close();};};
  }))).toBe(questions.action);
  await page.reload();
  await expect(introduction).toHaveValue(questions.introduction);await expect(emphasis).toHaveValue(questions.emphasis);await expect(action).toHaveValue(questions.action);
  await expect(form.getByRole('combobox',{name:'캐러셀 장수',exact:true})).toHaveValue('8');
  await expect(form.locator('.reference-photos img')).toHaveCount(2);
  const questionsArea=await revealCarouselQuestions(page);
  await questionsArea.screenshot({path:testInfo.outputPath('carousel-three-questions-ko.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('이미지에 넣을 문구')).toHaveCount(8);
  expect(plans).toHaveLength(1);expect(plans[0]).toMatchObject({planVersion:3,count:8,style:'auto'});
  const brief=JSON.parse(plans[0].brief);
  expect(brief.questions).toEqual(questions);
  expect(brief.product).toBe('리팅 진료 안내');
  expect(brief.advertiser).toMatchObject({kind:'service',field:{id:'health',label:'의료·바이오'},industry:{category:'hospital',detail:'병원·의원'}});
  expect(brief.business).toEqual({company:{display:true,value:'리팅성형외과의원'},contact:{display:true,value:'02-1234-5678'},email:{display:true,value:'clinic@example.com'},website:{display:true,value:'https://clinic.example.com/consult'}});
  expect(plans[0].references.map((ref:{id:string})=>ref.id)).toEqual(images.map(bytes=>createHash('sha256').update(bytes).digest('hex')));
  expect(plans[0].references.every((ref:{image:string;purpose:string})=>ref.purpose==='subject'&&ref.image.startsWith('data:image/jpeg;base64,'))).toBe(true);
  expect(submissions).toHaveLength(0);
  await dialog.getByRole('button',{name:'취소',exact:true}).click();
  // A changed business visibility choice and goal must create a fresh AI brief.
  await form.locator('summary').filter({hasText:'회사 정보'}).click();
  await form.getByRole('checkbox',{name:'이메일 주소 광고에 표시',exact:true}).uncheck();
  await action.fill('마지막에는 전화 상담을 안내해주세요.');
  await form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true}).click();
  await expect(dialog.getByLabel('이미지에 넣을 문구')).toHaveCount(8);
  expect(plans).toHaveLength(2);expect(plans[1].requestId).not.toBe(plans[0].requestId);
  expect(JSON.parse(plans[1].brief).questions.action).toBe('마지막에는 전화 상담을 안내해주세요.');
  expect(JSON.parse(plans[1].brief).business.email).toEqual({display:false});
  expect(plans[1].brief).not.toContain('clinic@example.com');expect(submissions).toHaveLength(0);
});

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
    // Scene settings are folded under each card; open them to edit.
    for(const summary of await dialog.getByText('장면·사진 자세히',{exact:true}).all())await summary.click();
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

test('the dedicated English carousel route keeps standard feed controls separate and preserves entered copy',async({page},testInfo)=>{
  const {plans,submissions}=await carouselFixture(page,100,'en');
  await page.goto('/#carousel');
  const form=page.locator('.consumer-create'),counts=form.getByRole('combobox',{name:'Carousel card count',exact:true});
  const introduction=form.getByRole('textbox',{name:'What would you like to introduce?',exact:true});
  const emphasis=form.getByRole('textbox',{name:'What would you like to highlight?',exact:true});
  const action=form.getByRole('textbox',{name:'What should customers do next?',exact:true});
  await form.getByRole('button',{name:'Write my own',exact:true}).click();
  await introduction.fill('Introduce the supplied product.');
  await emphasis.fill('Keep the original shape and label.');
  await action.fill('Visit the supplied website.');
  await expect(form.getByLabel('Your ad in one line',{exact:true})).toHaveCount(0);
  await expect(form.getByLabel('Additional requests',{exact:true})).toHaveCount(0);
  const questionsArea=await revealCarouselQuestions(page);
  await questionsArea.screenshot({path:testInfo.outputPath('carousel-three-questions-en.png')});
  await expect(counts).toHaveValue('4');
  await expect(counts.locator('option')).toHaveText(['2 cards','3 cards','4 cards','5 cards','6 cards','7 cards','8 cards','9 cards','10 cards']);
  await counts.selectOption('7');
  await expect(form.locator('.carousel-count-summary span')).toHaveText('7 cards · Instagram feed 4:5');
  await expect(form.locator('.carousel-count-summary strong')).toHaveText('35 credits');
  expect((await counts.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await form.locator('.carousel-count-section').screenshot({path:testInfo.outputPath('carousel-count-dropdown-en.png')});
  await page.goto('/#create');
  await expect(introduction).toHaveCount(0);await expect(emphasis).toHaveCount(0);await expect(action).toHaveCount(0);
  await expect(form.getByRole('group',{name:'Image format',exact:true})).toHaveCount(0);
   await expect(form.getByRole('textbox',{name:'Description',exact:true})).toHaveValue('Introduce the supplied product.');
  await expect(form.getByRole('textbox',{name:'Additional requests',exact:true})).toHaveValue('Keep the original shape and label.');
  const standard=form.getByRole('group',{name:'Number of images',exact:true});
  await expect(counts).toHaveCount(0);
  await expect(standard.getByRole('button')).toHaveText(['1','2','4','6','8','10']);
  await expect(standard.getByRole('button',{name:'1',exact:true})).toHaveAttribute('aria-pressed','true');
  await standard.getByRole('button',{name:'6',exact:true}).click();
  await page.goto('/#carousel');
  await expect(action).toHaveValue('Visit the supplied website.');
  await expect(counts).toHaveValue('6');
  await page.goto('/#create');
  await standard.getByRole('button',{name:'1',exact:true}).click();
  await page.goto('/#carousel');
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
  await form.getByLabel('무엇을 강조할까요?',{exact:true}).fill('겨울 선물 분위기로, 같은 상품을 서로 다른 공간에서 보여주세요.');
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

test('still image results require saving before separate motion creation and retain the carousel AI-video return path',async({page},testInfo)=>{
  const {plans,submissions}=await carouselFixture(page);
  const form=await openCarousel(page);
  await form.getByRole('combobox',{name:'캐러셀 장수',exact:true}).selectOption('2');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'캐러셀 2장 생성',exact:true}).click();
  const results=page.locator('.batch-results');
  await expect(results.locator('.batch-grid img')).toHaveCount(2);
  await results.getByLabel('전체 선택',{exact:true}).check();
  await expect(results.getByRole('button',{name:'영상으로 만들기',exact:true})).toHaveCount(0);
  await expect(results.getByRole('button',{name:'이미지·영상으로 편집',exact:true})).toHaveCount(0);
  const savedPaths:string[]=[];
  await results.getByLabel('전체 선택',{exact:true}).uncheck();
  for(const index of [1,2]){
    await results.getByLabel(`광고 ${index}`,{exact:true}).check();
    await expect(results.getByRole('button',{name:'정밀 편집',exact:true})).toBeVisible();
    await expect(results.getByRole('button',{name:'선택 공유 (1)',exact:true})).toBeEnabled();
    const download=page.waitForEvent('download');
    await results.getByRole('button',{name:'선택 저장 (1)',exact:true}).click();
    const file=await download;
    const path=testInfo.outputPath(`saved-card-${index}.png`);
    await file.saveAs(path);savedPaths.push(path);
    await expect(results.getByRole('button',{name:'영상으로 만들기',exact:true})).toHaveCount(0);
    await expect(results.getByRole('button',{name:'이미지·영상으로 편집',exact:true})).toHaveCount(0);
    await results.getByLabel(`광고 ${index}`,{exact:true}).uncheck();
  }
  await page.goto('/#projects');
  const saved=page.locator('.ad-card').filter({has:page.locator('.project-tile-caption strong',{hasText:/피자 이야기.* · 2$/})});
  await expect(saved.getByRole('button',{name:'영상으로 만들기',exact:true})).toBeEnabled();
  await saved.getByRole('button',{name:'영상으로 만들기',exact:true}).click();
  await expect(page).toHaveURL(/#video$/);
  await page.goto('/#feed-motion');
  await expect(page.getByRole('heading',{name:'원페이지 모션 광고 만들기',exact:true})).toBeVisible();
  await page.getByLabel('사진·영상 첨부',{exact:true}).setInputFiles(savedPaths);
  await expect(page.getByRole('listitem',{name:'1번 장면',exact:true})).toContainText('saved-card-1.png');
  await expect(page.getByRole('listitem',{name:'2번 장면',exact:true})).toContainText('saved-card-2.png');
  await expect(page.getByRole('button',{name:/AI 광고 만들기/})).toBeVisible();
  await expect(page.getByText('입력한 구성과 자료는 이 기기에 자동 보관됩니다.',{exact:true})).toBeVisible();
  // The separate mixed-card workflow remains available through its own page.
  await page.goto('/#carousel-media');
  await expect(page.getByRole('heading',{name:'사진·영상 캐러셀 만들기',exact:true})).toBeVisible();
  await page.getByLabel('캐러셀 사진·영상 첨부',{exact:true}).setInputFiles(savedPaths);
  await expect(page.getByRole('button',{name:/^\d+번 카드 선택$/})).toHaveCount(2);
  await expect(page.locator('.mc-source-name')).toContainText('saved-card-1.png');
  await page.getByRole('checkbox',{name:'문구 표시',exact:true}).uncheck();
  await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'2번 카드 선택',exact:true}).click();
  await expect(page.locator('.mc-source-name')).toContainText('saved-card-2.png');
  await page.getByRole('checkbox',{name:'문구 표시',exact:true}).uncheck();
  await expect(page.locator('.mc-save-status')).toContainText('보관했습니다.');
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
  await expect(page.getByRole('link',{name:'릴스·숏츠로 돌아가기',exact:true})).toHaveAttribute('href','#shortform');
  await expect(page.getByRole('link',{name:'캐러셀로 돌아가기',exact:true})).toHaveCount(0);
});

test('precision edit uses only the selected carousel card and saves a separate verified PNG',async({page},testInfo)=>{
  const {submissions}=await carouselFixture(page);
  const quote={unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'};
  await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,selectiveEdit:true,creditQuote:quote},assistant:{available:true},wallet:{available:0,reserved:0,credits:{available:100,reserved:0}},budget:{limitMicros:1000000}}}));
  const form=await openCarousel(page);
  await form.getByRole('combobox',{name:'캐러셀 장수',exact:true}).selectOption('2');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'캐러셀 2장 생성',exact:true}).click();
  const results=page.locator('.batch-results'),gallery=results.locator('.batch-grid img');
  await expect(gallery).toHaveCount(2);
  await expect(page.getByText('카드 한 장을 선택하면 정밀 편집할 수 있어요. 수정본은 사본으로 저장됩니다.')).toBeVisible();
  const readCards=()=>gallery.evaluateAll(async nodes=>Promise.all(nodes.map(async img=>{
    const bytes=await (await fetch((img as HTMLImageElement).src)).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  })));
  const originals=await readCards();
  expect(originals[0]).not.toBe(originals[1]);
  let edits=0,accepts=0,editedHash='';
  let receipt:any;
  const prompt='이 카드의 가격을 29,000원으로 변경';
  await page.route('**/api/selective-edits/upload',async r=>{
    edits++;
    const input=r.request().postDataJSON(),bytes=Buffer.from(input.original.dataUrl.split(',')[1],'base64');
    expect(input.prompt).toContain(prompt);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(originals[1]);
    expect(input.sourceHash).toBe(originals[1]);
    const {width,height}=input.original,maskHash='a'.repeat(64);
    const png=await sharp(bytes).composite([{input:await sharp({create:{width:16,height:16,channels:4,background:'#eeeeee'}}).png().toBuffer(),left:0,top:0}]).png().toBuffer();
    editedHash=createHash('sha256').update(png).digest('hex');
    receipt={id:'edited-carousel-image',requestId:input.requestId,projectId:input.projectId,state:'ready',mode:'creative',model:'fixture',createdAt:new Date().toISOString(),artifactId:editedHash,
      artifact:{id:editedHash,sha256:editedHash,width,height,role:'creative',dataUrl:'data:image/png;base64,'+png.toString('base64')},
      selectiveEdit:{sourceJobId:input.sourceJobId,sourceProjectId:input.sourceJobId,sourceHash:input.sourceHash,maskHash},
      preservation:{version:1,sourceHash:input.sourceHash,maskHash,resultHash:editedHash,width,height,selectedPixels:256,changedSelectedPixels:256,changedOutsidePixels:0,bounds:{x:0,y:0,width:16,height:16},semanticQuality:'not-assessed'}};
    await r.fulfill({json:{job:receipt}});
  });
  await page.route('**/api/generations/edited-carousel-image/accept',r=>{
    accepts++;expect(r.request().postDataJSON().artifactId).toBe(editedHash);
    return r.fulfill({json:{job:{...receipt,state:'accepted'}}});
  });
  await results.getByLabel('광고 2',{exact:true}).check();
  await results.getByRole('button',{name:'정밀 편집',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'정밀 편집',exact:true});
  await editor.getByRole('textbox').fill(prompt);
  page.once('dialog',modal=>modal.accept());
  await editor.getByRole('button',{name:/^수정하기/}).click();
  await expect(editor.getByLabel('원본과 수정본 비교')).toBeVisible();
  const download=page.waitForEvent('download');
  await editor.getByRole('button',{name:'수정본 저장',exact:true}).click();
  const pngPath=testInfo.outputPath('carousel-card-02-edited.png');
  await (await download).saveAs(pngPath);
  expect(createHash('sha256').update(await readFile(pngPath)).digest('hex')).toBe(editedHash);
  await editor.getByRole('button',{name:'닫기'}).click();
  expect(await readCards()).toEqual(originals);
  expect(submissions).toHaveLength(1);expect(edits).toBe(1);expect(accepts).toBe(1);
  await page.goto('/#projects');
  await expect(page.locator('.project-tile-caption strong').filter({hasText:'수정 사본'}).first()).toBeVisible();
});

for (const [format,note,count] of [['1:1','상담 예약으로 마무리해주세요.',6],['4:5','다섯 장으로 만들어주세요.',5],['9:16','7장으로 소개해주세요.',7]] as const){
 test(`image carousel uses the approved ${format} format and quotes the planned ${count} cards`,async({page})=>{
  const {plans,submissions}=await carouselFixture(page);
  await page.goto('/#image-carousel');
  const form=page.locator('.consumer-create');
  await expect(form.getByRole('heading',{name:'캐러셀 이미지 만들기'})).toBeVisible();
  await expect(form.getByRole('combobox',{name:'캐러셀 장수'})).toHaveCount(0);
  const ratio=form.getByLabel('출력 비율',{exact:true});
  await expect(ratio).toHaveValue('4:5');
  expect(await ratio.locator('option').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value).sort())).toEqual(['1:1','4:5','9:16']);
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('동네 식당');
  await form.getByLabel('상세설명',{exact:true}).fill('동네 식당의 점심 메뉴를 소개합니다.');
  await form.getByLabel('추가 요청',{exact:true}).fill(note);
  await ratio.selectOption(format);
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('이미지에 넣을 문구')).toHaveCount(count);
  await expect(dialog.locator('.batch-summary')).toContainText(`${format} · ${count}장`);
  expect(plans[0]).toMatchObject({count:format==='1:1'?'auto':count,format});
  expect(submissions).toHaveLength(0);
  await dialog.getByRole('button',{name:`캐러셀 ${count}장 생성`}).click();
  await expect.poll(()=>submissions.length).toBe(1);
  expect(submissions[0].batch.quote).toMatchObject({count,creditsUsed:5*count});
  expect(submissions[0].request.output.format).toBe(format);
  if(format==='4:5'){
   await page.locator('.batch-results').getByRole('button',{name:'새 광고',exact:true}).click();
   await expect(page).toHaveURL(/#image-carousel$/);
   const fresh=page.locator('.consumer-create:visible');
   await expect(fresh.getByRole('heading',{name:'캐러셀 이미지 만들기',exact:true})).toBeVisible();
   await expect(fresh.getByLabel('상세설명',{exact:true})).toHaveValue('');
   await expect(fresh.getByLabel('추가 요청',{exact:true})).toHaveValue('');
   expect(submissions).toHaveLength(1);
  }
 });
}

test('a completed carousel opens its filled inputs without submitting again',async({page})=>{
  const {submissions}=await carouselFixture(page);
  const form=await openCarousel(page);
  await form.getByRole('combobox',{name:'캐러셀 장수',exact:true}).selectOption('2');
  await form.getByRole('button',{name:'캐러셀 구성 만들기'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'캐러셀 2장 생성',exact:true}).click();
  await expect(page.locator('.batch-grid img')).toHaveCount(2);
  await page.getByRole('button',{name:'입력 내용 보기·수정'}).click();
  await expect(page).toHaveURL(/#image-carousel$/);
  const restored=page.locator('.consumer-create:visible');
  await expect(restored.locator('input[value="피자 이야기"]')).toBeVisible();
  await expect(restored.getByRole('textbox',{name:'상세설명',exact:true})).toHaveValue('친구 둘이 마지막 피자 한 조각을 두고 한 판 더 주문해요.');
  expect(submissions).toHaveLength(1);
});

test('carousel distinguishes a disconnected readiness check from a lost plan response',async({page})=>{
  const {submissions}=await carouselFixture(page);
  await page.goto('/#image-carousel');
  const form=page.locator('.consumer-create:visible');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('동네 식당');
  await form.getByLabel('상세설명',{exact:true}).fill('주방에서 준비하는 점심 메뉴입니다.');
  const ids:string[]=[];
  await page.route('**/api/assistant',async route=>{
    const body=route.request().postDataJSON();ids.push(body.requestId);
    if(ids.length===1)return route.abort('connectionreset');
    return route.fulfill({json:{requestId:body.requestId,plan:storyPlan(4,body.style,body.references)}});
  });
  await page.route('**/api/status',route=>route.abort('connectionreset'));
  const create=form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true});
  await create.click();
  await expect(form.getByRole('alert')).toContainText('이번에는 구성 분석을 요청하지 않았습니다');
  expect(ids).toHaveLength(0);
  await page.route('**/api/status',route=>route.fulfill({json:{generation:{enabled:true,batchVersion:1},wallet:{available:0,reserved:0,credits:{available:100,reserved:0}},budget:{limitMicros:1000000},assistant:{available:true}}}));
  await create.click();
  await expect(form.getByRole('alert')).toContainText('기존 요청 확인');
  await expect(form.getByRole('button',{name:'새 구성 분석 요청'})).toHaveCount(0);
  await form.getByRole('button',{name:'기존 요청 확인',exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(ids).toHaveLength(2);expect(ids[0]).toEqual(ids[1]);
  expect(submissions).toHaveLength(0);
});

test('cancel and edit the brief or additional request opens a revised review with one plan per change',async({page})=>{
  const {submissions}=await carouselFixture(page);
  const calls:{requestId:string;brief:string}[]=[];
  await page.route('**/api/assistant',async route=>{
    const body=route.request().postDataJSON();
    const {introduction,emphasis}=JSON.parse(body.brief).questions;
    calls.push(body);
    const plan=storyPlan(4,body.style,body.references);
    plan.cards[0].caption=emphasis||introduction;
    await route.fulfill({json:{requestId:body.requestId,plan}});
  });
  await page.goto('/#image-carousel');
  const form=page.locator('.consumer-create:visible');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('동네 식당');
  const description=form.getByLabel('상세설명',{exact:true}),extra=form.getByLabel('추가 요청',{exact:true});
  const primary=form.locator('.wizard-actions button[type=submit]'),review=page.getByRole('dialog');
  await description.fill('매일 굽는 호밀빵');
  for (const [i,caption] of ['매일 굽는 호밀빵','오븐에서 막 나온 소금빵','주말 브런치 예약'].entries()){
    if(i===1)await description.fill(caption);
    if(i===2)await extra.fill(caption);
    await primary.click();
    await expect(review.getByLabel('이미지에 넣을 문구').first()).toHaveValue(caption);
    await review.getByRole('button',{name:'취소',exact:true}).click();
    await expect(review).toHaveCount(0);
  }
  await primary.click();
  await expect(review.getByLabel('이미지에 넣을 문구').first()).toHaveValue('주말 브런치 예약');
  expect(calls).toHaveLength(3);
  expect(new Set(calls.map(body=>body.requestId)).size).toBe(3);
  expect(JSON.parse(calls[2].brief).questions).toMatchObject({introduction:'오븐에서 막 나온 소금빵',emphasis:'주말 브런치 예약'});
  expect(submissions).toHaveLength(0);
});

test('a terminal plan offers one fresh analysis and an edit discards its old receipt',async({page})=>{
  const {submissions}=await carouselFixture(page),ids:string[]=[];
  await page.route('**/api/assistant',async route=>{
    const body=route.request().postDataJSON();
    ids.push(body.requestId);
    if(ids.length<=2)return route.fulfill({status:502,json:{error:{code:'PROVIDER_UNCERTAIN'}}});
    expect(JSON.parse(body.brief).questions.emphasis).toBe('예약 안내');
    return route.fulfill({json:{requestId:body.requestId,plan:storyPlan(4,body.style,body.references)}});
  });
  await page.goto('/#image-carousel');
  const form=page.locator('.consumer-create:visible');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('dining');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('restaurant');
  await form.getByLabel('서비스명',{exact:true}).fill('동네 식당');
  await form.getByLabel('상세설명',{exact:true}).fill('주말 점심');
  const create=form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true});
  const restart=form.getByRole('button',{name:'새 구성 분석 요청',exact:true});
  await create.click();
  await expect(restart).toBeVisible();
  await expect(form.getByRole('button',{name:'기존 요청 확인'})).toHaveCount(0);
  await restart.click();
  await expect(form.getByRole('alert')).toContainText('이전 분석에서');
  await form.getByLabel('추가 요청',{exact:true}).fill('예약 안내');
  await expect(form.getByRole('alert')).toHaveCount(0);
  await create.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(ids).toHaveLength(3);
  expect(new Set(ids).size).toBe(3);
  expect(submissions).toHaveLength(0);
});

test('six ordered clinic uploads and an eight-card description reach the image carousel review without generating images',async({page})=>{
 const {plans,submissions}=await carouselFixture(page);
 await page.route('**/api/assistant',route=>{
   const body=route.request().postDataJSON();
   plans.push(body);
   const board=storyPlan(body.count,body.style,body.references);
   board.referenceRoles=body.references.map((ref:{id:string})=>({referenceId:ref.id,role:'mixed',summary:'[clinical arrows] one upward mark'}));
   board.cards.forEach((card,i)=>{
     const id=body.references[i-1]?.id;
     card.referenceIds=id?[id]:[];
     card.protectedRegions=id?[{referenceId:id,kind:'before-after',crop:{x:15,y:580,width:970,height:390}}]:[];
   });
   return route.fulfill({json:{requestId:body.requestId,plan:board}});
 });
 await page.goto('/#image-carousel');
 const form=page.locator('.consumer-create:visible');
 await form.getByRole('button',{name:'서비스',exact:true}).click();
 await form.getByLabel('분야',{exact:true}).selectOption('health');
 await form.getByLabel('세부 업종',{exact:true}).selectOption('hospital');
 await form.getByLabel('위 내용을 확인했으며 광고 제작 시 반영하겠습니다.').check();
 await form.getByRole('button',{name:'확인하고 진행'}).click();
 await form.getByLabel('서비스명',{exact:true}).fill('성형외과 상담');
 await form.getByLabel('상세설명',{exact:true}).fill('6가지 시술을 소개하는 8장 캐러셀. 하단 전후 사진과 촬영 시점을 유지해 주세요.');
 await form.getByLabel('추가 요청',{exact:true}).fill('첨부 이미지 01~06을 순서대로 한 장씩 사용하고 상단 새 모델에 각 시술 화살표를 표시해 주세요.');
 const inputs=await Promise.all(Array.from({length:6},async(_,index)=>({
   name:'procedure-'+(index+1)+'.png',mimeType:'image/png',
   buffer:await sharp({create:{width:240,height:320,channels:3,background:{r:20+index*20,g:80,b:105}}}).png().toBuffer()
 })));
 await form.getByLabel('참조사진 추가').setInputFiles(inputs);
 await expect(form.locator('.reference-photos img')).toHaveCount(6);
 await form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true}).click();
 await expect(page.getByRole('dialog').getByLabel('이미지에 넣을 문구')).toHaveCount(8);
 expect(plans).toHaveLength(1);
 expect(plans[0].count).toBe(8);
 expect(plans[0].references.map((r:{id:string})=>r.id)).toEqual(inputs.map(input=>createHash('sha256').update(input.buffer).digest('hex')));
 expect(submissions).toHaveLength(0);
});

test('four closing chips choose the last action, and writing my own stays available',async({page},testInfo)=>{
  const {plans}=await carouselFixture(page);
  await page.goto('/#carousel');
  const form=page.locator('.consumer-create');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('health');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('hospital');
  await form.getByRole('checkbox',{name:'위 내용을 확인했으며 광고 제작 시 반영하겠습니다.',exact:true}).check();
  await form.getByRole('button',{name:'확인하고 진행',exact:true}).click();
  const chips=form.getByRole('group',{name:'마지막 행동 빠른 선택',exact:true});
  await expect(chips.getByRole('button')).toHaveText(['구매','문의','예약','방문']);
  await expect(form.getByLabel('손님이 무엇을 하면 좋을까요?',{exact:true})).toHaveCount(0);
  await chips.getByRole('button',{name:'예약',exact:true}).click();
  await expect(chips.getByRole('button',{name:'예약',exact:true})).toHaveAttribute('aria-pressed','true');
  await chips.getByRole('button',{name:'예약',exact:true}).click();
  await expect(chips.getByRole('button',{name:'예약',exact:true})).toHaveAttribute('aria-pressed','false');
  await chips.getByRole('button',{name:'문의',exact:true}).click();
  await form.getByLabel('무엇을 소개할까요?',{exact:true}).fill('리프팅 진료를 소개해주세요.');
  await page.screenshot({path:testInfo.outputPath('closing-action-chips.png'),fullPage:false});
  await form.getByRole('button',{name:'캐러셀 구성 만들기',exact:true}).click();
  await expect.poll(()=>plans.length).toBe(1);
  expect(JSON.parse(plans[0].brief).questions.action).toBe('편하게 문의하기');
  await expect(page.getByRole('dialog').getByLabel('이미지에 넣을 문구').first()).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('simple-review-app.png'),fullPage:false});
  await page.getByRole('dialog').getByRole('button',{name:'취소',exact:true}).click();
  await form.getByRole('button',{name:'직접 쓰기',exact:true}).click();
  const own=form.getByLabel('손님이 무엇을 하면 좋을까요?',{exact:true});
  await expect(own).toHaveValue('');
  await expect(chips.getByRole('button',{name:'문의',exact:true})).toHaveAttribute('aria-pressed','false');
  await own.fill('평일 오후에 전화 상담 안내');
  await chips.getByRole('button',{name:'방문',exact:true}).click();
  await expect(own).toHaveCount(0);
});
