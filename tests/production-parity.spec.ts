import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {expect,test,type Page} from '@playwright/test';
import {generationMatchKey} from '../src/generation-match';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {mockSession,protectedScreen} from './helpers/authenticated-session';
import sharp from 'sharp';
import {reloadDraft} from './helpers/workspace';
import {restoreOwnedWorkspace} from './helpers/owned-workspace';
import {completeAdKey} from '../src/complete-ad';
import {generatedCompatibilityKey} from '../src/generated';
import {starterProject} from '../src/consumer-campaign';
import {campaignFieldExamples} from '../src/campaign-field-examples';

function parityOrigin(native:boolean) {
  return native ? 'https://appassets.androidplatform.net' : (process.env.AIADCAST_PARITY_WEB_ORIGIN || 'http://127.0.0.1:4180');
}

async function prepareParityPage(page:Page,native:boolean,role:'member'|'admin'='member') {
  const origin = parityOrigin(native);
  if (native) {
    // Mirror the Android asset loader under its real origin, using the assets from the Android package.
    await page.route(origin+'/**', async route => {
      const path=new URL(route.request().url()).pathname;
      if (!/^\/(?:[a-zA-Z0-9_@./-]*)$/.test(path) || path.includes('..')) throw Error(path);
      const name=path==='/'?'index.html':path.slice(1);
      const body=await readFile('android/app/src/main/assets/'+name);
      const mime:Record<string,string>={html:'text/html',css:'text/css',js:'text/javascript',woff2:'font/woff2',png:'image/png',webp:'image/webp',json:'application/json'};
      await route.fulfill({body,contentType:mime[name.split('.').pop()!]??'application/octet-stream'});
    });
    await page.addInitScript(() => Object.assign(window,{
      __AIADCAST_API_ORIGIN__:'https://aiadcast-next.onrender.com',
      __AIADCAST_GOOGLE_NATIVE__:{version:1,packageId:'com.selluplabs.aiadcast.next.preview'},
      AiadcastNative:{postMessage:()=>{}}
    }));
  }
  const session={...mockSession('parity-member',role),...(native?{origin:'https://aiadcast-next.onrender.com'}:{})};
  await protectedScreen(page,session);
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  return origin;
}

for(const native of [false,true]) test('member management groups withdrawals and edits individual plans on '+(native?'Android':'web'),async({page})=>{
  const origin=await prepareParityPage(page,native,'admin');
  await page.setViewportSize({width:native?360:1280,height:850});
  const budget={limitMicros:1000000,allocatedMicros:0,spentMicros:0,heldMicros:0};
  const label='qa-member-with-long-name@example.test';
  const users=[{id:'parity-member',role:'admin',label:'테스트 관리자'},{id:'qa-member',role:'member',label}].map(user=>({
    ...user,disabled:false,wallet:{available:0,reserved:0},budget,generation:{enabled:false,reason:'GENERATION_DISABLED'}
  }));
  const events=[
    {kind:'completed',receipt:'202611200006',happened_at:'2026-11-20T09:26:41Z'},
    {kind:'requested',receipt:'202611200006',happened_at:'2026-11-20T09:26:31Z'},
    ...Array.from({length:5},(_,i)=>({kind:'joined',receipt:'private-join-id-'+i,happened_at:'2026-11-20T09:25:00Z'}))
  ];
  let plan='standard',writes=0;
  await page.route('**/api/admin/overview*',route=>route.fulfill({json:{readiness:{},budget,users,jobs:[],orders:[],audit:[]}}));
  await page.route('**/api/membership/admin',route=>route.fulfill({json:{
    members:users.map(u=>({id:u.id,role:u.role,joined_at:null,storage_plan:plan})),events
  }}));
  await page.route('**/api/membership/plan',route=>{
    expect(route.request().postDataJSON()).toEqual({userId:'qa-member',plan:'free'});
    writes++;plan='free';return route.fulfill({json:{updated:true}});
  });
  await page.goto(origin+'/#admin');
  const area=page.locator('details.member-history');
  await area.locator(':scope > summary').click();
  await expect(area.getByRole('listitem')).toHaveCount(5);
  await expect(area).not.toContainText('private-join-id');
  const receipt=area.locator('.member-history-case');
  await expect(receipt).toHaveCount(1);
  await expect(receipt.locator('summary')).toContainText('삭제 완료');
  await expect(receipt.locator('summary')).toContainText('202611200006');
  await expect(receipt.getByText('탈퇴 접수',{exact:true})).toBeHidden();
  await receipt.locator('summary').click();
  await expect(receipt.getByText('탈퇴 접수',{exact:true})).toBeVisible();
  await expect(receipt.locator('.member-history-steps time').first()).toContainText('18:26:31');
  await area.getByRole('button',{name:'이력 더 보기'}).click();
  await expect(area.getByRole('listitem')).toHaveCount(6);
  await area.getByRole('button',{name:'회원 등급',exact:true}).click();
  await expect(area.getByRole('listitem')).toHaveCount(2);
  await expect(area).not.toContainText('가입일 미기록');
  const select=area.getByRole('combobox',{name:label+' 회원 등급'});
  await expect(select).toHaveValue('standard');
  expect(await area.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await select.selectOption('free');
  await expect(select).toHaveValue('free');
  expect(writes).toBe(1);
});

for (const native of [false,true]) test('buy missing generation credits and return to the draft on '+(native?'Android':'web'),async({page})=>{
  const origin=await prepareParityPage(page,native);
  await page.setViewportSize({width:native?360:1280,height:850});
  const previousOrder={id:'previous-pack',pack:'credits-v2-100',state:'paid',unit:'credit-v2',credits:100,amount:9900,currency:'KRW',test:true};
  if(native){
    await page.addInitScript(order=>{
      Object.assign(window,{__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.121-preview',versionCode:123,packageName:'com.selluplabs.aiadcast.next.preview'}});
      const scope='parity-member@'+encodeURIComponent('https://aiadcast-next.onrender.com');
      sessionStorage.setItem('aiadcast.checkout-order:'+scope,JSON.stringify(order));
    },previousOrder);
    await page.route('**/api/checkout/orders/previous-pack',r=>r.fulfill({json:previousOrder}));
  }
  let balance=10;
  await page.route('**/api/status',r=>r.fulfill({json:{
    generation:{enabled:true,batchVersion:1,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},
    wallet:{available:0,reserved:0,credits:{available:balance,reserved:0}},
    budget:{limitMicros:8000000}
  }}));
  let writes=0;
  page.on('request',request=>{if(request.method()==='POST'&&/\/api\/(checkout\/orders|generations)$/.test(new URL(request.url()).pathname))writes++;});
  await page.goto(origin+'/#create');
  const form=page.locator('.consumer-create');
  await form.getByRole('button',{name:'서비스',exact:true}).click();
  await form.getByLabel('분야',{exact:true}).selectOption('logistics');
  await form.getByLabel('세부 업종',{exact:true}).selectOption('parcel');
  await form.getByLabel('서비스명',{exact:true}).fill('당일 택배');
  const description=form.getByRole('textbox',{name:'상세설명',exact:true});
  await description.fill('지역 당일 배송 서비스');
  await form.getByRole('button',{name:'4',exact:true}).click();
  const generate=form.getByRole('button',{name:'광고 생성',exact:true});
  await generate.click();
  const dialog=page.getByRole('dialog');
  const buy=dialog.getByRole('button',{name:'크레딧 구매하기'});
  await expect(dialog).toContainText('10크레딧이 부족');
  const confirm=dialog.getByRole('button',{name:'확인',exact:true});
  await expect(confirm).toBeDisabled();
  await expect(buy).toBeEnabled();
  expect((await buy.boundingBox())!.y).toBe((await confirm.boundingBox())!.y);
  await buy.click();
  await expect(page.getByRole('heading',{name:'크레딧 가격'})).toBeVisible();
  for(const name of ['월 요금제 가격','크레딧 가격'])await expect(page.locator('.checkout-page').getByRole('list',{name,exact:true})).toBeVisible();
  await expect(dialog).toHaveCount(0);
  balance=20;
  await page.getByRole('link',{name:'돌아가기',exact:true}).click();
  await expect(form.getByLabel('서비스명',{exact:true})).toHaveValue('당일 택배');
  await expect(description).toHaveValue('지역 당일 배송 서비스');
  await expect(form.getByRole('button',{name:'4',exact:true})).toHaveAttribute('aria-pressed','true');
  await generate.click();
  await expect(confirm).toBeEnabled();
  await expect(buy).toHaveCount(0);
  await expect(dialog.locator('dd')).toHaveText(['20','20','0']);
  expect(writes).toBe(0);
});

for(const imageCount of [1,2,10])test('web and native clients submit identical briefs and display '+imageCount+' delivered images', async ({browser}) => {
  const source = await sharp({create:{width:864,height:1536,channels:4,background:'#246790'}}).png().toBuffer();
  const sha = createHash('sha256').update(source).digest('hex');
  const evidence:unknown[] = [];
  for (const native of [false,true]) {
    const context = await browser.newContext({viewport:{width:native?390:1440,height:900},locale:'ko-KR'});
    try {
      const page = await context.newPage();
      const origin = await prepareParityPage(page,native);
      const jobs:any[]=[];
      let batchId='',count=0,submitted:any;
      await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available:160,reserved:0}},budget:{limitMicros:8000000}}}));
      await page.route('**/api/ad-batches/*',r=>r.fulfill({json:{id:batchId,jobs:jobs.map(j=>({...j,artifact:null}))}}));
      await page.route('**/api/generations/parity-*',r=>r.fulfill({json:{job:jobs.find(j=>r.request().url().endsWith(j.id))}}));
      await page.route('**/api/generations',async r=>{
        if(r.request().method()!=='POST')return r.fulfill({json:{jobs:[]}});
        count++;
        const {batch,request}=r.request().postDataJSON();
        batchId=batch.id;
        submitted={request,quote:batch.quote,count:batch.count};
        const fingerprint=createHash('sha256').update(generationMatchKey(normalizeGenerationRequest(request))).digest('hex');
        for(let i=0;i<batch.count;i++)jobs.push({id:'parity-'+i,projectId:batchId+'-'+(i+1),mode:'creative',state:'ready',sourceHash:null,requestFingerprint:fingerprint,artifactId:sha,composition:'complete-ad',compositionKey:request.output.compositionKey,model:'fixture',createdAt:'2026-11-14T00:00:00Z',creditUnit:'credit-v2',artifact:{id:sha,sha256:sha,width:864,height:1536,role:'creative',dataUrl:'data:image/png;base64,'+source.toString('base64')}});
        await r.fulfill({json:{id:batchId}});
      });
      await page.goto(origin+'/#create');
      const form=page.locator('.consumer-create');
      await form.getByRole('button',{name:'서비스',exact:true}).click();
      await form.getByLabel('분야',{exact:true}).selectOption('travel');
      await form.getByLabel('세부 업종',{exact:true}).selectOption('tickets');
      await form.getByLabel('서비스명',{exact:true}).fill('공연 티켓');
      await form.getByLabel('상세설명',{exact:true}).fill('공연 입장권, 1인 19,800원');
      await form.getByLabel('추가 요청',{exact:true}).fill('공연명과 가격을 강조해주세요');
      await form.getByRole('combobox',{name:'출력 비율',exact:true}).selectOption('9:16');
      await form.getByRole('button',{name:String(imageCount),exact:true}).click();
      await form.getByRole('button',{name:'광고 생성',exact:true}).click();
      await page.getByRole('dialog').getByRole('button',{name:'확인',exact:true}).click();
      const images=page.locator('.batch-grid img');
      await expect(images).toHaveCount(imageCount);
      const first=await images.first().boundingBox();
      expect(first!.width).toBeGreaterThan(300);
      if(imageCount>1){
        const last=await images.last().boundingBox();expect(last!.y).toBeGreaterThanOrEqual(first!.y+first!.height*(imageCount-1)-1);
        await images.last().scrollIntoViewIfNeeded();await expect(images.last()).toBeInViewport();
      }else{await expect(page.locator('.batch-grid').getByRole('checkbox')).toBeChecked();}
      expect(first!.width/first!.height).toBeCloseTo(9/16,2);
      await expect(page.locator('.batch-results')).not.toContainText('서버 다운로드 기한');
      await expect(page.locator('.batch-results')).not.toContainText('검수 · 수정');
      const displayed=await images.evaluateAll(async nodes=>Promise.all(nodes.map(async node=>{
        const bytes=await (await fetch((node as HTMLImageElement).src)).arrayBuffer();
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
      })));
      expect(count).toBe(1);
      expect(submitted.count).toBe(imageCount);
      evidence.push({submitted,displayed});
    } finally { await context.close(); }
  }
  expect(evidence[1]).toEqual(evidence[0]);
});

