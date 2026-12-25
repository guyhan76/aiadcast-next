import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {protectedScreen,mockSession} from './helpers/authenticated-session';

const shots=process.env.MOTION_SHOTS;
const shot=async(page:Page,name:string)=>{if(shots)await page.screenshot({path:`${shots}/${name}.png`,fullPage:true});};
const proposal={version:2,direction:'zoom',reason:'가죽 결과 금속 버클이 이 가방의 매력이라 가까이 보여 주면 눈길을 끌어요.',second:'number',title:['노트북까지 넣었는데','소가죽 가방이라고요?'],hooks:[['회의 갈 때도','장 보러 갈 때도'],['버클 하나로','출근 준비 끝']],
 eyebrow:'소가죽 토트백',sub:'13인치 노트북 수납',badge:'',points:[{label:'소재',value:'',text:'부드러운 소가죽'},{label:'잠금',value:'',text:'금색 버클'}],
 parts:[],scenes:['가방 전체가 보여요','빛이 가죽을 스쳐요','가격과 버튼이 나와요'],ask:{kind:'price',question:'가격을 알려 주시면 화면에 크게 넣을게요.'},
 cta:'buy',art:{idea:'bag',scene:'studio',layout:'top',type:'serif',palette:'#b5651d',film:'Soft daylight shifts across the leather.'},planned:'ai'};
const width=576,height=1024;
const plate=()=>sharp({create:{width,height,channels:3,background:'#c9a27a'}}).composite([{input:{create:{width:288,height:340,channels:3,background:'#6b3f1d'}},left:144,top:350}]).jpeg({quality:92});
/** 광고의 글자 자리: 제목 두 줄, 가격, 버튼 */
const blocks=[{role:'headline',x:.08,y:.1,w:.6,h:.06},{role:'headline',x:.08,y:.18,w:.6,h:.06},{role:'price',x:.08,y:.78,w:.36,h:.05},{role:'cta',x:.55,y:.78,w:.36,h:.05}];
const poster=async(printed=blocks)=>sharp(await plate().toBuffer()).composite(printed.map(b=>({input:{create:{width:Math.round(b.w*width),height:Math.round(b.h*height),channels:3 as const,background:'#101010'}},left:Math.round(b.x*width),top:Math.round(b.y*height)}))).jpeg({quality:92}).toBuffer();
const photo=()=>sharp({create:{width:600,height:600,channels:3,background:'#6b3f1d'}}).jpeg().toBuffer();
const url=(b:Buffer)=>'data:image/jpeg;base64,'+b.toString('base64');

/** 적은 말을 푼 장면. 배경이나 손처럼 만든 이미지에 있는 것은 이미지부터 다시 만들어야 한다. */
const filmPlan=(b:any)=>({scenes:['가방이 화면 가득 보여요','옆모습이 천천히 돌아가요','다시 전체가 보여요'],moves:['closer','turn','whole'],camera:'turn',people:'none',note:/360/.test(b.wish)?'뒷모습 사진이 없어 앞과 옆이 보이게 돌려요.':'',remake:b.onImage&&/배경|욕실|손/.test(b.wish),idea:'The bag alone, large.',film:'The camera arcs around the standing bag and returns.'});
const ask=async(page:Page,words:string)=>{await page.getByRole('textbox',{name:'바꾸고 싶은 점이 있으세요?'}).fill(words);await page.getByRole('button',{name:'바꿀 수 있는지 보기 · 무료'}).click();};
async function setup(page:Page,id:string,options:{credits?:number;proposal?:unknown;proposalError?:string;stillFails?:boolean;composeFails?:boolean;review?:boolean;buttonless?:boolean}={}){
 const printed=options.buttonless?blocks.filter(b=>b.role!=='cta'):blocks;
 const calls={proposals:[] as any[],stills:[] as any[],videos:[] as any[],renders:0};let stillPosts=0,composeFails=options.composeFails===true;
 await protectedScreen(page,mockSession(id));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true},wallet:{available:0,reserved:0,credits:{available:options.credits??100}},budget:{limitMicros:0},assistant:{available:false},feedMotionVideo:{available:true,credits:16},motionAd:{available:true,stillCredits:5}}}));
 await page.route('**/api/motion-ads/proposals',r=>{
  const b=r.request().postDataJSON();calls.proposals.push(b);
  if(options.proposalError)return r.fulfill({status:options.proposalError==='MOTION_PROPOSAL_LIMIT'?429:503,json:{error:{code:options.proposalError}}});
  return r.fulfill({json:{requestId:b.requestId,proposal:b.mode==='film-plan'?filmPlan(b):options.proposal??proposal}});
 });
 const page0={poster:url(await poster(printed)),plate:url(await plate().toBuffer()),width,height,blocks:printed,film:'A hand strokes the real leather.',review:options.review===true};
 await page.route('**/api/detail-pages/plans',r=>{stillPosts++;calls.stills.push(r.request().postDataJSON());return r.fulfill({status:202,json:{}});});
 await page.route('**/api/detail-pages/plans/*',r=>r.fulfill({json:options.stillFails&&stillPosts===1?{state:'failed',error:'MOTION_POSTER_FAILED'}:{state:'completed',page:page0}}));
 const clip=await readFile('tests/fixtures/motion-clip.mp4');
 await page.route('**/api/videos',r=>{if(r.request().method()==='GET')return r.fulfill({json:{videos:calls.videos.map(v=>({id:v.requestId,expires_at:Date.now()+80_000_000}))}});const b=r.request().postDataJSON();calls.videos.push(b);return r.fulfill({status:202,json:{id:b.requestId}});});
 await page.route('**/api/videos/*',r=>r.fulfill({json:{state:'ready'}}));
 await page.route('**/api/videos/*/file*',r=>r.fulfill({contentType:'video/mp4',body:clip}));
 // 시험용 크롬은 MP4를 만들지 못해 서버 변환 경로를 탄다. 변환 결과 대신 받은 영상을 그대로 돌려준다.
 await page.route('**/api/shortform/render',async r=>{calls.renders++;if(composeFails){composeFails=false;return r.fulfill({status:503,json:{error:{code:'SHORTFORM_BUSY'}}});}const b=r.request().postDataJSON();await r.fulfill({contentType:'video/mp4',body:Buffer.from(b.sources[0].dataUrl.split(',')[1],'base64')});});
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

