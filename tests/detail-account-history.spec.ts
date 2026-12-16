import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {readFileSync} from 'node:fs';
import {expect,test} from '@playwright/test';
import {mockSession,protectedScreen} from './helpers/authenticated-session';
import {draftFromInput} from '../src/detail-page/draft';

const root='/api/membership/detail-pages';
const entry=(n:number,name:string)=>({id:'dp'+String(n).repeat(32),name,
  updatedAt:new Date(Date.now()-n*60000).toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString()});
const image='data:image/png;base64,'+readFileSync(new URL('./fixtures/detail-page/tumbler-front.png',import.meta.url)).toString('base64');

test('같은 계정 완성본을 열어 저장하고 최신 편집본을 우선하며 재생성하지 않는다',async({page})=>{
  const session=mockSession('detail-history-user');
  await protectedScreen(page,session);
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  const rows=[entry(1,'라운드 로고 선글라스'),entry(2,'여성 벨트 코트'),entry(3,'여성 벨트 코트')];
  let reads=0,offline=false;
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});
  await page.route('**'+root+'**',route=>{
    const path=new URL(route.request().url()).pathname;
    expect(route.request().headers().authorization).toBe('Bearer '+session.token);
    if(offline)return route.fulfill({status:503,json:{error:{code:'OFFLINE'}}});
    if(path===root)return route.fulfill({json:{pages:rows}});
    reads++;
    const row=rows.find(r=>path===root+'/'+r.id);
    if(!row)return route.fulfill({status:404,json:{error:{code:'NOT_FOUND'}}});
    const result=draftFromInput({name:row.name,category:'fashion',points:['착용이 편해요','가벼운 소재'],
      photos:[{src:image,role:'original'},{src:image,role:'original'}]},row.id);
    return route.fulfill({json:{page:result,updatedAt:row.updatedAt}});
  });
  await page.goto('/#projects?media=detail');
  const list=page.locator('.detail-history'), items=list.locator('.detail-history-open');
  await expect(items).toHaveCount(3);
  await expect(list.locator('li small')).toHaveCount(3);
  const search=list.getByLabel('상세페이지 검색');
  await search.fill('여성 코트');
  await expect(items).toHaveCount(2);
  await search.fill('라운드 선글라스');
  await expect(items).toHaveCount(1);
  expect(reads).toBe(0);
  await items.first().click();
  const studio=page.locator('.dcs');
  const preview=studio.frameLocator('iframe');
  await expect(studio.locator('.dcs-notice')).toContainText('축소');
  await expect(preview.locator('section').first()).toContainText('선글라스');
  expect(reads).toBe(1);
  await preview.locator('section[data-section$="-features"]').click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('이유 1').fill('편집 문구 보존');
  await dialog.getByRole('button',{name:'완료'}).click();
  await studio.getByRole('button',{name:'내 프로젝트로 돌아가기'}).click();
  await expect(items).toHaveCount(1);
  await expect(list.locator('li small')).toHaveCount(0);
  await page.reload();
  await expect(items).toHaveCount(3);
  await items.first().click();
  await expect(preview.locator('section[data-section$="-features"]')).toContainText('편집 문구 보존');
  expect(reads).toBe(1);
  offline=true;
  await page.goBack();
  await expect(list.getByRole('alert')).toContainText('서버 목록');
  await expect(items).toHaveCount(1);
  offline=false;
  await list.getByRole('button',{name:'다시 확인'}).click();
  await expect(items).toHaveCount(3);
  await page.goto('/#projects?media=detail&open=dp'+'9'.repeat(32)+'&scope=other');
  await expect(studio.getByRole('alert')).toContainText('열지 못했어요');
  await expect(studio.locator('iframe')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('상품별 구성은 저장된 화보의 사진과 편집본을 덮어쓰거나 재생성하지 않는다',async({page})=>{
  await protectedScreen(page,mockSession('saved-campaign-layout'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  const rows=[entry(4,'울 벨트 코트'),entry(5,'라운드 선글라스')];
  const writes:string[]=[];
  let loads=0;
  page.on('request',request=>{if(request.method()!=='GET') writes.push(request.url())});
  await page.route('**'+root+'**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path===root)return route.fulfill({json:{pages:rows}});
    const row=rows.find(item=>path===root+'/'+item.id)!;
    const roles=['cover','detail','use','alternate','context','finish'];
    const blocks=[
      {type:'hero',id:'hero',title:['첫인상'],variant:'scene',motion:'zoom',image:'p1'},
      {type:'features',id:'detail',items:[{image:'p2',title:'마감',body:['가까이에서 본 모습']}]},
      ...roles.slice(2).map((role,i)=>({type:'empathy',id:role,title:[role],answer:['사진 설명'],pains:[],image:'p'+(i+3)})),
      {type:'spec',id:'spec',title:['상품 정보']},
      {type:'buy',id:'buy',title:['마음에 드는 모습'],actionText:'선택하기'},
    ];
    loads++;
    return route.fulfill({json:{updatedAt:row.updatedAt,page:{version:1,projectId:row.id,theme:'ivory-gold',productCampaign:true,
      campaign:{look:'atelier',palette:'natural',roles},blocks,
      product:{id:row.id,name:row.name,category:'fashion',facts:[{key:'fabric',label:'겉감',value:'울'}],reviews:[],offer:{policies:[],price:null,delivery:null}},
      images:roles.map((alt,i)=>({role:'scene',id:'p'+(i+1),alt,src:image}))}}});
  });
  for(const [i,row] of rows.entries()){
    const url='/#projects?media=detail&open='+row.id;
    await page.goto(url+'&layout=product');
    const studio=page.locator('.dcs');
    const frame=studio.frameLocator('iframe');
    await expect(studio.getByRole('button',{name:/기존 구성|상품별 구성|화보형 구성/})).toHaveCount(0);
    await expect(frame.locator(i?'.ed-portrait .ed-cover':'.ed-silhouette .ed-cover')).toContainText(row.name);
    const alt=()=>frame.locator('section img').evaluateAll(imgs=>imgs.map(im=>im.getAttribute('alt')));
    await expect.poll(alt).toEqual(i?['cover','detail','use','alternate','context','finish']:['cover','use','alternate','detail','context','finish']);
    await studio.getByRole('button',{name:'모션 보기'}).click();
    await expect(studio.locator('.dcs-movie canvas')).toBeVisible({timeout:15000});
    await expect(studio.locator('.dcs-movie')).toContainText(i?'렌즈 반사':'바람결');
    await studio.getByRole('button',{name:'정지 이미지'}).click();
    await expect(frame.locator('.ed-cover')).toBeVisible();
    await page.goto(url);
    await page.reload();
    await expect(frame.locator(i?'.ed-portrait .ed-cover':'.ed-silhouette .ed-cover')).toContainText(row.name);
    await expect.poll(alt).toEqual(i?['cover','detail','use','alternate','context','finish']:['cover','use','alternate','detail','context','finish']);
  }
  expect(loads).toBe(2);
  expect(writes).toEqual([]);
});

for(const target of [6,10])test('이전 버전에서 중단된 화보를 프로젝트에서 3장 복구 후 '+target+'장으로 완성한다',async({page})=>{
  const review=target===10;
  const price=(target-3)*5+5;
  const session=mockSession('old-campaign');
  await protectedScreen(page,session);
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  const summary={...entry(2,'투톤 손목시계'),id:'dd'+'a'.repeat(32),count:3,requested:review?target:4,...(review?{resumeCount:target}:{})};
  test.setTimeout(60000);
  const direction={makeName:review,referenceOnly:review,category:'fashion',subject:'투톤 시계',identity:'투톤',lighting:'자연광',item:summary.name,look:'atelier',brand:'',palette:'gold',story:'craft',
    concept:{ideas:['금빛','손목','조각'],pick:0,motif:'금빛',headline:'손목 위 금빛 포인트'},shots:['cover','detail','use'].map((role,i)=>({
      role,views:['p1'],scene:'장면 '+i,benefit:'특징 '+i,label:['첫인상','크라운의 조각감','손목 연출'][i],art:{purpose:['opening','material','experience'][i],tone:'paper',edge:'none',skills:['premium-product']},
    }))};
  const jobs=await Promise.all(direction.shots.map(async(_,i)=>{
    const data=await sharp({create:{width:512,height:640,channels:3,background:{r:40+i*60,g:93,b:45}}}).png().toBuffer();
    const hash=createHash('sha256').update(data).digest('hex');
    return {id:'old-shot-'+i,state:'accepted',artifactId:hash,artifact:{id:hash,sha256:hash,role:'creative',
      width:512,height:640,dataUrl:'data:image/png;base64,'+data.toString('base64')}};
  }));
  const images=jobs.map(job=>({id:job.id,hash:job.artifactId}));
  const sourceHash=createHash('sha256').update(Buffer.from(image.split(',')[1],'base64')).digest('hex');
  await page.route('**/api/status',r=>r.fulfill({json:{
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},
    wallet:{available:0,reserved:0,credits:{available:price,reserved:0}},budget:{limitMicros:0},
    detailPagePlan:{available:true,credits:5,campaignVersion:3}}}));
  const writes:string[]=[];
  let reads=0,expired=false;
  page.on('request',r=>{if(r.method()!=='GET')writes.push(r.method());});
  await page.route('**'+root+'**',r=>{
    expect(r.request().headers().authorization).toBe('Bearer '+session.token);
    if(r.request().url().endsWith(root))return r.fulfill({json:{pages:[],drafts:expired?[]:[summary]}});
    if(r.request().url().endsWith('/source/0'))return r.fulfill({json:{artifact:{dataUrl:image,id:sourceHash,sha256:sourceHash,width:1000,height:1000}}});
    return r.fulfill({json:{draft:{summary,direction,images,sources:[sourceHash]}}});
  });
  await page.route('**/api/generations/old-shot-*',r=>{
    const job=jobs.find(j=>r.request().url().endsWith(j.id));
    expect(r.request().headers().authorization).toBe('Bearer '+session.token);
    reads++;
    return r.fulfill({json:{job}});
  });
  await page.goto('/#projects?media=detail');
  const row=page.locator('.detail-history-open');
  await expect(row).toContainText(summary.requested+'장 중 3장');
  expect(reads).toBe(0);
  await row.click();
  const preview=page.frameLocator('.dcs iframe');
  await expect(preview.locator('img')).toHaveCount(3);
  await expect(preview.locator('body')).toContainText('손목 위 금빛 포인트');
  await expect(preview.locator('body')).toContainText('크라운의 조각감');
  await expect(page.locator('.dcs-notice')).toContainText('초안');
  expect(await preview.locator('img').evaluateAll(img=>img.map(i=>i.getAttribute('src')))).toEqual(jobs.map(j=>j.artifact.dataUrl));
  const delivered=reads;
  expired=true;
  await page.reload();
  await expect(preview.locator('img')).toHaveCount(3);
  expect(reads).toBe(delivered);
  expect(writes).toEqual([]);

  expired=false;
  let checks=0,orders=0,plans=0;
  await page.route('**/api/detail-pages/plans',r=>{
    const body=r.request().postDataJSON().request;
    expect(body.campaign.count).toBe(target);
    if(body.checkOnly){
      checks++;
      expect(body.sellerRequest).toContain('앞 3장');
      if(review)expect(body.productName).toBe('가상의 브랜드와 상품명을 지어주세요');
      const shots=[...direction.shots,...Array.from({length:target-3},(_,i)=>i===target-4?'finish':i%2?'context':'alternate').map((role,i)=>({
        role,views:['p1'],scene:'새 장면 '+i,label:'새 각도 '+i,benefit:'새 특징 '+i,
        art:{purpose:'context',tone:'paper',edge:'none',skills:['premium-product']}}))];
      return r.fulfill({json:{requestId:body.requestId,state:'failed',error:'AD_CHECK_DONE',charged:false,
        check:{claims:[],reference:{direction:{...direction,shots}}}}});
    }
    plans++;
    expect(body.photos).toHaveLength(target);
    expect(body.campaign.direction.item).toBe(summary.name);
    expect(body.campaign.direction.shots.slice(0,3).map((s:{label:string})=>s.label)).toEqual(direction.shots.map(s=>s.label));
    const result=draftFromInput({name:summary.name,category:'fashion',photos:body.photos,points:[]},body.requestId);
    return r.fulfill({json:{requestId:body.requestId,state:'completed',charged:true,credits:5,page:result}});
  });
  await page.route('**/api/generations',async r=>{
    if(r.request().method()!=='POST')return r.fulfill({json:{jobs:[]}});
    orders++;
    const data=await sharp({create:{width:512,height:512,channels:3,background:{r:orders*20,g:60,b:45}}}).png().toBuffer();
    const hash=createHash('sha256').update(data).digest('hex');
    return r.fulfill({json:{job:{id:'more-photo-'+orders,state:'accepted',artifactId:hash,artifact:{
      id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+data.toString('base64'),width:512,height:512,role:'creative'}}}});
  });
  const resume=page.getByRole('button',{name:review?'이어서 만들기':'6장으로 늘리기',exact:true});
  await expect(resume).toHaveAccessibleDescription('기존 3장으로 '+target+'장 제작 준비');
  await expect(page.locator('.dcs-draft-bar')).toContainText(review?'초안 · 10장 중 3장':'초안 · 3장');
  await expect(page.locator('.dcs-tip,.dcs-help')).toHaveCount(0);
  const box=await resume.boundingBox(), previewBox=await page.locator('.dcs-page-frame').boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(previewBox!.y-box!.y-box!.height).toBeGreaterThanOrEqual(16);
  const edit=page.getByRole('button',{name:'입력 고치고 다시 만들기'});
  const editBox=await edit.boundingBox(), downloads=await page.locator('.dcs-downloads').boundingBox();
  expect(editBox!.width).toBeCloseTo(downloads!.width,0);
  expect(editBox!.height).toBeGreaterThanOrEqual(48);
  const help=page.getByRole('button',{name:'편집 안내'});
  await help.click();
  await expect(page.locator('.dcs-help')).toContainText('정밀편집 비용');
  await help.click();
  await resume.click();
  await expect(page.locator('.dcs-shot-grid button[aria-pressed=true]')).toHaveText(target+'장');
  expect(writes).toEqual([]);
  await page.getByRole('button',{name:'총 '+target+'장으로 완성하기 · '+price+'크레딧'}).click();
  await expect(page.locator('.dcs-notice')).toContainText('기존 장면 3장 재사용',{timeout:20000});
  expect([checks,orders,plans]).toEqual([1,target-3,1]);
});