for (const service of [false,true]) {
  test('section 5 matches on web and Android for '+(service?'performance tickets':'skincare'), async ({browser}) => {
    const observed = [];
    for (const native of [false,true]) {
      const context = await browser.newContext({
        viewport:{width:native?390:1440,height:900},locale:'ko-KR',serviceWorkers:'block'
      });
      try {
        const page = await context.newPage();
        const origin = await prepareParityPage(page,native);
        await page.goto(origin+'/#create');
        const form = page.locator('.consumer-create');
        const selectType = (isService:boolean) =>
          form.getByRole('button',{name:isService?'서비스':'상품',exact:true}).click();
        const chooseIndustry = async (isService:boolean) => {
          await form.getByLabel('분야',{exact:true}).selectOption(isService?'travel':'beauty');
          await form.getByLabel('세부 업종',{exact:true}).selectOption(isService?'tickets':'skincare');
        };
        const details = form.locator('[data-order="5"]');
        const label = service?'서비스명':'상품명';
        const name = details.getByRole('textbox',{name:label,exact:true});
        const description = details.getByRole('textbox',{name:'상세설명',exact:true});
        const request = details.getByRole('textbox',{name:'추가 요청',exact:true});
        await selectType(!service);
        await chooseIndustry(!service);
        await selectType(service);
        await expect(name).toHaveAttribute('placeholder',service?"예: 제주 바닷가 한옥 스테이":"예: 벨타로 레인런 18 GORE-TEX");
        await expect(description).toHaveAttribute('placeholder',service?"예: 두 사람을 위한 독채 숙소, 조식 포함\n1박 190,000원 · 홈페이지 예약":"예: 생활방수 러닝화, 부드러운 쿠셔닝\n154,000원 · 당일배송");
        await expect(request).toHaveAttribute('placeholder',service?"예: 마당에서 쉬는 모습을 보여주고 홈페이지 예약을 안내해주세요.":"예: 비가 갠 한강에서 달리는 모습을 보여주세요.");
        await expect(description).toHaveValue('');
        await expect(request).toHaveValue('');
        await reloadDraft(page);
        await expect(form.getByRole('button',{name:service?'서비스':'상품',exact:true})).toHaveAttribute('aria-pressed','true');
        await expect(name).toHaveValue('');
        await chooseIndustry(service);
        await expect(name).toBeVisible();
        await page.evaluate(()=>document.fonts.ready);
        for (const field of [description,request]) {
          expect(await field.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(2);
        }
        const guide = details.locator('details');
        await expect(guide).not.toHaveAttribute('open','');
        await details.screenshot({path:test.info().outputPath((native?'android':'web')+'-section-5.png')});
        await guide.locator('summary').click();
        await expect(guide).toContainText(service?'여행상품 예시':'화장품 예시');
        observed.push(await details.innerText());
        await name.fill('고객이 입력한 이름');
        await description.fill('고객이 입력한 내용');
        await request.fill('고객이 입력한 연출');
        await selectType(!service);
        await expect(details.getByRole('textbox',{name:service?'상품명':'서비스명',exact:true})).toHaveValue('고객이 입력한 이름');
        await expect(description).toHaveValue('고객이 입력한 내용');
        await expect(request).toHaveValue('고객이 입력한 연출');
      } finally { await context.close(); }
    }
    expect(observed[1]).toEqual(observed[0]);
  });
}

for (const native of [false,true]) {
  test('restored industry-only description on '+(native?'Android':'web'), async ({browser}) => {
    const context = await browser.newContext({baseURL:parityOrigin(native),
      viewport:{width:native?390:1440,height:900},locale:'ko-KR',serviceWorkers:'block'});
    try {
      const page = await context.newPage();
      await prepareParityPage(page,native);
      const owner = 'parity-member';
      const scope = native ? owner+'@'+encodeURIComponent('https://aiadcast-next.onrender.com') : owner;
      const previous = starterProject('services');
      const header = '업종: 여행·티켓·렌탈 > 공연·전시 티켓';
      previous.productProfile.material = header;
      await restoreOwnedWorkspace(page,previous,owner,'create',undefined,
        {step:0,project:previous,industryChosen:true},scope);
      const form = page.locator('.consumer-create');
      const section = form.locator('[data-order="5"]');
      const description = section.getByRole('textbox',{name:'상세설명',exact:true});
      await expect(form.getByLabel('세부 업종',{exact:true})).toHaveValue('tickets');
      for (const kind of ['service','product'] as const) {
        await form.getByRole('button',{name:kind==='service'?'서비스':'상품',exact:true}).click();
        await expect(description).toHaveAttribute('placeholder',campaignFieldExamples.ko[kind].description);
        await expect(description).toHaveValue('');
        expect(await description.evaluate(el=>el.matches(':placeholder-shown'))).toBe(true);
        await page.evaluate(()=>document.fonts.ready);
        expect(await description.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(2);
        await section.screenshot({path:test.info().outputPath((native?'android':'web')+'-'+kind+'-restored-section-5.png')});
      }
      await reloadDraft(page);
      await expect(description).toHaveValue('');
      await expect(form.getByRole('button',{name:'상품',exact:true})).toHaveAttribute('aria-pressed','true');
      const facts='업종: 고객이 직접 작성한 소개\n공연은 오후 6시에 시작합니다.';
      previous.productProfile.material=header+'\n'+facts;
      await restoreOwnedWorkspace(page,previous,owner,'create',undefined,
        {step:0,project:previous,industryChosen:true},scope);
      await expect(description).toHaveValue(facts);
      await form.getByRole('button',{name:'상품',exact:true}).click();
      await form.getByLabel('분야',{exact:true}).selectOption('beauty');
      await form.getByLabel('세부 업종',{exact:true}).selectOption('skincare');
      await expect(description).toHaveValue(facts);
      await reloadDraft(page);
      await expect(description).toHaveValue(facts);
    } finally { await context.close(); }
  });
}

for(const native of [false,true])test('save separate originals and the entire download list on '+(native?'Android':'the web'),async({page})=>{
  const origin=await prepareParityPage(page,native);
  const formats=['png','jpeg','webp'] as const;
  const files=await Promise.all(formats.map(format=>sharp({create:{width:16,height:12,channels:3,background:'#e39146'}}).toFormat(format).toBuffer()));
  const items=Array.from({length:12},(_,i)=>({id:'delivery-'+String(i).padStart(4,'0'),name:'테스트 광고 '+i,expiresAt:new Date(Date.now()+86400000).toISOString(),reviewRequired:i===10}));
  let accepted=0,release!:()=>void,hold=true;
  const requested:number[]=[];
  const delay=new Promise<void>(resolve=>{release=resolve;});
  if(native)await page.addInitScript(()=>{
    const nativeFetch=window.fetch.bind(window);
    window.fetch=(input,init)=>typeof input==='string'&&input.startsWith('data:')?
      Promise.reject(new Error('data URL transport is unavailable')):nativeFetch(input,init);
    const out:{name:string;base64:string}[]=[];
    Object.assign(window,{exportedFiles:out});
    let session='',content:{name:string;base64:string}[]=[];
    (window as any).AiadcastNative={postMessage:(json:string)=>{
      const message=JSON.parse(json);
      if(message.type!=='batch-export')return;
      let ok=true;
      if(message.op==='begin'){
        ok=!session&&message.count>=1&&message.count<=10;session=message.id;content=[];
      }else if(message.id!==session)ok=false;
      else if(message.op==='file'){
        ok=/^aiadcast-[0-9a-f]{8}-[0-9]{2}\.(png|jpg|webp)$/.test(message.name);
        if(ok)content.push({name:message.name,base64:message.base64});
      }else if(message.op==='finish'){out.push(...content);session='';}
      else if(message.op==='cancel'){session='';return;}
      setTimeout(()=>window.dispatchEvent(new CustomEvent('aiadcast-batch-export',{detail:{id:message.id,ok}})),15);
    }};
  });
  await page.route('**/api/projects',r=>r.fulfill({json:{projects:[]}}));
  await page.route('**/api/membership/downloads',r=>r.fulfill({json:{downloads:items}}));
  await page.route('**/api/generations/delivery-*/accept',async r=>{accepted++;await r.fulfill({json:{ok:true}});});
  await page.route('**/api/membership/downloads/*/preview',r=>r.fulfill({json:{preview:'data:image/webp;base64,'+files[2].toString('base64')}}));
  const unavailable=7;
  await page.route('**/api/membership/downloads/delivery-*/original',async r=>{
    const i=Number(new URL(r.request().url()).pathname.split('/').at(-2)!.split('-').pop());
    requested.push(i);
    if(i===0&&hold)await delay;
    const data=files[i%3],hash=createHash('sha256').update(data).digest('hex');
    await r.fulfill({json:{id:items[i].id,projectId:'saved-'+i,reviewRequired:items[i].reviewRequired,artifactId:hash,artifact:(i===2||i===unavailable)?null:{id:hash,sha256:hash,width:16,height:12,dataUrl:'data:image/'+formats[i%3]+';base64,'+data.toString('base64')}}});
  });
  await page.goto(origin+'/#projects');
  const list=page.locator('.download-library');
  const row=(i:number)=>list.locator('li').filter({has:page.getByText(items[i].name,{exact:true})});
  // Slot 2 has a verified device copy. Slot 7 only has a different image's bytes.
  const recovered=files[2].toString('base64'),digest=createHash('sha256').update(files[2]).digest('hex');
  await page.evaluate(({native,recovered,digest})=>new Promise<void>((resolve,reject)=>{
    const owner='parity-member'+(native?'@'+encodeURIComponent('https://aiadcast-next.onrender.com'):'');
    const open=indexedDB.open('aiadcast-editor-'+owner,1);
    open.onupgradeneeded=()=>open.result.createObjectStore('projects',{keyPath:'id'});
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('projects','readwrite');
      for(const i of [2,7])tx.objectStore('projects').put({id:'saved-'+i,generated:{
        jobId:'delivery-'+String(i).padStart(4,'0'),asset:{sha256:digest,width:16,height:12,data:'data:image/webp;base64,'+recovered}
      }});
      tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);
    };
  }),{native,recovered,digest});
  const button=(name:string|RegExp)=>list.getByRole('button',{name,exact:typeof name==='string'});
  const viewport=page.viewportSize()!;
  for(const width of [320,360,390,430]){
   await page.setViewportSize({width,height:viewport.height});
   const card=row(1);
   await expect(card.getByRole('button',{name:'정밀 편집',exact:true})).toBeVisible();
   await expect(card.getByRole('button',{name:'원본 저장',exact:true})).toBeVisible();
   expect(await card.evaluate(el=>el.getBoundingClientRect().right<=innerWidth)).toBe(true);
  }
  await page.setViewportSize(viewport);
  await expect(button('전체 저장')).toHaveCount(0);
  const single=native?null:page.waitForEvent('download');
  await row(1).getByRole('button',{name:'원본 저장'}).click();
  await expect(row(1)).toContainText(native?'갤러리 · aiadcast에 저장됨':'다운로드 시작됨');
  if(single){
   const download=await single;
   expect(download.suggestedFilename()).toBe('aiadcast-'+items[1].id+'.jpg');
   expect((await readFile((await download.path())!)).equals(files[1])).toBe(true);
  }
  await expect(button('이미지 선택')).toBeVisible();expect(requested).toEqual([1]);
  await button('이미지 선택').click();
  await row(0).getByRole('checkbox').check();await row(2).getByRole('checkbox').check();
  const subset=native?null:page.waitForEvent('download');
  await button(/선택 저장.*2/).click();
  await expect.poll(()=>requested).toEqual([1,0]);
  await expect(button(/선택 삭제/)).toBeDisabled();await expect(row(0).getByRole('checkbox')).toBeDisabled();
  hold=false;release();
  if(subset){
   const download=await subset;expect(download.suggestedFilename()).toBe('aiadcast-images.zip');
   const bytes=await readFile((await download.path())!);
   expect(bytes.readUInt16LE(bytes.length-12)).toBe(2);
   expect(bytes.includes(Buffer.from('aiadcast-'+items[0].id+'.png'))).toBe(true);
   expect(bytes.includes(Buffer.from('aiadcast-'+items[2].id+'.webp'))).toBe(true);
  }
  await expect(button('이미지 선택')).toBeVisible();expect(requested).toEqual([1,0,2]);
  await button('이미지 선택').click();await button('전체 선택').click();
  page.once('dialog',dialog=>dialog.dismiss());
  await button(/전체 저장.*12/).click();expect(accepted).toBe(0);expect(requested).toEqual([1,0,2]);
  page.once('dialog',dialog=>dialog.accept());
  const zip=native?null:page.waitForEvent('download');
  await button(/전체 저장.*12/).click();
  const expected=items.filter((_,i)=>i!==unavailable);
  await expect(list).toContainText('미저장 1건');
  expect(accepted).toBe(1);
  if(zip){
    const download=await zip;
    expect(download.suggestedFilename()).toBe('aiadcast-images.zip');
    const data=await readFile((await download.path())!),end=data.length-22;
    expect(data.readUInt32LE(end)).toBe(0x06054b50);
    expect(data.readUInt16LE(end+10)).toBe(expected.length);
    let offset=0;
    for(const item of expected){
      const i=items.indexOf(item);
      expect(data.readUInt32LE(offset)).toBe(0x04034b50);
      const size=data.readUInt32LE(offset+18),nameSize=data.readUInt16LE(offset+26),start=offset+30+nameSize;
      expect(data.toString('utf8',offset+30,start)).toBe('aiadcast-'+item.id+'.'+['png','jpg','webp'][i%3]);
      expect(data.subarray(start,start+size).equals(files[i%3])).toBe(true);
      offset=start+size;
    }
    expect(offset).toBe(data.readUInt32LE(end+16));
  }else{
    const written=await page.evaluate(()=>(window as any).exportedFiles as {name:string;base64:string}[]);
    expect(written.map(f=>f.base64)).toEqual([1,0,2,...expected.map(item=>items.indexOf(item))].map(i=>files[i%3].toString('base64')));
  }
  await list.getByRole('button',{name:'이미지 더 보기'}).click();
  await expect(row(unavailable)).toContainText('서버에서 원본을 찾을 수 없습니다.');
  await expect(row(unavailable).getByRole('checkbox')).toBeChecked();
  await expect(button(/선택 저장.*1/)).toBeEnabled();
});