test('motion ad: free proposal, designed 5-credit image, 16-credit film that is ordered once',async({page})=>{
 test.setTimeout(240_000);
 const calls=await setup(page,'motion-flow',{composeFails:true});
 await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await expect(page.getByRole('heading',{name:'8초 장면'})).toBeVisible();
 expect(calls.proposals).toHaveLength(1);expect(calls.proposals[0].facts).toEqual({name:'소가죽 토트백',points:'부드러운 소가죽\n금색 버클\n13인치 노트북 수납',offer:'',mood:''});expect(calls.proposals[0].photos).toHaveLength(1);
 // 첫 문구는 눌러서 고른다.
 await expect(page.getByRole('button',{name:/노트북까지 넣었는데/})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:/버클 하나로/}).click();await expect(page.getByRole('button',{name:/버클 하나로/})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('textbox',{name:/가격을 알려 주시면/}).fill('89,000원');await page.getByRole('button',{name:'가격 넣기'}).click();
 await expect(page.getByText(/버클 하나로 출근 준비 끝 · .*89,000원/)).toBeVisible();
 await shot(page,'2-proposal');
 await page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'}).click();
 await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();
 expect(calls.stills).toHaveLength(1);expect(calls.stills[0]).toMatchObject({expectedCredits:5,request:{mode:'motion-still',direction:'zoom',logo:false,copy:{eyebrow:'소가죽 토트백',title:['버클 하나로','출근 준비 끝'],price:'89,000원',cta:''},art:{scene:'studio'}}});
 await expect.poll(()=>page.locator('.fm-preview canvas').evaluate((c:HTMLCanvasElement)=>c.width===576?c.getContext('2d')!.getImageData(200,130,1,1).data[0]:255)).toBeLessThan(40);
 await shot(page,'3-still');
 await page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'}).click();
 const dialog=page.getByRole('dialog',{name:'영상 만들기 전 확인'});await expect(dialog).toContainText('16크레딧');if(shots)await page.screenshot({path:shots+'/4-confirm.png'});
 await expect(dialog.getByRole('link')).toHaveCount(0);await dialog.getByRole('button',{name:'만들기'}).click();
 // 영상은 받았고 글자를 올리는 일만 실패했다. 다시 주문하지 않고 마무리만 한다.
 const finish=page.getByRole('button',{name:'영상 마무리하기 · 무료'}),done=page.getByLabel('완성된 모션 광고 영상');
 await expect(finish.or(done)).toBeVisible({timeout:180_000});if(await finish.isVisible())await finish.click();
 await expect(done).toBeVisible({timeout:180_000});
 // 재생 전에는 회색 화면이 아니라 완성 광고가 표지로 보인다.
 expect(await done.evaluate(async(v:HTMLVideoElement)=>{const i=new Image();i.src=v.poster;await i.decode();return i.naturalWidth/i.naturalHeight;})).toBeCloseTo(576/1024,1);
 expect(calls.videos).toHaveLength(1);expect(calls.videos[0]).toMatchObject({purpose:'feed-motion',seconds:8,expectedCredits:16});
 expect(calls.videos[0].shots[0]).toContain('[POSTER FILM] A hand strokes the real leather.');expect(calls.videos[0].shots[2]).toContain('10-24% of the height');expect(calls.videos[0].references).toHaveLength(1);
 await shot(page,'5-done');
 await page.reload();
 await expect(done).toBeVisible();expect(calls.videos).toHaveLength(1);
});

