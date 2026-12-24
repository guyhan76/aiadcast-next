import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {protectedScreen,mockSession} from './helpers/authenticated-session';

const shots=process.env.MOTION_SHOTS;
const shot=async(page:Page,name:string)=>{if(shots)await page.screenshot({path:`${shots}/${name}.png`,fullPage:true});};
const proposal={version:1,direction:'zoom',reason:'가죽 결과 금속 버클이 이 가방의 매력이라 가까이 보여 주면 눈길을 끌어요.',second:'number',title:['매일 드는','가벼운 소가죽'],
 points:[{label:'부드러운 소가죽',value:'',text:'손에 닿는 결까지'},{label:'금색 버클',value:'',text:'한 번에 여닫아요'},{label:'13인치 수납',value:'',text:'노트북도 쏙'}],
 parts:[],scenes:['가방 전체가 천천히 다가와요','가죽 결과 버클을 크게 보여 줘요','가격과 버튼으로 마무리해요'],ask:{kind:'price',question:'가격을 알려 주시면 화면에 크게 넣을게요.'},
 cta:'buy',theme:{dark:false,accent:'#b5651d'},still:'A tan leather tote',planned:'ai'};
const plate=async()=>process.env.MOTION_STILL?await readFile(process.env.MOTION_STILL):await sharp({create:{width:1008,height:1792,channels:3,background:'#c9a27a'}})
 .composite([{input:await sharp({create:{width:500,height:600,channels:3,background:'#6b3f1d'}}).png().toBuffer(),left:254,top:620}]).jpeg().toBuffer();
const photo=async()=>process.env.MOTION_STILL?await sharp(process.env.MOTION_STILL).resize(600).jpeg().toBuffer():await sharp({create:{width:600,height:600,channels:3,background:'#6b3f1d'}}).jpeg().toBuffer();

async function setup(page:Page,id:string,options:{credits?:number;proposal?:unknown;completeFails?:number;proposalError?:string;stillFails?:boolean}={}){
 const calls={proposals:[] as any[],stills:[] as any[],videos:[] as any[],complete:0,cancel:0,renders:0};
 let failures=options.completeFails??0,stillPosts=0;
 await protectedScreen(page,mockSession(id));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true},wallet:{available:0,reserved:0,credits:{available:options.credits??100}},budget:{limitMicros:0},assistant:{available:false},feedMotionVideo:{available:true,credits:16},motionAd:{available:true,stillCredits:5,videoCredits:16}}}));
 await page.route('**/api/motion-ads/proposals',r=>{
  const b=r.request().postDataJSON();calls.proposals.push(b);
  if(options.proposalError)return r.fulfill({status:options.proposalError==='MOTION_PROPOSAL_LIMIT'?429:503,json:{error:{code:options.proposalError}}});
  return r.fulfill({json:{requestId:b.requestId,proposal:{...(options.proposal??proposal) as object,...(b.direction?{direction:b.direction}:{})}}});
 });
 const page0={images:['data:image/jpeg;base64,'+(await plate()).toString('base64')],width:1008,height:1792,subject:{x:.2,y:.32,w:.6,h:.4},spots:[{x:.3,y:.45,w:.2,h:.12},{x:.5,y:.4,w:.12,h:.08},null],review:false};
 await page.route('**/api/detail-pages/plans',r=>{stillPosts++;calls.stills.push(r.request().postDataJSON());return r.fulfill({status:202,json:{}});});
 await page.route('**/api/detail-pages/plans/*',r=>r.fulfill({json:options.stillFails&&stillPosts===1?{state:'failed',error:'PROVIDER_SAFETY_REJECTED'}:{state:'completed',page:page0}}));
 await page.route('**/api/motion-ads/videos',r=>{calls.videos.push(r.request().postDataJSON());return r.fulfill({json:{state:'reserved',credits:16}});});
 await page.route('**/api/motion-ads/videos/*/complete',r=>{calls.complete++;return failures-->0?r.fulfill({status:503,json:{error:{code:'API_UNAVAILABLE'}}}):r.fulfill({json:{state:'completed',credits:16}});});
 await page.route('**/api/motion-ads/videos/*/cancel',r=>{calls.cancel++;return r.fulfill({json:{state:'released',credits:16}});});
 // 시험용 크롬은 MP4를 만들지 못해 서버 변환 경로를 탄다. 변환 결과 대신 아무 영상 파일이나 돌려준다.
 await page.route('**/api/shortform/render',async r=>{calls.renders++;const b=r.request().postDataJSON();await r.fulfill({contentType:'video/mp4',body:Buffer.from(b.sources[0].dataUrl.split(',')[1],'base64')});});
 return calls;
}
async function fill(page:Page){
 await page.locator('.reference-photos input[type=file]').setInputFiles({name:'bag.jpg',mimeType:'image/jpeg',buffer:await photo()});
 await expect(page.locator('.reference-item')).toHaveCount(1);
 await page.getByRole('textbox',{name:'상품명',exact:true}).fill('소가죽 토트백');
 await page.getByRole('textbox',{name:'상세설명',exact:true}).fill('부드러운 소가죽\n금색 버클\n13인치 노트북 수납');
}