for(const native of [false,true])test('project image controls stay easy to reach on '+(native?'Android':'web'),async({page})=>{
 const origin=await prepareParityPage(page,native);
 const preview='data:image/webp;base64,'+(await sharp({create:{width:540,height:960,channels:3,background:'#243649'}}).webp().toBuffer()).toString('base64');
 const downloads=Array.from({length:7},(_,i)=>({id:'image-control-'+i,name:'모니터 '+i,reviewRequired:false,expiresAt:new Date(Date.now()+3600000).toISOString()}));
 await page.route('**/api/membership/downloads',r=>r.fulfill({json:{downloads}}));
 await page.route('**/api/membership/downloads/*/preview',r=>r.fulfill({json:{preview}}));
 await page.goto(origin+'/#projects');
 const list=page.locator('.download-library');
 const select=list.getByRole('button',{name:'이미지 선택',exact:true});
 const more=list.getByRole('button',{name:'이미지 더 보기',exact:true});
 await expect(list.locator('.ad-card')).toHaveCount(5);
 for(const action of [select,more]){
  await expect(action).toBeVisible();
  const box=(await action.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(52);
  expect(box.width).toBeGreaterThanOrEqual(page.viewportSize()!.width<600 ? (await list.boundingBox())!.width-1 : 180);
 }
 await select.click();
 const controls=list.locator('.selection-controls');
 const count=controls.getByRole('status');
 const actions=list.locator('.selection-actions button');
 const all=controls.getByRole('button',{name:'전체 선택'});
 await expect(count).toContainText('7장 중 0장 선택');
 await expect(controls.locator('button')).toHaveCount(2);
 await expect(actions).toHaveCount(3);
 await expect(list.locator('.selection-actions button:disabled')).toHaveCount(3);
 const viewport=page.viewportSize()!;
 for(const width of [320,viewport.width]){
  await page.setViewportSize({...viewport,width});
  const boxes=await actions.evaluateAll(buttons=>buttons.map(b=>{
   const {width,height,top}=b.getBoundingClientRect();
   return {width,height,top,overflow:b.scrollWidth>b.clientWidth};
  }));
  const available=(await list.boundingBox())!.width;
  for(const box of boxes){
   expect(box.height).toBeGreaterThanOrEqual(52);
   expect(box.top).toBe(boxes[0].top);
   expect(box.width).toBeGreaterThanOrEqual((available-18)/3);
   expect(Math.abs(box.width-boxes[0].width)).toBeLessThan(1);
   expect(box.overflow).toBe(false);
  }
  expect(await controls.locator('button').evaluateAll(bs=>bs.every(b=>b.clientHeight>=48))).toBe(true);
 }
 await list.getByRole('checkbox').first().check();
 await expect(count).toContainText('7장 중 1장 선택');
 await expect(all).toHaveAttribute('aria-pressed','mixed');
 await expect(list.locator('.selection-actions button:enabled')).toHaveCount(3);
 await all.click();
 await expect(count).toContainText('7장 중 7장 선택');
 await expect(list.getByRole('button',{name:'전체 저장 (7)'})).toBeEnabled();
 await controls.getByRole('button',{name:'선택 해제'}).click();
 await expect(count).toContainText('7장 중 0장 선택');
 await list.getByRole('button',{name:'취소',exact:true}).click();
 await expect(controls).toHaveCount(0);
 await more.click();
 await expect(list.locator('.ad-card')).toHaveCount(7);
 await expect(more).toHaveCount(0);
 const thumb=list.getByRole('button',{name:'모니터 0 미리보기'});
 await expect(thumb.locator('img')).toBeVisible();
 await thumb.click();
 const dialog=page.getByRole('dialog',{name:'모니터 0'});
 const close=dialog.getByRole('button',{name:'닫기',exact:true});
 await expect(close).toBeFocused();
 await expect(close).toBeInViewport({ratio:1});
 expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(52);
 expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual((await dialog.boundingBox())!.width-26);
 await page.setViewportSize({width:640,height:280});
 await expect(dialog.getByRole('button',{name:'삭제',exact:true})).toBeInViewport({ratio:1});
 const body=dialog.locator('.project-preview-body');
 await body.evaluate(el=>el.scrollTop=el.scrollHeight);
 await expect(close).toBeInViewport({ratio:1});
 await close.click();
 await expect(dialog).toHaveCount(0);
 await expect(thumb).toBeFocused();
 await thumb.click();
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(list.locator('.ad-card')).toHaveCount(7);
});

for(const native of [false,true])test('instruction editing, credit consent and illustrated download selection on '+(native?'Android':'web'),async({page})=>{
 const origin=await prepareParityPage(page,native);
 const source=await sharp({create:{width:32,height:48,channels:3,background:'#358191'}}).png().toBuffer();
 const thumb='data:image/webp;base64,'+(await sharp(source).webp().toBuffer()).toString('base64');
 const items=Array.from({length:7},(_,i)=>({id:'delivery-preview-'+i,name:'미리보기 광고 '+i,reviewRequired:false,expiresAt:new Date(Date.now()+86400000).toISOString()}));
 const rear='카메라를 피사체 뒤로 옮겨 뒤에서 본 장면으로 바꿔주세요.';
 const notes='가격을 599,000원으로, 하늘은 화창하게';
 const removed:string[]=[];let edits=0;
 const edited=await sharp({create:{width:32,height:48,channels:3,background:'#89c7e5'}}).png().toBuffer(),editedHash=createHash('sha256').update(edited).digest('hex');
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,selectiveEdit:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available:20,reserved:0}},budget:{limitMicros:1000000}}}));
 await page.route('**/api/membership/downloads',r=>r.fulfill({json:{downloads:items.filter(item=>!removed.includes(item.id))}}));
 await page.route('**/api/membership/downloads/*/preview',r=>r.fulfill({json:{preview:thumb}}));
 await page.route('**/api/membership/remove-downloads',r=>{removed.push(...r.request().postDataJSON().ids);return r.fulfill({json:{removed}});});
 let polls=0,manualReady=false,releaseLookup!:()=>void;
 const lookupHeld=new Promise<void>(resolve=>{releaseLookup=resolve;});
 let sourceInfo:{projectId:string;requestId:string;sourceJobId:string;sourceHash:string};
 function editJob(state:'running'|'ready'){
  const maskHash='a'.repeat(64),{projectId,requestId,sourceJobId,sourceHash}=sourceInfo;
  const job={id:'instruction-job',projectId,requestId,state,selectiveEdit:{sourceJobId,sourceProjectId:sourceJobId,sourceHash,maskHash}};
  if(state==='running')return job;
  return {...job,artifactId:editedHash,artifact:{id:editedHash,sha256:editedHash,width:32,height:48,dataUrl:'data:image/png;base64,'+edited.toString('base64')},
   preservation:{version:1,sourceHash,maskHash,resultHash:editedHash,width:32,height:48,selectedPixels:1536,changedSelectedPixels:1536,changedOutsidePixels:0,bounds:{x:0,y:0,width:32,height:48},semanticQuality:'not-assessed'}};
 }
 await page.route('**/api/selective-edits/upload',r=>{
  const body=r.request().postDataJSON();expect(body.mask).toEqual({mode:'scene'});expect(body.prompt).toBe(rear+'\n'+notes);expect(body.creditQuote.amount).toBe(5);
  sourceInfo=body;edits++;return r.fulfill({json:{job:editJob('running')}});
 });
 await page.route('**/api/generations/instruction-job',async r=>{
  const attempt=++polls;
  const state=manualReady?'ready':'running';
  if(attempt===1)await lookupHeld;
  return r.fulfill({json:{job:editJob(state)}});
 });
 await page.goto(origin+'/#projects');
 const openImage=page.getByRole('button',{name:'사진·백업 불러와 정밀 편집'});
 await expect(openImage).toBeInViewport();
 const chooser=page.waitForEvent('filechooser');await openImage.click();
 await (await chooser).setFiles({name:'여행.png',mimeType:'image/png',buffer:source});
 const edit=page.getByRole('dialog',{name:'정밀 편집'});await expect(edit).toBeVisible();
 await expect(edit.locator('canvas')).toHaveCount(0);
 const angle=edit.getByRole('combobox',{name:'카메라 앵글'}),instructions=edit.getByRole('textbox');
 const submit=edit.getByRole('button',{name:/수정하기.*5 크레딧/});
 await expect(submit).toBeDisabled();
 await angle.selectOption({label:'후면'});await expect(instructions).toHaveValue(rear);await expect(submit).toBeEnabled();
 await instructions.fill(rear+'\n'+notes);
 await angle.selectOption({label:'측면'});await expect(instructions).toHaveValue(/옆으로[^\n]+\n가격을/);
 await angle.selectOption('');await expect(instructions).toHaveValue(notes);
 await angle.selectOption({label:'후면'});await expect(instructions).toHaveValue(rear+'\n'+notes);
 await page.clock.install();
 page.once('dialog',d=>{expect(d.message()).toContain('5 크레딧');return d.dismiss();});await submit.click();expect(edits).toBe(0);
 page.once('dialog',d=>d.accept());await submit.click();await expect.poll(()=>edits).toBe(1);
 const retry=edit.getByRole('button',{name:'결과 확인',exact:true});
 await expect(edit.getByText('수정 시안 생성 중',{exact:true})).toBeVisible();await expect(retry).toBeVisible();
 await page.clock.fastForward(3100);await expect.poll(()=>polls).toBe(1);await expect(retry).toBeDisabled();
 expect(edits).toBe(1);
 const firstPoll=page.waitForResponse(r=>r.url().endsWith('/api/generations/instruction-job'));releaseLookup();await firstPoll;
 await page.clock.fastForward(121000);
 await expect(retry).toBeVisible();await expect(retry).toBeEnabled();
 // A manual status check must only read the same job and never resubmit the edit.
 manualReady=true;await retry.click();
 await expect(edit.getByRole('img',{name:'수정 결과'})).toBeVisible();await expect(edit.getByRole('button',{name:'수정본 저장'})).toBeEnabled();
 expect(edits).toBe(1);await expect(edit.getByText('슬라이드를 움직여 보세요')).toBeVisible();
 const slider=edit.getByRole('slider',{name:'원본과 수정본 비교'});
 const previewImage=edit.locator('.selective-wipe');
 for(const [key,label,rgb] of [['Home','원본',[53,129,145]],['End','수정본',[137,199,229]]] as const){
  await slider.press(key);await expect(slider).toHaveAttribute('aria-valuetext',label);
  const shot=await previewImage.screenshot();
  const {data,info}=await sharp(shot).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const offset=(Math.floor(info.height/2)*info.width+Math.floor(info.width/2))*info.channels;
  expect([...data.subarray(offset,offset+3)]).toEqual([...rgb]);
 }
 await edit.getByRole('button',{name:'닫기'}).click();
 const list=page.locator('.download-library');
 await expect(list.locator('.delivery-preview img').first()).toBeVisible();
 await list.locator('.delivery-preview').first().click();await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'닫기'}).click();
 await list.getByRole('button',{name:'이미지 선택',exact:true}).click();await list.getByRole('checkbox').first().check();
 page.once('dialog',d=>d.dismiss());await list.getByRole('button',{name:/선택 삭제/}).click();expect(removed).toEqual([]);
 page.once('dialog',d=>d.accept());await list.getByRole('button',{name:/선택 삭제/}).click();await expect(list.getByText(items[0].name,{exact:true})).toHaveCount(0);
 await list.locator('.delivery-preview').first().click();
 const preview=page.getByRole('dialog',{name:items[1].name});
 await expect(preview.getByRole('button',{name:'원본 저장'})).toBeEnabled();
 page.once('dialog',d=>d.dismiss());await preview.getByRole('button',{name:'삭제',exact:true}).click();
 await expect(preview).toBeVisible();expect(removed).toEqual([items[0].id]);
 page.once('dialog',d=>d.accept());await preview.getByRole('button',{name:'삭제',exact:true}).click();
 await expect(preview).toHaveCount(0);expect(removed).toEqual([items[0].id,items[1].id]);
 await list.getByRole('button',{name:'이미지 선택',exact:true}).click();await list.getByRole('button',{name:'전체 선택'}).click();
 page.once('dialog',d=>d.accept());await list.getByRole('button',{name:/전체 삭제/}).click();
 await expect(list.getByText('저장한 광고가 없습니다.')).toBeVisible();expect(removed).toEqual(items.map(i=>i.id));
});