test('motion ad: the owner types how to show the product and sees it free before paying',async({page})=>{
 const calls=await setup(page,'motion-wish');await page.emulateMedia({reducedMotion:'no-preference'});await page.goto('/#feed-motion');await fill(page);await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 const box=page.getByRole('textbox',{name:'상품을 어떻게 보여 줄까요?'}),apply=page.getByRole('button',{name:'쓴 내용으로 미리보기 · 무료'}),scenes=page.getByRole('list',{name:'8초 동안 보여 줄 장면'}),all=page.getByRole('button',{name:/영상까지 한 번에 만들기/}),image=page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'});
 await expect(scenes).toContainText('빛이 가죽을 스쳐요');await expect(apply).toBeDisabled();await expect(all).toBeEnabled();
 // 예시를 누르면 칸에 이어 적힌다. 같은 말은 두 번 들어가지 않는다.
 await box.fill('360도 돌려 주세요');for(let i=0;i<2;i++)await page.getByRole('button',{name:'손·사람은 빼기'}).click();await expect(box).toHaveValue('360도 돌려 주세요. 손과 사람은 빼 주세요');
 // 반영하지 않은 말이 있으면 돈이 드는 버튼을 잠근다.
 await expect(all).toBeDisabled();await expect(image).toBeDisabled();await expect(page.getByText('적은 내용이 아직 반영되지 않았어요.')).toBeVisible();
 let release=()=>{};const held=new Promise<void>(r=>{release=r;});await page.route('**/api/motion-ads/proposals',async r=>{await held;await r.fallback();});
 await apply.click();const working=page.getByText('적은 내용을 장면으로 바꾸고 있어요.');await expect(working).toBeInViewport();release();
 await expect(working).toHaveCount(0);await expect(scenes).toContainText('옆모습이 천천히 돌아가요');await expect(page.getByText('뒷모습 사진이 없어 앞과 옆이 보이게 돌려요.')).toBeVisible();await expect(page.getByText('완성 영상이 아니에요.')).toBeVisible();
 expect(calls.proposals[1]).toMatchObject({mode:'film-plan',wish:'360도 돌려 주세요. 손과 사람은 빼 주세요',onImage:false,facts:{name:'소가죽 토트백'}});expect(calls.proposals[1].photos).toHaveLength(1);
 // 올린 사진이 실제로 움직인다.
 const pose=()=>page.locator('.ma-preview img').evaluate(e=>getComputedStyle(e).transform);const first=await pose();await expect.poll(pose).not.toBe(first);await shot(page,'2c-wish');
 // 문구는 그대로 두고 장면만 바꿔 주문한다.
 await expect(page.getByRole('button',{name:/노트북까지 넣었는데/})).toHaveAttribute('aria-pressed','true');await image.click();
 await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();expect(calls.stills[0].request).toMatchObject({camera:'turn',people:'none',wished:true,film:'The camera arcs around the standing bag and returns.',art:{idea:'The bag alone, large.'}});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('motion ad: a hand already in the image is said to need a new image, and nothing is charged until asked',async({page})=>{
 const calls=await setup(page,'motion-remake');await page.goto('/#feed-motion');await fill(page);await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();await page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'}).click();
 const film=page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'}),remake=page.getByRole('button',{name:'이미지 다시 만들기 · 5크레딧'});
 await ask(page,'손을 치워 주세요');await expect(page.getByText('이미지부터 다시 만들어야 해요.')).toBeVisible();await expect(film).toBeDisabled();expect(calls.stills).toHaveLength(1);expect(calls.proposals[1]).toMatchObject({onImage:true});await shot(page,'8b-remake');
 await page.getByRole('button',{name:'고치지 않고 이 이미지 쓰기'}).click();await expect(remake).toHaveCount(0);await expect(film).toBeEnabled();
 // 이미지로 할 수 있는 것은 움직임만 바꾼다.
 await ask(page,'옆으로 살짝 돌려 주세요');await expect(page.getByRole('list',{name:'8초 동안 보여 줄 장면'})).toContainText('옆모습이');await expect(remake).toHaveCount(0);await expect(film).toBeEnabled();
 await ask(page,'손을 치워 주세요');await remake.click();await expect.poll(()=>calls.stills.length).toBe(2);
 expect(calls.stills[1].request).toMatchObject({fix:'손을 치워 주세요',people:'none',wished:true});await expect(film).toBeEnabled();await expect(remake).toHaveCount(0);
});

test('motion ad: text and buttons are edited free before and after the film, pictures and motion by request',async({page})=>{
 test.setTimeout(240_000);
 const calls=await setup(page,'motion-edit');await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await page.getByRole('textbox',{name:/가격을 알려 주시면/}).fill('89,000원');await page.getByRole('button',{name:'가격 넣기'}).click();
 // 버튼은 고객이 고를 때만 들어간다.
 const button=page.getByRole('group',{name:'버튼',exact:true}),own=page.getByRole('textbox',{name:'원하는 문구 직접 적기'});await expect(button.getByRole('button',{name:'넣지 않음'})).toHaveAttribute('aria-pressed','true');
 await button.getByRole('button',{name:'상담하기'}).click();await expect(own).toHaveValue('상담하기');await own.fill('무료 견적 받기');await expect(button.locator('[aria-pressed=true]')).toHaveCount(0);await shot(page,'2b-button');
 await page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'}).click();
 const pixel=(x:number,y:number)=>page.locator('.fm-preview canvas').evaluate((c:HTMLCanvasElement,[x,y])=>c.width===576?[...c.getContext('2d')!.getImageData(x,y,1,1).data].slice(0,3):[], [x,y]);
 await expect.poll(()=>calls.stills[0]?.request.copy.cta).toBe('무료 견적 받기');
 await page.getByRole('button',{name:'글자·버튼 고치기 · 무료'}).click();
 const editor=page.getByRole('dialog',{name:'글자·버튼 고치기'}),stage=editor.getByRole('application');await expect(editor.getByRole('button',{name:'버튼',exact:true})).toBeVisible();
 await expect.poll(()=>stage.locator('canvas').evaluate((c:HTMLCanvasElement)=>c.width===576?c.getContext('2d')!.getImageData(400,820,1,1).data[0]:255)).toBeLessThan(40);
 // 버튼을 눌러 고르고 위로 끌어 옮긴 뒤 색을 바꾼다.
 const box=(await stage.boundingBox())!,at=(x:number,y:number)=>[box.x+box.width*x,box.y+box.height*y] as const;
 await page.mouse.move(...at(.73,.805));await page.mouse.down();await page.mouse.move(...at(.73,.76),{steps:4});await page.mouse.move(...at(.73,.705),{steps:4});await page.mouse.up();
 await expect(editor.getByRole('button',{name:'버튼',exact:true})).toHaveAttribute('aria-pressed','true');await expect(editor.getByRole('textbox',{name:'내용'})).toHaveValue('무료 견적 받기');
 await editor.getByRole('button',{name:'#e23b2e'}).click();await editor.getByRole('textbox',{name:'내용'}).fill('오늘만 할인');
 await editor.getByRole('button',{name:'가격',exact:true}).click();await editor.getByRole('textbox',{name:'내용'}).fill('79,000원');
 await editor.getByRole('button',{name:'제목 2'}).click();await editor.getByRole('button',{name:'숨기기'}).click();
 if(shots)await page.screenshot({path:shots+'/7-editor.png'});
 expect(await editor.evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
 await editor.getByRole('button',{name:'완료'}).click();
 await expect.poll(async()=>(await pixel(330,722))[1]??255).toBeLessThan(100);expect((await pixel(330,722))[0]).toBeGreaterThan(200);
 expect((await pixel(200,212))[0]).toBeGreaterThan(150);// 숨긴 제목 자리에는 배경이 보인다.
 expect(calls.stills).toHaveLength(1);
 // 배경은 말로 고친다. 화면에서 고친 글자가 그대로 이어진다.
 await ask(page,'배경을 밝은 회색으로');await page.getByRole('button',{name:'이미지 다시 만들기 · 5크레딧'}).click();
 await expect.poll(()=>calls.stills.length).toBe(2);
 expect(calls.stills[1].request).toMatchObject({fix:'배경을 밝은 회색으로',copy:{title:['노트북까지 넣었는데',''],price:'79,000원',cta:'오늘만 할인'}});expect(calls.stills[1].request.base).toMatch(/^data:image\/jpeg/);
 // 영상을 만든 뒤에도 글자는 무료로 고치고, 움직임만 따로 새로 만든다.
 await ask(page,'가방을 옆으로 돌려 주세요');await page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'}).click();const confirm=page.getByRole('dialog',{name:'영상 만들기 전 확인'});
 await expect(confirm.getByRole('textbox')).toHaveCount(0);await confirm.getByRole('button',{name:'만들기'}).click();
 const done=page.getByLabel('완성된 모션 광고 영상');await expect(done).toBeVisible({timeout:90_000});expect(calls.videos[0].shots[0]).toContain('The camera arcs around the standing bag');
 await page.getByRole('button',{name:'글자·버튼 고치기 · 무료'}).click();await editor.getByRole('button',{name:'가격',exact:true}).click();await editor.getByRole('textbox',{name:'내용'}).fill('69,000원');await editor.getByRole('button',{name:'완료'}).click();
 await expect(page.getByText('고친 내용으로 영상을 바꿨어요.')).toBeVisible({timeout:90_000});await expect(done).toBeVisible();expect(calls.videos).toHaveLength(1);await shot(page,'9-done');
 await page.getByRole('button',{name:'영상만 다시 만들기 · 16크레딧'}).click();await expect(confirm).toContainText('옆모습이 천천히 돌아가요');await confirm.getByRole('button',{name:'만들기'}).click();
 await expect.poll(()=>calls.videos.length,{timeout:30_000}).toBe(2);await expect(done).toBeVisible({timeout:90_000});expect(calls.stills).toHaveLength(2);
});

test('motion ad: a button can be added free to an ad made without one, before and after the film',async({page})=>{
 test.setTimeout(240_000);
 const calls=await setup(page,'motion-add-button',{buttonless:true});await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();await page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'}).click();
 await expect.poll(()=>calls.stills[0]?.request.copy.cta).toBe('');
 const editor=page.getByRole('dialog',{name:'글자·버튼 고치기'}),button=editor.getByRole('button',{name:'버튼',exact:true}),add=editor.getByRole('button',{name:'버튼 추가'}),text=editor.getByRole('textbox',{name:'내용'}),open=()=>page.getByRole('button',{name:'글자·버튼 고치기 · 무료'}).click();
 const box=async()=>{if(!await editor.locator('.pe-box').count())await button.click();return editor.locator('.pe-box').evaluate(e=>['left','top','width','height'].map(k=>parseFloat((e as HTMLElement).style.getPropertyValue(k))/100));};
 const red=(frame:number[])=>page.locator('.fm-preview canvas').evaluate((c:HTMLCanvasElement,b)=>{if(c.width!==576)return 0;const d=c.getContext('2d')!.getImageData(b[0]*576,b[1]*1024,b[2]*576,b[3]*1024).data;let n=0;for(let p=0;p<d.length;p+=4)if(d[p]>200&&d[p+1]<90&&d[p+2]<80)n++;return n/(d.length/4);},frame);
 await open();await add.click();await expect(button).toHaveAttribute('aria-pressed','true');await expect(text).toHaveValue('상담하기');await expect(add).toHaveCount(0);
 await expect(editor.getByText('다른 글자와 겹쳐요')).toHaveCount(0);
 await text.fill('무료 견적 받기');await editor.getByRole('button',{name:'#e23b2e'}).click();await expect.poll(async()=>(await box())[2]).toBeGreaterThan(.3);
 await shot(page,'10-add');const first=await box();await editor.getByRole('slider').fill('80');await expect.poll(async()=>(await box())[2]).toBeLessThan(first[2]*.85);
 await editor.getByRole('application').focus();await page.keyboard.press('ArrowUp');await page.keyboard.press('ArrowUp');const at=await box();expect(at[0]).toBeGreaterThan(0);expect(at[1]+at[3]).toBeLessThan(1);
 await editor.getByRole('button',{name:'완료'}).click();await expect.poll(()=>red(at)).toBeGreaterThan(.5);expect(calls.stills).toHaveLength(1);
 // 고치고 나면 테두리가 스스로 사라지고, 휴대폰 뒤로 가기는 고르던 글자만 먼저 놓는다. 바꾼 것이 없어도 완료로 닫힌다.
 await open();await button.click();await expect(editor.locator('.pe-box')).toHaveCount(1);await text.fill('무료 상담');await text.press('Enter');await expect(editor.locator('.pe-box')).toHaveCount(0);await text.fill('무료 견적 받기');
 const back=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('aiadcast-native-back',{cancelable:true})));
 expect(await back()).toBe(false);await expect(editor).toBeVisible();await expect(button).toHaveAttribute('aria-pressed','false');await editor.getByRole('button',{name:'완료'}).click();await expect(editor).toHaveCount(0);
 // 다시 열면 그대로 있고, 빼면 사라진다.
 await open();await button.click();await expect(text).toHaveValue('무료 견적 받기');await editor.getByRole('button',{name:'버튼 빼기'}).click();await expect(add).toBeVisible();await editor.getByRole('button',{name:'완료'}).click();await expect.poll(()=>red(at)).toBeLessThan(.02);
 // 영상을 받은 뒤에도 크레딧 없이 얹는다.
 await page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'}).click();await page.getByRole('dialog',{name:'영상 만들기 전 확인'}).getByRole('button',{name:'만들기'}).click();
 const done=page.getByLabel('완성된 모션 광고 영상');await expect(done).toBeVisible({timeout:90_000});
 await open();await add.click();await text.fill('예약하기');await editor.getByRole('button',{name:'#e23b2e'}).click();const last=await box();await editor.getByRole('button',{name:'완료'}).click();
 await expect(page.getByText('고친 내용으로 영상을 바꿨어요.')).toBeVisible({timeout:90_000});expect(calls.videos).toHaveLength(1);expect(calls.stills).toHaveLength(1);
 const share=await done.evaluate(async(v:HTMLVideoElement,b)=>{await new Promise<void>(r=>{v.onseeked=()=>r();v.currentTime=7.8;});const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const g=c.getContext('2d')!;g.drawImage(v,0,0);const d=g.getImageData(b[0]*c.width,b[1]*c.height,b[2]*c.width,b[3]*c.height).data;let n=0;for(let p=0;p<d.length;p+=4)if(d[p]>180&&d[p+1]<110&&d[p+2]<100)n++;return n/(d.length/4);},last);
 expect(share).toBeGreaterThan(.5);await shot(page,'11-added-film');
 // 말로 이미지를 고쳐도 얹은 버튼 문구가 이어진다.
 await ask(page,'배경을 밝게');await page.getByRole('button',{name:'이미지 다시 만들기 · 5크레딧'}).click();
 await expect.poll(()=>calls.stills[1]?.request.copy.cta).toBe('예약하기');
});

test('motion ad: an added button makes room under the price and gives it back when removed',async({page})=>{
 await page.goto('http://127.0.0.1:5180/tests/fixtures/dimension-guide.html');
 const seen=await page.evaluate(async src=>{
  const path='/src/poster-edits.ts',m=await import(path),i=new Image();i.src=src;await i.decode();
  const W=576,H=1024,row={block:0,x:.05,y:.72,w:.9,h:.06},price={block:1,x:.05,y:.8,w:.9,h:.18};
  const full=m.addButton({1:{color:'#e23b2e'}},2,'상담하기',i,[row,price],W,H),open=m.addButton({},1,'상담하기',i,[row],W,H);
  return {box:m.editedBox(price,full[1]),add:full[2].add,color:full[1].color,back:m.removeButton(full),open,own:m.removeButton({...full,1:{...full[1],text:'9,900원'}})[1].text};
 },url(await plate().toBuffer()));
 const top=seen.add.y-.1035*width/height/2;
 expect(seen.box.y).toBeGreaterThan(.78);expect(seen.box.y+seen.box.h).toBeLessThan(top);expect(seen.color).toBe('#e23b2e');
 expect(seen.back).toEqual({1:{color:'#e23b2e'}});expect(seen.own).toBe('9,900원');expect(Object.keys(seen.open)).toEqual(['1']);
});

test('motion ad: copy layers land exactly where the approved ad has them',async({page})=>{
 await page.goto('http://127.0.0.1:5180/tests/fixtures/dimension-guide.html');// 원본 모듈을 바로 부르는 개발 서버
 const files=[url(await poster()),url(await plate().toBuffer())];
 const seen=await page.evaluate(async({files,blocks})=>{
  const path='/src/motion-poster.ts',m=await import(path),load=async(src:string)=>{const i=new Image();i.src=src;await i.decode();return i;},[poster,plate]=await Promise.all(files.map(load));
  const layers=m.splitPoster(poster,plate,blocks),c=document.createElement('canvas');c.width=576;c.height=1024;const g=c.getContext('2d')!;
  const at=(t:number,x:number,y:number)=>{m.drawPoster(g,plate,576,1024,layers,t);return g.getImageData(x,y,1,1).data[0];};
  const moved=document.createElement('canvas');moved.width=576;moved.height=1024;const h=moved.getContext('2d')!;const pass=(tone:string)=>{h.drawImage(plate,0,0);h.fillStyle=tone;h.fillRect(60,790,300,60);return m.crowded(moved,plate,layers);};
  return {count:layers.length,first:at(0,200,130),priceEarly:at(1,150,820),priceEnd:at(8,150,820),ground:at(8,30,500),plain:m.crowded(plate,plate,layers),light:pass('#fff'),dark:pass('#181818')};
 },{files,blocks});
 // 제목은 첫 장면부터, 가격은 뒤에 나온다. 검은 가격 뒤로 밝은 물체가 지나가면 그대로 읽히지만, 어두운 물체가 들어와 글자가 묻히면 알아챈다.
 expect(seen.count).toBe(4);expect(seen.first).toBeLessThan(40);expect(seen.priceEarly).toBeGreaterThan(150);expect(seen.priceEnd).toBeLessThan(40);expect(seen.ground).toBeGreaterThan(150);
 expect(seen.plain).toBe(false);expect(seen.light).toBe(false);expect(seen.dark).toBe(true);
});

test('motion ad: exploded views need chosen parts, failed images can be retried, offline proposals still work',async({page})=>{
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
 const make=page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'});
 await make.click();await expect(page.getByRole('alert')).toContainText('두 개 이상');expect(calls.stills).toHaveLength(0);
 await page.getByRole('button',{name:'고무 밑창'}).click();await shot(page,'6-parts');
 await make.click();await expect(page.getByRole('alert')).toContainText('글자 검사를 통과하지 못해');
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
 await page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'}).click();
 await expect(page.getByRole('alert')).toContainText('크레딧이 부족해요');await expect(page.getByRole('link',{name:'크레딧 충전하기'})).toBeVisible();
 expect(calls.stills).toHaveLength(0);
 for(const width of [320,360,768]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});

test('motion ad: a finished 4:5 ad is animated as it is, split free and charged only for the film',async({page})=>{
 const calls=await setup(page,'motion-from-ad'),w=720,h=900;let fails=true;
 const ground=()=>sharp({create:{width:w,height:h,channels:3,background:'#c9a27a'}}).composite([{input:{create:{width:360,height:300,channels:3,background:'#6b3f1d'}},left:180,top:300}]);
 const texts=[{role:'headline',text:'가을 신상 가방',x:.1,y:.08,w:.7,h:.08},{role:'price',text:'49,000원',x:.1,y:.82,w:.4,h:.08}];
 const clean=url(await ground().jpeg({quality:92}).toBuffer());
 const ad=url(await sharp(await ground().png().toBuffer()).composite(texts.map(b=>({input:{create:{width:Math.round(b.w*w),height:Math.round(b.h*h),channels:3 as const,background:'#101010'}},left:Math.round(b.x*w),top:Math.round(b.y*h)}))).jpeg({quality:92}).toBuffer());
 await page.route('**/api/motion-ads/proposals',r=>{const b=r.request().postDataJSON();calls.proposals.push(b);if(fails){fails=false;return r.fulfill({status:502,json:{error:{code:'MOTION_PROPOSAL_FAILED'}}});}return r.fulfill({json:{requestId:b.requestId,proposal:{plate:clean,width:w,height:h,blocks:texts,film:'Autumn leaves drift behind the bag.'}}});});
 await page.goto('http://127.0.0.1:5180/#home');
 await page.evaluate(async ad=>{const path='/src/motion-ad-create.ts',m=await import(path);await m.startFromAd(ad,{name:'가을 가방',points:'소가죽'},[]);location.hash='feed-motion';},ad);
 // 나누기가 실패하면 차감 없이 다시 할 수 있다.
 await expect(page.getByRole('alert')).toContainText('차감되지 않았으니');
 await page.getByRole('button',{name:'글자와 사진 나누기 · 무료'}).click();
 await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();
 expect(calls.proposals[1]).toMatchObject({mode:'text-split',kind:'ad'});expect(calls.stills).toHaveLength(0);
 const seen=await page.locator('.fm-preview canvas').evaluate((c:HTMLCanvasElement)=>({w:c.width,h:c.height,price:c.getContext('2d')!.getImageData(150,770,1,1).data[0],box:c.getBoundingClientRect().height/c.getBoundingClientRect().width}));
 expect([seen.w,seen.h]).toEqual([w,h]);expect(seen.price).toBeLessThan(40);expect(seen.box).toBeCloseTo(1.25,1);
 await expect(page.getByRole('button',{name:/이미지 다시 만들기/})).toHaveCount(0);await shot(page,'7-from-ad');
 // 글자는 그대로 무료로 고칠 수 있고, 이름은 광고 속 글자로 보인다.
 await page.getByRole('button',{name:'글자·버튼 고치기 · 무료'}).click();
 const editor=page.getByRole('dialog',{name:'글자·버튼 고치기'});await editor.getByRole('button',{name:'49,000원'}).click();await editor.getByRole('button',{name:'#e23b2e'}).click();await editor.getByRole('button',{name:'완료'}).click();
 await page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'만들기'}).click();
 await expect(page.locator('.fm-result video')).toBeVisible({timeout:20000});
 expect(calls.videos).toHaveLength(1);expect(JSON.stringify(calls.videos[0])).toContain('Autumn leaves drift');
 // 영상 AI에는 9:16으로 채운 사진을 보낸다.
 const sent=JSON.stringify(calls.videos[0]).match(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/)![1],meta=await sharp(Buffer.from(sent,'base64')).metadata();
 expect(meta.height!/meta.width!).toBeCloseTo(16/9,1);
});