test('one-page ad keeps the same input when switching between image and motion',async({page})=>{
 await setup(page,'motion-switch');
 await page.goto('/#create');await fill(page);
 await page.getByRole('textbox',{name:'추가 요청',exact:true}).fill('고급스럽게');
 await page.getByRole('navigation',{name:'피드 광고 형식'}).getByRole('link',{name:'8초 모션 영상',exact:true}).click();
 await expect(page.getByRole('heading',{level:1,name:'원페이지 모션 광고 만들기'})).toBeVisible();
 await expect(page.getByRole('textbox',{name:'상품명',exact:true})).toHaveValue('소가죽 토트백');
 await expect(page.getByRole('textbox',{name:'상세설명',exact:true})).toHaveValue('부드러운 소가죽\n금색 버클\n13인치 노트북 수납');
 await expect(page.getByRole('textbox',{name:'추가 요청',exact:true})).toHaveValue('고급스럽게');
 await expect(page.locator('.reference-item')).toHaveCount(1);
 await shot(page,'1-info');
 await page.getByRole('navigation',{name:'피드 광고 형식'}).getByRole('link',{name:'이미지',exact:true}).click();
 await expect(page.getByRole('heading',{level:1,name:'광고 이미지 만들기'})).toBeVisible();
 await expect(page.locator('.reference-item')).toHaveCount(1);
});

test('motion ad: free proposal, 5-credit image, 16-credit video, then free copy edits',async({page})=>{
 test.setTimeout(240_000);
 const calls=await setup(page,'motion-flow',{completeFails:1});
 await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await expect(page.getByRole('heading',{name:'디테일을 크게 보여 주기'})).toBeVisible();
 expect(calls.proposals).toHaveLength(1);expect(calls.proposals[0].facts).toEqual({name:'소가죽 토트백',points:'부드러운 소가죽\n금색 버클\n13인치 노트북 수납',offer:'',mood:''});expect(calls.proposals[0].photos).toHaveLength(1);
 await page.getByRole('button',{name:'다른 연출 보기'}).click();
 // 후기나 할인을 적지 않았으면 그 연출은 아예 보여 주지 않는다.
 await expect(page.getByRole('button',{name:'숫자를 크게 보여 주기'})).toBeVisible();await expect(page.getByRole('button',{name:/재료를 모아/})).toHaveCount(0);
 await page.getByRole('button',{name:/나머지 \d+가지도 보기/}).click();await expect(page.getByRole('button',{name:/재료를 모아/})).toBeVisible();
 await expect(page.getByRole('button',{name:/실제 후기로|혜택과 마감/})).toHaveCount(0);await page.getByRole('button',{name:'다른 연출 보기'}).click();
 await shot(page,'2-proposal');
 await page.getByRole('textbox',{name:/가격을 알려 주시면/}).fill('89,000원');await page.getByRole('button',{name:'가격 넣기'}).click();
 await expect(page.getByText(/매일 드는 가벼운 소가죽 · .*89,000원/)).toBeVisible();
 await page.getByRole('button',{name:'영상에 쓸 이미지 만들기 · 5크레딧'}).click();
 await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();
 expect(calls.stills).toHaveLength(1);expect(calls.stills[0]).toMatchObject({expectedCredits:5,request:{mode:'motion-still',direction:'zoom'}});
 await expect.poll(()=>page.locator('.fm-preview canvas').evaluate((c:HTMLCanvasElement)=>c.getContext('2d')!.getImageData(360,640,1,1).data[3])).toBe(255);
 await shot(page,'3-still');
 await page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'}).click();
 const dialog=page.getByRole('dialog',{name:'영상 만들기 전 확인'});await expect(dialog).toContainText('16크레딧');if(shots)await page.screenshot({path:shots+'/4-confirm.png'});
 await dialog.getByRole('button',{name:'16크레딧 사용하기'}).click();
 // 다 그린 뒤 결제 확인만 끊겼다. 영상을 다시 그리지 않고 확인만 다시 한다.
 await page.getByRole('button',{name:'완성한 영상 확인하기'}).click({timeout:180_000});
 await expect(page.getByLabel('완성된 모션 광고 영상')).toBeVisible();
 expect(calls.videos).toHaveLength(1);expect(calls.videos[0]).toMatchObject({expectedCredits:16,stillId:calls.stills[0].request.requestId});expect(calls.complete).toBe(2);expect(calls.cancel).toBe(0);
 const renders=calls.renders;expect(renders).toBeLessThanOrEqual(1);
 await shot(page,'5-done');
 await page.getByText('글자·로고만 고치기 · 무료').click();
 await page.getByRole('textbox',{name:'제목 첫 줄'}).fill('오래 드는');
 await page.getByRole('button',{name:'고친 글자로 다시 만들기 · 무료'}).click();
 await expect(page.getByLabel('완성된 모션 광고 영상')).toBeVisible({timeout:180_000});
 expect(calls.videos).toHaveLength(1);expect(calls.complete).toBe(2);
 await page.reload();
 await expect(page.getByLabel('완성된 모션 광고 영상')).toBeVisible();
});