for(const native of [false,true])test('delete selected saved projects and the active ad without restoring it on reload '+(native?'Android':'web'),async({browser})=>{
 const origin=parityOrigin(native),ctx=await browser.newContext({baseURL:origin,viewport:{width:native?390:1100,height:850},locale:'ko-KR',serviceWorkers:'block'});
 try{
  const page=await ctx.newPage();await prepareParityPage(page,native);
  const owner='parity-member',scope=native?owner+'@'+encodeURIComponent('https://aiadcast-next.onrender.com'):owner;
  const projects=['첫 번째 저장 광고','두 번째 저장 광고','작업 중 광고'].map(name=>({...starterProject(),name,productName:name}));
  await page.goto(origin+'/#projects');await expect(page.locator('.projects-page').getByText('저장한 광고가 없습니다.')).toBeVisible();
  await page.evaluate(({items,scope})=>new Promise<void>((done,fail)=>{
   const open=indexedDB.open('aiadcast-editor-'+scope,1);
   open.onupgradeneeded=()=>open.result.createObjectStore('projects',{keyPath:'id'});
   open.onerror=()=>fail(open.error);
   open.onsuccess=()=>{const db=open.result,tx=db.transaction('projects','readwrite');for(const item of items)tx.objectStore('projects').put(item);tx.oncomplete=()=>{db.close();done();};tx.onerror=()=>fail(tx.error);};
  }),{items:projects,scope});await page.evaluate(()=>window.dispatchEvent(new Event('aiadcast-project-copy-saved')));
  const section=page.locator('.projects-page');
  await expect(section.locator('.project-tile')).toHaveCount(3);
  await section.locator('.project-tile').filter({hasText:'작업 중 광고'}).click();await expect(page).toHaveURL(/#studio$/);
  await page.getByRole('link',{name:'내 프로젝트',exact:true}).filter({visible:true}).first().click();await expect(section.locator('.project-tile')).toHaveCount(3);
  const search=section.getByRole('textbox',{name:'프로젝트 검색'});
  await search.fill('저장 광고');
  await section.getByRole('button',{name:'이미지 선택',exact:true}).click();
  await section.getByRole('button',{name:'전체 선택'}).click();
  await expect(section.getByRole('button',{name:'전체 삭제 (2)',exact:true})).toBeVisible();
  const first=section.getByRole('button',{name:/첫 번째 저장 광고/});
  const second=section.getByRole('button',{name:/두 번째 저장 광고/});
  for(const tile of [first,second]){
   await expect(tile).toHaveAttribute('aria-pressed','true');
   await expect(tile).toHaveCSS('outline-style','none');
   await expect(tile.locator('.selection-dot')).toHaveText('✓');
  }
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed','false');
  await expect(first.locator('.selection-dot')).toBeEmpty();
  await expect(second).toHaveCSS('outline-style','none');
  await expect(second.locator('.selection-dot')).toHaveText('✓');
  const tiles=section.locator('.project-tile');
  await tiles.first().press('Tab');await expect(tiles.last()).toBeFocused();
  await expect(tiles.last()).toHaveCSS('outline-style','none');
  await expect(tiles.last().locator('.selection-dot')).toHaveCSS('outline-style','solid');
  page.once('dialog',d=>d.accept());await section.getByRole('button',{name:/선택 삭제/}).click();
  await search.fill('');
  await expect(section.locator('.project-tile')).toHaveCount(2);
  await section.getByRole('button',{name:'이미지 선택',exact:true}).click();await section.getByRole('button',{name:'전체 선택'}).click();
  page.once('dialog',d=>d.accept());await section.getByRole('button',{name:/전체 삭제/}).click();
  await expect(section.getByText('저장한 광고가 없습니다.')).toBeVisible();await reloadDraft(page);
  await expect(section.getByText('저장한 광고가 없습니다.')).toBeVisible();
 }finally{await ctx.close();}
});

for(const native of [false,true])test('open a finished ad from a local backup in the projects tab on '+(native?'Android':'web'),async({page})=>{
 const origin=await prepareParityPage(page,native);
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,selectiveEdit:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available:30,reserved:0}},budget:{limitMicros:1000000}}}));
 await page.route('**/api/membership/downloads',r=>r.fulfill({json:{downloads:[]}}));
 let posts=0;await page.route('**/api/selective-edits/**',r=>{posts++;return r.abort();});
 const asset=async(color:string)=>{
  const width=36,height=64,bytes=await sharp({create:{width,height,channels:4,background:color}}).png().toBuffer();
  return {width,height,data:'data:image/png;base64,'+bytes.toString('base64'),name:'ad.png',sha256:createHash('sha256').update(bytes).digest('hex')};
 };
 const photo=await asset('#bb4100'),ad=await asset('#11779a');
 const initial=starterProject();
 const project={...initial,name:'여행 광고',productName:'여행',product:photo,format:'9:16' as const};
 const complete={...project,generated:{jobId:'expired-ad',createdAt:'2026-10-10T00:00:00.000Z',downloadExpiresAt:'2026-10-11T00:00:00.000Z',acceptedAt:'2026-10-10T00:00:00.000Z',model:'test',mode:'creative',role:'creative',sourceHash:photo.sha256,specificationKey:generatedCompatibilityKey(project),composition:'complete-ad',compositionKey:completeAdKey(project),asset:ad}};
 await page.goto(origin+'/#projects');
 const launch=page.getByRole('button',{name:'사진·백업 불러와 정밀 편집'}),edit=page.getByRole('dialog',{name:'정밀 편집'});
 const pick=async(content:string)=>{
  await expect(launch).toBeInViewport();
  const waiting=page.waitForEvent('filechooser');await launch.click();const picker=await waiting;
  expect(picker.isMultiple()).toBe(false);expect(await picker.element().getAttribute('accept')).toContain('application/json');
  await picker.setFiles({name:'aiadcast-project.json',mimeType:'application/json',buffer:Buffer.from(content)});
 };
 await expect(page.getByText('프로젝트 도구',{exact:true})).toHaveCount(0);
 await pick(JSON.stringify(complete));await expect(edit.getByAltText('원본 광고')).toHaveAttribute('src',ad.data);
 await expect(page).toHaveURL(/#projects$/);await edit.getByRole('button',{name:'닫기'}).click();
 await pick('{"version":1}');await expect(page.getByRole('alert').filter({hasText:'백업 파일을 읽지 못했습니다'})).toBeVisible();
 await pick(JSON.stringify(initial));await expect(page.getByRole('alert').filter({hasText:'백업에는 이미지가 없습니다'})).toBeVisible();
 await pick(JSON.stringify(project));await expect(edit.getByAltText('원본 광고')).toHaveAttribute('src',photo.data);
 await edit.getByRole('button',{name:'닫기'}).click();
 const layer={id:'price',text:'',x:0,y:0,width:.5,height:.5,size:.05,color:'#000000',bold:false,align:'left',cover:'#ffffff'};
 await pick(JSON.stringify({...project,textEdit:{source:ad,layers:[layer],saved:[layer]}}));
 const preview=edit.getByAltText('원본 광고');await expect(preview).toBeVisible();
 const data=await preview.getAttribute('src');const drawn=await sharp(Buffer.from(data!.split(',')[1],'base64')).removeAlpha().raw().toBuffer();
 expect([...drawn.subarray(0,3)]).toEqual([255,255,255]);expect([...drawn.subarray(-3)]).toEqual([17,119,154]);
 await expect(page).toHaveURL(/#projects$/);expect(posts).toBe(0);
});