test('motion ad: a solid label stays opaque, takes no scenery with it and lets the film keep moving',async({page})=>{
 await page.goto('http://127.0.0.1:5180/privacy.html');
 const seen=await page.evaluate(async()=>{
  const path='/src/motion-poster.ts',M=await import(path),W=720,H=900;
  const draw=async(paint:(g:CanvasRenderingContext2D)=>void)=>{const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d')!;g.fillStyle='#e6e2e4';g.fillRect(0,0,W,H);paint(g);const i=new Image();i.src=c.toDataURL();await i.decode();return i;};
  const poster=await draw(g=>{g.fillStyle='#ffffff';g.beginPath();g.roundRect(60,300,240,60,30);g.fill();g.fillStyle='#101a50';g.fillRect(120,318,120,24);});
  // 글자를 뺀 사진에 없던 상자가 그려진 경우
  const plate=await draw(g=>{g.fillStyle='#b98a5a';g.fillRect(40,280,150,200);}),moved=await draw(g=>{g.fillStyle='#203060';g.fillRect(0,250,400,300);});
  const layers=M.splitPoster(poster,plate,[{role:'benefit',text:'원룸이사',x:60/W,y:300/H,w:240/W,h:60/H}]),l=layers[0],g=l.canvas.getContext('2d')!,alpha=(x:number,y:number)=>g.getImageData(Math.round(x-l.x*W),Math.round(y-l.y*H),1,1).data[3];
  return {inside:[100,180,270].map(x=>alpha(x,308)),outside:[alpha(54,297),alpha(150,296)],crowded:M.crowded(moved,plate,layers)};
 });
 expect(seen).toEqual({inside:[255,255,255],outside:[0,0],crowded:false});
});

test('motion ad: image and film are made in one go, each ordered once',async({page})=>{
 test.setTimeout(120_000);
 const calls=await setup(page,'motion-one-go');
 await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await page.getByRole('button',{name:'영상까지 한 번에 만들기 · 21크레딧'}).click();
 expect(calls.stills).toHaveLength(0);await expect(page.getByRole('dialog')).toContainText('완성됐을 때만 차감돼요');
 await page.getByRole('dialog').getByRole('button',{name:'만들기'}).click();
 await expect(page.locator('.fm-result video')).toBeVisible({timeout:90_000});
 expect(calls.stills).toHaveLength(1);expect(calls.videos).toHaveLength(1);
 // 영상 지시는 계획이 아니라 실제로 그려진 사진에 맞춘다.
 expect(JSON.stringify(calls.videos[0])).toContain('A hand strokes the real leather.');
});
test('motion ad: one go stops before the film when the image needs a look, and never starts short of credits',async({page})=>{
 const calls=await setup(page,'motion-one-stop',{review:true});
 await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await page.getByRole('button',{name:'영상까지 한 번에 만들기 · 21크레딧'}).click();await page.getByRole('dialog').getByRole('button',{name:'만들기'}).click();
 await expect(page.getByText('영상은 아직 만들지 않았어요')).toBeVisible();await expect(page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'})).toBeVisible();
 expect(calls.stills).toHaveLength(1);expect(calls.videos).toHaveLength(0);
});
test('motion ad: one go needs credits for both before anything is ordered',async({page})=>{
 const calls=await setup(page,'motion-one-short',{credits:20});
 await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await page.getByRole('button',{name:'영상까지 한 번에 만들기 · 21크레딧'}).click();await page.getByRole('dialog').getByRole('button',{name:'만들기'}).click();
 await expect(page.getByRole('alert')).toContainText('크레딧이 부족해요');expect(calls.stills).toHaveLength(0);
});
test('motion ad: an app that cannot export video says so and never takes a film order',async({page})=>{
 const calls=await setup(page,'motion-old-app');
 const app=(code:number)=>page.evaluate(versionCode=>{Object.assign(window,{AiadcastNative:{postMessage(){}},__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.122',versionCode,packageName:'com.selluplabs.aiadcast.next'}});},code);
 await page.goto('/#feed-motion');await fill(page);await app(123);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 const note=page.getByText('이 앱 버전에서는 영상을 저장하거나 공유할 수 없어요. 앱을 업데이트한 뒤 만들어 주세요.');
 await expect(note).toBeVisible();await expect(page.getByRole('button',{name:'영상까지 한 번에 만들기 · 21크레딧'})).toBeDisabled();
 await page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'}).click();
 await expect(page.getByRole('button',{name:'이대로 8초 영상 만들기 · 16크레딧'})).toBeDisabled();await expect(note).toBeVisible();
 expect(calls.stills).toHaveLength(1);expect(calls.videos).toHaveLength(0);
});
/** 서버의 완성본 보관을 흉내 낸다. 올라온 본문(설명 길이 4바이트 + 설명 + 파일)을 그대로 풀어 확인한다. */
async function keeper(page:Page,rows:any[]=[]){
 const calls={uploads:[] as {meta:any;file:Buffer}[],saved:[] as string[],removed:[] as string[]},expiresAt=new Date(Date.now()+7*86_400_000-60_000).toISOString();
 await page.route('**/api/results',r=>{
  if(r.request().method()==='GET')return r.fulfill({json:{results:rows,days:7}});
  const b=r.request().postDataBuffer()!,n=b.readUInt32BE(0),meta=JSON.parse(b.subarray(4,4+n).toString());calls.uploads.push({meta,file:b.subarray(4+n)});
  return r.fulfill({json:{state:'kept',result:{id:meta.id,kind:meta.kind,name:meta.name,bytes:b.length-4-n,saved:false,createdAt:new Date().toISOString(),expiresAt}}});
 });
 await page.route('**/api/results/*/file',r=>r.fulfill({contentType:'video/mp4',body:Buffer.from('\0\0\0\x18ftypisom')}));
 await page.route('**/api/results/*/saved',r=>{calls.saved.push(r.request().url().split('/').at(-2)!);return r.fulfill({json:{}});});
 await page.route('**/api/results/*/remove',r=>{calls.removed.push(r.request().url().split('/').at(-2)!);return r.fulfill({json:{}});});
 return {calls,expiresAt};
}
test('motion ad: the published app 124 orders the film, then saves and shares it as MP4',async({page})=>{
 test.setTimeout(120_000);
 const calls=await setup(page,'motion-app-124');const kept=(await keeper(page)).calls;
 await page.goto('/#feed-motion');await fill(page);
 await page.evaluate(()=>{const w=window as any;w.sent=[];Object.assign(w,{__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.122',versionCode:124,packageName:'com.selluplabs.aiadcast.next'},
  AiadcastNative:{postMessage(raw:string){const m=JSON.parse(raw);if(m.type!=='batch-export')return;w.sent.push({op:m.op,mode:m.mode,name:m.name});setTimeout(()=>window.dispatchEvent(new CustomEvent('aiadcast-batch-export',{detail:{id:m.id,ok:true}})),0);}}});});
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await page.getByRole('button',{name:'영상까지 한 번에 만들기 · 21크레딧'}).click();await page.getByRole('dialog').getByRole('button',{name:'만들기'}).click();
 await expect(page.locator('.fm-result video')).toBeVisible({timeout:90_000});expect(calls.videos).toHaveLength(1);
 const sent=()=>page.evaluate(()=>(window as any).sent as {op:string;mode?:string;name?:string}[]);
 // 완성본은 서버에 한 번만 올라가고, 저장하기 전에는 며칠 남았는지 알려 준다.
 const save=page.getByRole('button',{name:'휴대폰에 저장',exact:true}),notice=page.locator('.kept-notice');
 await expect(notice).toHaveText('아직 휴대폰에 저장하지 않았어요. 서버에서는 7일 뒤에 지워져요.');
 expect(kept.uploads).toHaveLength(1);expect(kept.uploads[0].meta).toMatchObject({kind:'motion',id:expect.stringMatching(/^[A-Za-z0-9-]{8,}$/)});expect(kept.uploads[0].file.subarray(4,8).toString()).toBe('ftyp');
 expect((await save.boundingBox())!.width).toBeGreaterThan((await page.getByRole('button',{name:'공유',exact:true}).boundingBox())!.width*.95);await shot(page,'kept-notice');
 await save.click();await expect(page.getByText('영상 저장을 요청했어요.')).toBeVisible();
 await expect(notice).toHaveText('휴대폰에 저장했어요.');expect(kept.saved).toEqual([kept.uploads[0].meta.id]);
 await page.getByRole('button',{name:'공유',exact:true}).click();await expect(page.getByText('공유할 앱을 골라 주세요.')).toBeVisible();
 const all=await sent();expect(all.filter(m=>m.op==='begin').map(m=>m.mode)).toEqual(['save','share']);
 const files=all.filter(m=>m.op==='file');expect(files).toHaveLength(2);for(const f of files)expect(f.name).toMatch(/^aiadcast-[0-9a-f]{8}-[0-9]{2}\.mp4$/);
});

async function makeFilm(page:Page){
 await page.goto('/#feed-motion');await fill(page);
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await page.getByRole('button',{name:'영상까지 한 번에 만들기 · 21크레딧'}).click();await page.getByRole('button',{name:'21크레딧으로 만들기'}).click();
 await expect(page.locator('.fm-result video')).toBeVisible({timeout:90_000});
}
const history=(page:Page)=>{const nav=page.getByRole('navigation',{name:'화면 이동'});return {back:nav.getByRole('button',{name:'뒤로',exact:true}),forward:nav.getByRole('button',{name:'앞으로',exact:true})};};
const menu=(page:Page,name:string)=>page.locator('nav').getByRole('link',{name,exact:true}).last();

test('motion ad: a finished film is never hidden behind an earlier step',async({page})=>{
 test.setTimeout(120_000);
 const calls=await setup(page,'motion-return');await makeFilm(page);
 const film=page.locator('.fm-result video'),{back,forward}=history(page);
 // 다른 연출을 보러 갔다가 앱을 다시 열어도 이미 만든 영상이 나온다.
 await page.getByRole('button',{name:'제안부터 다시 보기'}).click();await expect(page.getByRole('button',{name:'만든 영상으로 돌아가기'})).toBeVisible();
 await page.reload();await page.goto('/#home');await page.goto('/#feed-motion');await expect(film).toBeVisible();
 // 다른 화면에 갔다가 뒤로·앞으로 가기.
 await menu(page,'이용권 안내').click();await expect(film).toHaveCount(0);await back.click();await expect(film).toBeVisible();
 await expect(forward).toBeEnabled();await forward.click();await expect(film).toHaveCount(0);
 await page.evaluate(()=>window.dispatchEvent(new Event('aiadcast-native-back',{cancelable:true})));await expect(film).toBeVisible();
 expect(calls.stills).toHaveLength(1);expect(calls.videos).toHaveLength(1);
});
test('motion ad: the arrows alone lead back to the film after opening the first form',async({page})=>{
 test.setTimeout(120_000);
 const calls=await setup(page,'motion-arrows');await makeFilm(page);
 const film=page.locator('.fm-result video'),{back,forward}=history(page),edit=page.getByRole('button',{name:'정보 고치기'}),name=page.getByRole('textbox',{name:'상품명',exact:true});
 await edit.click();await expect(name).toBeVisible();await expect(page.getByRole('button',{name:/이어서 만들기/})).toHaveCount(0);
 await back.click();await expect(film).toBeVisible();
 await edit.click();await expect(name).toBeVisible();await expect(forward).toBeEnabled();await forward.click();await expect(film).toBeVisible();
 // 앱을 다시 열어 방문 기록이 없어도 앞으로 가기가 완성 화면으로 간다.
 await edit.click();await expect(name).toBeVisible();await page.reload();await expect(name).toBeVisible();await forward.click();await expect(film).toBeVisible();
 // 홈에서 모션으로 다시 들어가도 완성 화면이 바로 열린다.
 await edit.click();await expect(name).toBeVisible();await page.goto('/#home');await page.goto('/#feed-motion');await expect(film).toBeVisible();
 expect(calls.stills).toHaveLength(1);expect(calls.videos).toHaveLength(1);
});
test('motion ad: back and forward walk through the steps that were made',async({page})=>{
 test.setTimeout(120_000);
 const calls=await setup(page,'motion-steps');await makeFilm(page);const {back,forward}=history(page);
 await back.click();await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();
 await back.click();await expect(page.getByRole('button',{name:'만든 영상으로 돌아가기'})).toBeVisible();
 await back.click();await expect(page.getByRole('textbox',{name:'상품명',exact:true})).toHaveValue('소가죽 토트백');
 await forward.click();await forward.click();await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();
 await forward.click();await expect(page.locator('.fm-result video')).toBeVisible();await expect(forward).toBeDisabled();
 expect(calls.stills).toHaveLength(1);expect(calls.videos).toHaveLength(1);
});
test('motion ad: every paid result stays in My projects and reopens where it can be edited and saved',async({page})=>{
 test.setTimeout(150_000);
 const calls=await setup(page,'motion-library');await makeFilm(page);
 page.on('dialog',d=>{throw Error('새 작업은 앞의 결과를 지우지 않으므로 묻지 않는다: '+d.message());});
 await menu(page,'내 프로젝트').click();
 const cards=page.getByRole('list',{name:'내 모션 광고'}).getByRole('listitem');
 await expect(page.getByRole('button',{name:'영상',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(cards).toHaveCount(1);await expect(cards).toContainText('영상 완성');await expect(cards.locator('img')).toBeVisible();await shot(page,'9-library');
 await cards.getByRole('link').click();await expect(page.locator('.fm-result video')).toBeVisible();await expect(page.getByRole('button',{name:/글자·버튼 고치기/})).toBeVisible();
 // 새 광고를 시작해도 앞의 영상은 남는다.
 await page.getByRole('button',{name:'새 광고',exact:true}).click();await expect(page.getByRole('textbox',{name:'상품명',exact:true})).toHaveValue('');
 await history(page).back.click();await expect(page.locator('.fm-result video')).toBeVisible();
 // 배경을 바꾼 새 이미지는 따로 남고, 앞의 영상도 그대로다.
 await ask(page,'밝은 욕실');await page.getByRole('button',{name:/이미지 다시 만들기/}).click();
 await expect(page.getByRole('heading',{name:'이미지 확인'})).toBeVisible();expect(calls.stills).toHaveLength(2);
 await menu(page,'내 프로젝트').click();await expect(cards).toHaveCount(2);await expect(cards.filter({hasText:'영상 완성'})).toHaveCount(1);await expect(cards.filter({hasText:'이미지 완성'})).toHaveCount(1);
 expect(calls.videos).toHaveLength(1);
});
test('motion ad: a failed change gives the earlier film back',async({page})=>{
 test.setTimeout(120_000);
 await setup(page,'motion-give-back');await makeFilm(page);
 await page.route('**/api/detail-pages/plans/*',r=>r.fulfill({json:{state:'failed',error:'MOTION_POSTER_FAILED'}}));
 await ask(page,'밝은 욕실');await page.getByRole('button',{name:/이미지 다시 만들기/}).click();
 await expect(page.getByRole('alert')).toContainText('차감되지 않았으니');await expect(page.locator('.fm-result video')).toBeVisible();
 await menu(page,'내 프로젝트').click();await expect(page.getByRole('list',{name:'내 모션 광고'}).getByRole('listitem')).toHaveCount(1);
});
test('motion ad: the app saves the finished image under a name it accepts, and a failed save never blames the video',async({page})=>{
 await setup(page,'motion-app-image');
 await page.goto('/#feed-motion');await fill(page);
 // 안드로이드 ExportPolicy.batchMime 과 같은 규칙으로 받거나 거절한다.
 await page.evaluate(()=>{const w=window as any;w.sent=[];w.refuse=false;Object.assign(w,{__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.122',versionCode:124,packageName:'com.selluplabs.aiadcast.next'},
  AiadcastNative:{postMessage(raw:string){const m=JSON.parse(raw);if(m.type!=='batch-export')return;const ok=m.op!=='file'||!w.refuse&&/^aiadcast-[0-9a-f]{8}-[0-9]{2}\.(png|jpg|webp|mp4|webm)$/.test(m.name);if(m.op==='file'&&ok)w.sent.push(m.name);
   if(m.op!=='cancel')setTimeout(()=>window.dispatchEvent(new CustomEvent('aiadcast-batch-export',{detail:{id:m.id,ok}})),0);}}});});
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await page.getByRole('button',{name:'이미지만 먼저 만들기 · 5크레딧'}).click();
 await page.getByRole('button',{name:'이미지 저장 · 무료'}).click();
 // 크롬은 바쁠 때 PNG 만들기를 뒤로 미룬다. 7초까지 걸린 적이 있어 넉넉히 기다린다.
 await expect(page.getByText('이미지 저장을 요청했어요.')).toBeVisible({timeout:20_000});expect(await page.evaluate(()=>(window as any).sent)).toHaveLength(1);
 await page.evaluate(()=>{(window as any).refuse=true;});
 await page.getByRole('button',{name:'이미지 저장 · 무료'}).click();
 await expect(page.getByRole('alert')).toContainText('기기에 저장하거나 공유하지 못했어요',{timeout:20_000});await expect(page.getByRole('alert')).not.toContainText('영상을 처리하지 못했어요');
});

test('motion ad: the customer picks 8 seconds of their own video and pays for the image only',async({page})=>{
 test.setTimeout(240_000);
 const calls=await setup(page,'motion-own');await page.goto('/#feed-motion');await fill(page);
 const input=page.getByLabel('영상 첨부 (선택)'),footage=await readFile('tests/fixtures/own-footage.webm');
 await expect(page.locator('.own-clip-add')).toContainText('1개, 1분 이하, 200MB 이하');await shot(page,'20-attach');
 // 길이와 용량을 넘으면 까닭과 다음 할 일을 알려 준다.
 await page.evaluate(()=>{const p=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'duration')!;Object.assign(window,{realDuration:p});Object.defineProperty(HTMLMediaElement.prototype,'duration',{configurable:true,get:()=>130});});
 await input.setInputFiles({name:'long.webm',mimeType:'video/webm',buffer:footage});
 const refused=page.getByRole('alert');await expect(refused).toContainText('고른 영상은 2분 10초예요. 1분 이하 영상을 넣어 주세요.');await shot(page,'21-too-long');
 await page.evaluate(()=>Object.defineProperty(HTMLMediaElement.prototype,'duration',(window as unknown as {realDuration:PropertyDescriptor}).realDuration));
 await refused.getByRole('button',{name:'사진만으로 만들기'}).click();await expect(page.locator('.own-clip-add')).toBeVisible();
 await input.setInputFiles({name:'own.webm',mimeType:'video/webm',buffer:footage});
 const pick=page.getByRole('dialog',{name:'광고에 쓸 8초 고르기'}),range=pick.getByRole('slider',{name:'시작하는 때'});
 await expect(pick.getByText('0초부터 8초까지')).toBeVisible();
 // 파란 네모를 손가락으로 민 만큼 고른 때가 바뀐다.
 const bar=(await range.boundingBox())!;await page.mouse.move(bar.x+bar.width*.2,bar.y+36);await page.mouse.down();await page.mouse.move(bar.x+bar.width*.8,bar.y+36,{steps:6});await page.mouse.up();
 await expect(pick.getByText('12초부터 20초까지')).toBeVisible();expect(await pick.evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
 await expect.poll(()=>pick.locator('video').evaluate((v:HTMLVideoElement)=>Math.round(v.currentTime))).toBe(12);
 await expect(pick.locator('.own-clip-strip span[style]')).toHaveCount(8);if(shots)await page.screenshot({path:shots+'/22-pick.png'});
 await pick.getByRole('button',{name:'고른 8초 보기'}).click();await expect(pick.getByRole('button',{name:'멈추기'})).toBeVisible();await pick.getByRole('button',{name:'멈추기'}).click();
 await pick.getByRole('button',{name:'이 8초 쓰기'}).click();await expect(page.getByText('영상 8초를 넣었어요')).toBeVisible({timeout:90_000});await expect(pick).toHaveCount(0);await shot(page,'23-attached');
 await expect(page.getByText('내 영상으로 만들면 모두 5크레딧이에요.')).toBeVisible();
 await page.getByRole('button',{name:'AI 제안 받기 · 무료'}).click();
 await expect(page.getByRole('heading',{name:'내 영상에 광고 글자를 얹어요'})).toBeVisible();expect(calls.proposals[0].direction).toBe('living');
 await expect(page.getByRole('button',{name:/쓴 내용으로 미리보기|영상까지 한 번에|이미지만 먼저/})).toHaveCount(0);await shot(page,'24-proposal');
 await page.getByRole('button',{name:'내 영상으로 광고 만들기 · 5크레딧'}).click();
 const done=page.getByLabel('완성된 모션 광고 영상');await expect(done).toBeVisible({timeout:180_000});await shot(page,'25-done');
 expect(calls.stills).toHaveLength(1);expect(calls.stills[0]).toMatchObject({expectedCredits:5,request:{footage:true,base:expect.stringMatching(/^data:image\/jpeg/)}});expect(calls.stills[0].request.fix).toBeUndefined();
 expect(calls.videos).toHaveLength(0);
 // 완성 영상에는 고른 구간(초록)이 그대로 나오고 글자가 올라가 있다.
 const pixels=await done.evaluate(async(v:HTMLVideoElement)=>{await new Promise<void>(r=>{v.addEventListener('seeked',()=>r(),{once:true});v.currentTime=6;});const c=document.createElement('canvas');c.width=576;c.height=1024;const g=c.getContext('2d')!;g.drawImage(v,0,0,576,1024);return {length:v.duration,scene:[...g.getImageData(40,520,1,1).data],text:[...g.getImageData(200,130,1,1).data]};});
 expect(pixels.length).toBeGreaterThan(7.8);expect(pixels.length).toBeLessThan(8.3);expect(pixels.scene[1]).toBeGreaterThan(pixels.scene[0]+50);expect(Math.max(...pixels.text.slice(0,3))).toBeLessThan(60);
 await expect(page.getByRole('button',{name:/영상만 다시 만들기|바꿀 수 있는지 보기/})).toHaveCount(0);await expect(page.getByRole('button',{name:'글자·버튼 고치기 · 무료'})).toBeVisible();
 await page.reload();await expect(done).toBeVisible();expect(calls.videos).toHaveLength(0);
});

test('motion ad: an ad left only on the server can be saved to a new phone or deleted',async({page})=>{
 await setup(page,'motion-server-copy');const soon=new Date(Date.now()+2*86_400_000-60_000).toISOString();
 const {calls:kept}=await keeper(page,[{id:'motion-left-1',kind:'motion',name:'소가죽 토트백',bytes:9000,saved:false,createdAt:new Date().toISOString(),expiresAt:soon},{id:'studio-left-1',kind:'detail',name:'텀블러',bytes:9000,saved:false,createdAt:new Date().toISOString(),expiresAt:soon}]);
 await page.goto('/#feed-motion');await menu(page,'내 프로젝트').click();await page.getByRole('group',{name:'광고 종류'}).getByRole('button',{name:'영상',exact:true}).click();
 const rows=page.getByRole('list',{name:'서버에 남은 완성본'}).getByRole('listitem');await expect(rows).toHaveCount(1);await expect(rows).toContainText('소가죽 토트백');await expect(rows).toContainText('2일 뒤에 지워져요');await shot(page,'server-results');
 const down=page.waitForEvent('download');await rows.getByRole('button',{name:/저장$/}).click();expect((await down).suggestedFilename()).toMatch(/^aiadcast-[0-9a-f]{8}-01\.mp4$/);await expect(rows.getByRole('status')).toHaveText('저장을 요청했어요.');expect(kept.saved).toEqual(['motion-left-1']);
 page.once('dialog',d=>void d.accept());await rows.getByRole('button',{name:'소가죽 토트백 서버에서 지우기'}).click();await expect(rows).toHaveCount(0);expect(kept.removed).toEqual(['motion-left-1']);
});