test('motion ad: layers need chosen parts, failed images can be retried, offline proposals still work',async({page})=>{
 const explode={...proposal,direction:'explode',second:undefined,ask:{kind:'none',question:''},parts:[{name:'메모리폼 깔창',text:''},{name:'통기 메시',text:''},{name:'고무 밑창',text:''}]};
 const calls=await setup(page,'motion-parts',{proposal:explode,stillFails:true});
 await page.goto('/#feed-motion');
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await expect(page.getByRole('alert')).toContainText('사진을 한 장 이상');
 await fill(page);await page.getByRole('textbox',{name:'상세설명',exact:true}).fill('메모리폼 깔창\n가벼운 운동화');
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 // 고객이 적은 부품만 미리 골라 둔다.
 await expect(page.getByRole('button',{name:'메모리폼 깔창'})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('button',{name:'고무 밑창'})).toHaveAttribute('aria-pressed','false');
 const make=page.getByRole('button',{name:'영상에 쓸 이미지 만들기 · 5크레딧'});
 await make.click();await expect(page.getByRole('alert')).toContainText('두 개 이상');expect(calls.stills).toHaveLength(0);
 await page.getByRole('button',{name:'고무 밑창'}).click();await shot(page,'6-parts');
 await make.click();await expect(page.getByRole('alert')).toContainText('그리지 않았어요');
 await make.click();await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();
 expect(calls.stills).toHaveLength(2);expect(calls.stills[1].request.parts).toEqual(['메모리폼 깔창','고무 밑창']);expect(calls.stills[1].request.requestId).not.toBe(calls.stills[0].request.requestId);
});

test('motion ad falls back to the customer\'s own words and stops before spending without credits',async({page})=>{
 const calls=await setup(page,'motion-local',{proposalError:'MOTION_PROPOSAL_LIMIT',credits:3});
 await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await expect(page.getByText(/오늘 AI 제안 횟수를 모두 써서/)).toBeVisible();
 await page.getByText('화면에 나올 글자').click();
 await expect(page.getByRole('textbox',{name:'1번 내용'})).toHaveValue('부드러운 소가죽');
 await page.getByRole('button',{name:'영상에 쓸 이미지 만들기 · 5크레딧'}).click();
 await expect(page.getByRole('alert')).toContainText('크레딧이 부족해요');await expect(page.getByRole('link',{name:'크레딧 충전하기'})).toBeVisible();
 expect(calls.stills).toHaveLength(0);
 for(const width of [320,360,768]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});