for(const native of [false,true])test('a retry uses only source and instructions on '+(native?'Android':'web'),async({page})=>{
 const origin=await prepareParityPage(page,native);
 const original=await sharp({create:{width:100,height:100,channels:3,background:'#58a4cf'}}).png().toBuffer();
 const prompt='오른쪽 남자의 얼굴과 포즈를 바꾸고 하늘을 먹구름으로 바꿔 주세요.';
 const masks:unknown[]=[];
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,selectiveEdit:true,creditQuote:{unit:'legacy-ticket',amount:0,policy:'legacy-accept-v1'}},wallet:{available:0,reserved:0,credits:{available:20,reserved:0}},budget:{limitMicros:1000000}}}));
 await page.route('**/api/selective-edits/upload',r=>{
  const b=r.request().postDataJSON();masks.push(b.mask);
  expect(b.prompt).toBe(prompt);
  return r.fulfill({json:{job:{id:'selection-job-'+masks.length,state:masks.length===1?'failed':'running',errorCode:masks.length===1?'EDIT_TARGET_UNCLEAR':null,projectId:b.projectId,requestId:b.requestId,selectiveEdit:{sourceHash:b.sourceHash,sourceJobId:b.sourceJobId,sourceProjectId:b.sourceJobId,maskHash:'a'.repeat(64)}}}});
 });
 await page.goto(origin+'/#projects');
 const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'사진·백업 불러와 정밀 편집'}).click();
 await (await chooser).setFiles({name:'드론.png',mimeType:'image/png',buffer:original});
 const editor=page.getByRole('dialog',{name:'정밀 편집'}),submit=editor.getByRole('button',{name:/수정하기/});
 await editor.getByRole('textbox').fill(prompt);page.once('dialog',d=>d.accept());await submit.click();
 await expect(editor.getByRole('button',{name:'영역 직접 선택'})).toHaveCount(0);
 await expect(editor.getByRole('textbox')).toHaveValue(prompt);
 await expect(submit).toBeEnabled();
 page.once('dialog',d=>d.accept());await submit.click();await expect.poll(()=>masks.length).toBe(2);
 expect(masks[0]).toEqual({mode:'scene'});expect(masks[1]).toEqual({mode:'scene'});
});

for(const native of [false,true])test('one card per ad opens the verified original for editing on '+(native?'Android':'web'),async({page})=>{
 const origin=await prepareParityPage(page,native);
 const scope='parity-member'+(native?'@'+encodeURIComponent('https://aiadcast-next.onrender.com'):'');
 const bytes=await sharp({create:{width:36,height:64,channels:3,background:'#287da1'}}).png().toBuffer();
 const hash=createHash('sha256').update(bytes).digest('hex'),data='data:image/png;base64,'+bytes.toString('base64');
 const asset={width:36,height:64,sha256:hash,data,name:'original.png'};
 const base={...starterProject(),productName:'같은 이름',name:'같은 이름',format:'9:16' as const,product:asset};
 const generated={createdAt:new Date().toISOString(),acceptedAt:new Date().toISOString(),model:'test',mode:'creative',role:'creative',sourceHash:hash,specificationKey:generatedCompatibilityKey(base),composition:'complete-ad',compositionKey:completeAdKey(base),asset};
 const local={...base,id:'one-project',generated:{...generated,jobId:'original-one'}};
 const items=['original-one','original-two'].map(id=>({id,projectId:'one-project',name:base.name,reviewRequired:false,expiresAt:new Date(Date.now()+86400000).toISOString()}));
 let expired=false,originals=0,sourceReads=0;
 await page.route('**/api/projects',r=>r.fulfill({json:{projects:[]}}));
 await page.route('**/api/membership/downloads',r=>r.fulfill({json:{downloads:expired?[]:items}}));
 await page.route('**/api/membership/downloads/*/preview',r=>r.fulfill({json:{preview:''}}));
 await page.route('**/api/membership/downloads/*/original',r=>{
  originals++;
  return r.fulfill({json:{id:'original-two',projectId:'one-project',artifactId:hash,reviewRequired:false,artifact:{id:hash,sha256:hash,width:36,height:64,dataUrl:data}}});
 });
 await page.route('**/api/generations/original-one',r=>{
  sourceReads++;
  if(expired)return r.fulfill({status:410,json:{error:{code:'JOB_EXPIRED'}}});
  return r.fulfill({json:{job:{...generated,id:'original-one',projectId:local.id,state:'accepted',artifactId:hash,artifact:{id:hash,sha256:hash,width:36,height:64,dataUrl:data,role:'creative'}}}});
 });
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,selectiveEdit:true,selectiveEditProofVersion:1,creditQuote:{unit:'legacy-ticket',amount:0,policy:'legacy-accept-v1'}},wallet:{available:0,reserved:0,credits:{available:0,reserved:0}},budget:{limitMicros:1}}}));
 await page.goto(origin+'/#projects');
 await page.evaluate(({local,scope})=>new Promise<void>((done,fail)=>{
  const req=indexedDB.open('aiadcast-editor-'+scope,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('projects',{keyPath:'id'});
  req.onerror=()=>fail(req.error);
  req.onsuccess=()=>{const db=req.result,tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(local);tx.oncomplete=()=>{db.close();done();};tx.onerror=()=>fail(tx.error);};
 }),{local,scope});
 await page.evaluate(()=>window.dispatchEvent(new Event('aiadcast-project-copy-saved')));
 const cards=page.locator('.ad-card'),localCard=cards.filter({has:page.locator('.project-tile')}),serverCard=cards.filter({has:page.locator('.delivery-preview')});
 await expect(cards).toHaveCount(2);await expect(localCard).toHaveCount(1);
 const edit=page.getByRole('dialog',{name:'정밀 편집'});
 for(const card of [localCard,serverCard]){
  await card.getByRole('button',{name:'정밀 편집',exact:true}).click();
  await expect(edit.getByAltText('원본 광고')).toHaveAttribute('src',data);
  await edit.getByRole('button',{name:'닫기'}).click();
 }
 expect(originals).toBe(1);expect(sourceReads).toBe(1);
 expired=true;await page.evaluate(()=>window.dispatchEvent(new Event('aiadcast-cloud-project-change')));
 await expect(cards).toHaveCount(1);
 const download=native?null:page.waitForEvent('download');
 if(!native){
  await localCard.getByRole('button',{name:'원본 저장',exact:true}).click();
  const file=await download!;expect((await readFile((await file.path())!)).equals(bytes)).toBe(true);
 }else{
  await localCard.getByRole('button',{name:'정밀 편집',exact:true}).click();
  await expect(localCard.getByRole('status')).toContainText('원래 상품 사진을 불러올 수 없습니다');
  await localCard.getByRole('button',{name:'저장 이미지로 편집'}).click();
  await expect(edit.getByAltText('원본 광고')).toHaveAttribute('src',data);
 }
 expect(originals).toBe(1);
});

for(const native of [false,true])test('share one, selected and all project originals on '+(native?'Android':'web'),async({page})=>{
 const origin=await prepareParityPage(page,native);
 const files=await Promise.all(Array.from({length:12},(_,i)=>sharp({create:{width:8,height:6,channels:3,background:{r:i*15,g:64,b:200}}}).png().toBuffer()));
 const items=files.map((_,i)=>({id:'share-project-'+i,name:'공유 광고 '+i,reviewRequired:false,expiresAt:new Date(Date.now()+86400000).toISOString()}));
 await page.route('**/api/membership/downloads',r=>r.fulfill({json:{downloads:items}}));
 await page.route('**/api/membership/downloads/*/preview',r=>r.fulfill({json:{preview:''}}));
 let requests=0;
 await page.route('**/api/membership/downloads/*/original',r=>{
  const i=items.findIndex(item=>r.request().url().endsWith('/'+item.id+'/original'));
  const hash=createHash('sha256').update(files[i]).digest('hex');requests++;
  return r.fulfill({json:{id:items[i].id,projectId:'project-'+i,reviewRequired:false,artifactId:hash,artifact:{id:hash,sha256:hash,width:8,height:6,dataUrl:'data:image/png;base64,'+files[i].toString('base64')}}});
 });
 await page.goto(origin+'/#projects');
 await page.evaluate(native=>{
  const shares:string[][]=[];Object.assign(window,{testShares:shares});
  if(native){
   let pending:string[]=[];
   (window as any).AiadcastNative.postMessage=(json:string)=>{
    const msg=JSON.parse(json);if(msg.type!=='batch-export')return;
    let ok=true;
    if(msg.op==='begin'){ok=msg.mode==='share';pending=[];}
    if(msg.op==='file')pending.push(msg.base64);
    if(msg.op==='finish')shares.push(pending);
    setTimeout(()=>window.dispatchEvent(new CustomEvent('aiadcast-batch-export',{detail:{id:msg.id,ok}})),0);
   };
  }else{
   Object.defineProperty(navigator,'userActivation',{configurable:true,value:{isActive:false}});
   Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
   Object.defineProperty(navigator,'share',{configurable:true,value:async({files}:{files:File[]})=>{
    shares.push(await Promise.all(files.map(async f=>btoa(String.fromCharCode(...new Uint8Array(await f.arrayBuffer()))))));
   }});
  }
 },native);
 const lib=page.locator('.download-library'),button=(name:string)=>lib.getByRole('button',{name,exact:true});
 const indices=[[0],[0,2],items.map((_,i)=>i)];
 const finish=async(n:number)=>{
  if(!native)await page.getByRole('dialog',{name:'원본 공유'}).getByRole('button',{name:'공유 창 열기'}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).testShares)).toEqual(indices.slice(0,n).map(group=>group.map(i=>files[i].toString('base64'))));
  await expect(button('이미지 선택')).toBeEnabled();
 };
 await lib.locator('.ad-card').first().getByRole('button',{name:'공유',exact:true}).click();await finish(1);
 await button('이미지 선택').click();await lib.getByRole('checkbox').nth(0).check();await lib.getByRole('checkbox').nth(2).check();
 await button('선택 공유 (2)').click();await finish(2);
 await button('이미지 선택').click();await button('전체 선택').click();
 await button('전체 공유 (12)').click();
 if(!native){
  await page.getByRole('dialog',{name:'원본 공유'}).getByRole('button',{name:'취소',exact:true}).click();
  await expect(button('전체 공유 (12)')).toBeEnabled();await button('전체 공유 (12)').click();
 }
 await finish(3);
 if(!native){
  const before=requests;
  await page.evaluate(()=>Object.defineProperty(navigator,'share',{value:undefined,configurable:true})&&true);
  await lib.locator('.ad-card').first().getByRole('button',{name:'공유',exact:true}).click();
  await expect(lib.locator('.ad-card').first()).toContainText('원본 저장 후 사진 앱에서 공유');
  expect(requests).toBe(before);
 }
});

for(const native of [false,true])test('image carousel offers automatic count and three aspect ratios on '+(native?'Android':'web'),async({page})=>{
 const origin=await prepareParityPage(page,native);
 await page.goto(origin+'/#image-carousel');
 const form=page.locator('.consumer-create');
 await expect(form.getByRole('heading',{name:'캐러셀 이미지 만들기'})).toBeVisible();
 await expect(form.getByLabel('추가 요청',{exact:true})).toBeVisible();
 const ratio=form.getByRole('combobox',{name:'출력 비율',exact:true});
 await expect(ratio).toHaveValue('4:5');
 expect(await ratio.locator('option').evaluateAll(items=>items.map(item=>(item as HTMLOptionElement).value).sort())).toEqual(['1:1','4:5','9:16']);
 await expect(form.getByRole('combobox',{name:'캐러셀 장수'})).toHaveCount(0);
 const modes=form.getByRole('group',{name:'프롬프트 작성 방식'});
 await expect(modes.getByRole('button',{name:'AI 자동 작성'})).toHaveAttribute('aria-pressed','true');
 await modes.getByRole('button',{name:'프롬프트 직접 입력'}).click();
 const prompt=form.getByLabel('내 프롬프트',{exact:true});
 await prompt.fill('1장 — 호수\n2장 — 우주 영화');
 await modes.getByRole('button',{name:'AI 자동 작성'}).click();
 await expect(prompt).toHaveCount(0);
 await modes.getByRole('button',{name:'프롬프트 직접 입력'}).click();
 await expect(prompt).toHaveValue('1장 — 호수\n2장 — 우주 영화');
});

test('published home and packaged Android show the same new one-page and carousel artwork',async({browser})=>{
  const observed:string[][]=[];
  for(const native of [false,true]){
    const context=await browser.newContext({viewport:{width:native?390:1280,height:900},reducedMotion:'reduce'});
    try{
      const page=await context.newPage();
      const origin=await prepareParityPage(page,native);
      await page.goto(origin+'/#home');
      const gallery=page.locator('.home-showcase');
      await expect(gallery).toHaveAccessibleName('원페이지 광고 예시');
      await gallery.locator('.campaign-slide').focus();
      await page.keyboard.press('End');
      await expect(gallery.locator('.campaign-navigation > span')).toHaveText('30 / 30');
      const series=page.getByRole('region',{name:'캐러셀 광고 예시',exact:true});
      await expect(series.getByRole('button')).toHaveCount(10);
      const channels=page.locator('.home-series + .showcase-uses:last-child');
      await expect(channels).toHaveAccessibleName('다양한 매체에 활용하세요');
      await expect(channels.getByRole('listitem')).toHaveCount(6);
      await expect(page.getByText('이미지 비율',{exact:true})).toHaveCount(0);
      await series.getByRole('button',{name:/성형외과 상담/}).click();
      const dialog=page.getByRole('dialog',{name:'성형외과 상담',exact:true});
      for(let i=1;i<8;i++)await dialog.getByRole('button',{name:'다음 카드',exact:true}).click();
      await expect(dialog.locator('[aria-live="polite"]')).toHaveText('8 / 8');
      const hashes:string[]=[];
      for(const photo of [gallery.locator('figure img'),dialog.locator('.image-review-content > img')]){
        const digest=await photo.evaluate(async node=>{
          const img=node as HTMLImageElement;
          await img.decode();
          const response=await fetch(img.currentSrc);
          if(!response.ok)throw Error('Missing gallery artwork '+response.status);
          const bytes=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
          return Array.from(new Uint8Array(bytes),value=>value.toString(16).padStart(2,'0')).join('');
        });
        hashes.push(digest);
      }
      observed.push(hashes);
    }finally{await context.close();}
  }
  expect(observed[0]).toEqual(observed[1]);
});
