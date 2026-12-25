import {test,expect,type Page,type Route} from '@playwright/test';
import {createServer,type Server} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {renderShortform} from '../server/shortform-render.mjs';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

const command=promisify(execFile);
test.use({baseURL:'http://127.0.0.1:5180'});
test.describe.configure({mode:'default'});
test.setTimeout(90_000);
let directory:string,photo:string,clip:string,motionClip:string,sixtySeconds:string,bridge:Server,bridgeOrigin:string;
let bodies:any[]=[],renderFailures:string[]=[];

async function ffmpeg(args:string[]){
  return command('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{encoding:'buffer',maxBuffer:8*1024*1024});
}

// A loopback HTTP bridge invokes the production renderer. It never returns a canned movie.
// Authentication/capability are isolated fixtures; media decoding, overlays and MP4 bytes are real.
test.beforeAll(async()=>{
  directory=await mkdtemp(join(tmpdir(),'aiadcast-shortform-e2e-'));
  photo=join(directory,'red-product.png');clip=join(directory,'moving-product.mp4');motionClip=join(directory,'generated-motion.mp4');sixtySeconds=join(directory,'exactly-sixty-seconds.mp4');
  await sharp({create:{width:320,height:240,channels:3,background:'#c42b21'}}).png().toFile(photo);
  await ffmpeg(['-f','lavfi','-i','testsrc2=size=320x240:rate=24:duration=4','-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=4','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-c:a','aac','-shortest','-movflags','+faststart',clip]);
  await ffmpeg(['-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=8','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart',motionClip]);
  await ffmpeg(['-f','lavfi','-i','color=c=blue:s=64x64:r=2:d=60','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart',sixtySeconds]);
  bridge=createServer(async(req,res)=>{
    if(req.method!=='POST'||req.url!=='/render'){res.writeHead(404);res.end();return;}
    const controller=new AbortController();
    res.once('close',()=>{if(!res.writableEnded)controller.abort();});
    try{
      const chunks:Buffer[]=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>68*1024*1024)throw Error('REQUEST_TOO_LARGE');chunks.push(Buffer.from(chunk));}
      const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));bodies.push(body);
      const movie=await renderShortform(body,{signal:controller.signal});
      if(controller.signal.aborted||res.destroyed)return;
      res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':movie.length,'Cache-Control':'no-store'});res.end(movie);
    }catch(error){
      const code=error instanceof Error?error.message:'SHORTFORM_FAILED';renderFailures.push(code);
      if(!res.headersSent&&!res.destroyed){res.writeHead(422,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code}}));}
    }
  });
  await new Promise<void>(resolve=>bridge.listen(0,'127.0.0.1',resolve));
  const address=bridge.address();if(!address||typeof address==='string')throw Error('BRIDGE_ADDRESS');
  bridgeOrigin='http://127.0.0.1:'+address.port;
});
test.afterAll(async()=>{
  if(bridge){bridge.closeAllConnections();await new Promise<void>(resolve=>bridge.close(()=>resolve()));}
  if(directory)await rm(directory,{recursive:true,force:true});
});
test.beforeEach(()=>{bodies=[];renderFailures=[];});
test.afterEach(async({},testInfo)=>{
  await testInfo.attach('actual-render-summary',{contentType:'application/json',body:Buffer.from(JSON.stringify({
    calls:bodies.map(body=>({layout:body.layout,motion:body.motion,sound:body.sound,sources:body.sources.map((source:any)=>({kind:source.kind,start:source.start,duration:source.duration})),overlays:body.overlays.length})),errors:renderFailures
  },null,2))});
});

async function fixture(page:Page,url='/tests/fixtures/shortform-studio.html?lang=ko'){
  await protectedScreen(page,mockSession('shortform-real-render'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  const paidRequests:string[]=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(request.method()==='POST'&&url.pathname.startsWith('/api/')&&url.pathname!=='/api/shortform/render')paidRequests.push(url.pathname);
  });
  await page.route('**/api/shortform/capability',route=>route.fulfill({json:{available:true}}));
  await page.route('**/api/shortform/render',async route=>{
    const response=await route.fetch({url:bridgeOrigin+'/render',timeout:70_000});
    try{await route.fulfill({response});}finally{await response.dispose();}
  });
  await page.goto(url);
  await expect(page.getByRole('heading',{name:'릴스·숏츠 광고 만들기',exact:true})).toBeVisible();
  return {paidRequests};
}

async function prepareMixed(page:Page,layout:'sequence'|'poster'='sequence'){
  await page.getByLabel('사진·영상 첨부',{exact:true}).setInputFiles([photo,clip]);
  await expect(page.getByRole('listitem',{name:'2번 장면',exact:true})).toBeVisible();
  await page.getByRole('textbox',{name:'제목',exact:true}).fill('오늘의 특별한 한 잔');
  await page.getByRole('textbox',{name:'강조할 내용',exact:true}).fill('사진 속 제품 그대로\n움직임까지 생생하게');
  await page.getByRole('button',{name:layout==='sequence'?'장면 전환형 숏폼':'원페이지 릴스',exact:true}).click();
  await page.getByRole('button',{name:'그대로',exact:true}).click();
  await page.getByRole('spinbutton',{name:'장면 1 길이(초)',exact:true}).fill('1');
  await page.getByRole('spinbutton',{name:'장면 2 길이(초)',exact:true}).fill('2');
}

async function expectFourFields(page:Page){
  const fields=page.locator('.shortform-fields');
  await expect(fields.locator(':scope > .shortform-section')).toHaveCount(4);
  for(const name of [/사진·영상 첨부/,/제목과 핵심 문구/,/움직임/,/연결 버튼/]){
    await expect(fields.getByRole('region',{name})).toBeVisible();
  }
}

async function frameAt(path:string,seconds:number){
  const {stdout}=await ffmpeg(['-ss',String(seconds),'-i',path,'-frames:v','1','-threads','1','-f','image2pipe','-vcodec','png','pipe:1']);
  return stdout;
}
async function mediaPixels(frame:Buffer){
  return sharp(frame).extract({left:120,top:360,width:480,height:300}).removeAlpha().raw().toBuffer();
}
function meanDifference(a:Buffer,b:Buffer){
  expect(a.length).toBe(b.length);let total=0;
  for(let i=0;i<a.length;i++)total+=Math.abs(a[i]-b[i]);
  return total/a.length;
}

for(const layout of ['sequence','poster'] as const)test(`photos and moving clips become a real H.264 MP4 in ${layout}, and editing invalidates the old output`,async({page},testInfo)=>{
  const {paidRequests}=await fixture(page);await prepareMixed(page,layout);
  await page.getByRole('button',{name:'버튼 추가',exact:true}).click();
  await page.getByRole('textbox',{name:'버튼 1 문구',exact:true}).fill('자세히 보기');
  await page.getByRole('textbox',{name:'버튼 1 연결 주소',exact:true}).fill('https://example.com/shop?campaign=shortform');
  await expect(page.getByRole('link',{name:'자세히 보기',exact:true})).toHaveAttribute('href','https://example.com/shop?campaign=shortform');
  if(layout==='poster'){
    await expectFourFields(page);
    await page.getByRole('button',{name:'버튼 추가',exact:true}).click();
    await page.getByRole('textbox',{name:'버튼 2 문구',exact:true}).fill('예약하기');
    await page.getByRole('textbox',{name:'버튼 2 연결 주소',exact:true}).fill('https://example.com/reserve');
    await expect(page.getByRole('link',{name:'예약하기',exact:true})).toHaveAttribute('href','https://example.com/reserve');
    await expect(page.getByRole('button',{name:'버튼 추가',exact:true})).toHaveCount(0);
  }
  await expect(page.getByText('영상 속 버튼은 클릭되지 않습니다.',{exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'미리보기 재생',exact:true})).toBeEnabled();
  const previewPath=testInfo.outputPath(`${layout}-preview.png`),uiPath=testInfo.outputPath(`${layout}-before-export.png`);
  await page.getByRole('img',{name:'숏폼 영상 구성 미리보기',exact:true}).screenshot({path:previewPath,animations:'disabled'});
  await page.screenshot({path:uiPath,fullPage:true,animations:'disabled'});
  await testInfo.attach('composition-preview',{path:previewPath,contentType:'image/png'});
  await testInfo.attach('studio-before-export',{path:uiPath,contentType:'image/png'});
  const make=page.getByRole('button',{name:'MP4 만들기',exact:true});await expect(make).toBeEnabled();await make.click();
  const finished=page.locator('video[aria-label="완성한 숏폼"]');
  await expect(finished).toBeVisible({timeout:65_000});
  expect(renderFailures).toEqual([]);expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({version:1,layout,motion:'still',sound:true});
  expect(bodies[0].sources.map((source:any)=>({kind:source.kind,start:source.start,duration:source.duration}))).toEqual([{kind:'image',start:0,duration:1},{kind:'video',start:0,duration:2}]);
  expect(bodies[0].overlays).toHaveLength(2);
  for(const overlay of bodies[0].overlays){
    expect(overlay).toMatch(/^data:image\/png;base64,/);
    expect(await sharp(Buffer.from(overlay.split(',')[1],'base64')).metadata()).toMatchObject({width:720,height:1280});
  }
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'영상 저장',exact:true}).click();
  const file=await download;expect(file.suggestedFilename()).toMatch(/\.mp4$/);
  const exported=testInfo.outputPath(`${layout}-mixed-shortform.mp4`);await file.saveAs(exported);
  const probe=await command('ffprobe',['-v','error','-show_streams','-show_format','-of','json',exported]);
  const metadata=JSON.parse(probe.stdout),video=metadata.streams.find((stream:any)=>stream.codec_type==='video');
  expect(video).toMatchObject({codec_name:'h264',width:720,height:1280});
  expect(metadata.streams.some((stream:any)=>stream.codec_type==='audio'&&stream.codec_name==='aac')).toBe(true);
  expect(Math.abs(Number(metadata.format.duration)-3)).toBeLessThan(.15);
  await ffmpeg(['-i',exported,'-f','null','-']);
  const photoFrame=await frameAt(exported,.5),firstMoving=await frameAt(exported,1.25),laterMoving=await frameAt(exported,2.5);
  // stats() reads input pixels; materialize the crop before measuring its channels.
  const productCrop=await sharp(photoFrame).extract({left:120,top:360,width:480,height:300}).toBuffer();
  const product=await sharp(productCrop).stats();
  expect(product.channels[0].mean).toBeGreaterThan(170);expect(product.channels[1].mean).toBeLessThan(80);expect(product.channels[2].mean).toBeLessThan(80);
  expect(meanDifference(await mediaPixels(photoFrame),await mediaPixels(firstMoving))).toBeGreaterThan(20);
  // Compare only the media area: animated titles or timers cannot masquerade as a moving source clip.
  expect(meanDifference(await mediaPixels(firstMoving),await mediaPixels(laterMoving))).toBeGreaterThan(3);
  const ctaCrop=await sharp(laterMoving).extract({left:layout==='poster'?400:60,top:1100,width:80,height:30}).toBuffer();
  const cta=await sharp(ctaCrop).stats();
  expect(cta.channels.slice(0,3).every(channel=>channel.mean<70)).toBe(true);
  await testInfo.attach('media-inspection',{contentType:'application/json',body:Buffer.from(JSON.stringify({video,duration:metadata.format.duration},null,2))});
  await page.getByRole('textbox',{name:'제목',exact:true}).fill('수정한 제목');
  await expect(finished).toHaveCount(0);await expect(page.getByRole('button',{name:'영상 저장',exact:true})).toHaveCount(0);
  await expect(make).toBeEnabled();expect(bodies).toHaveLength(1);expect(paidRequests).toEqual([]);
});

test('app routes restore the shortform draft and its media, then preselect the Instagram carousel',async({page},testInfo)=>{
  const {paidRequests}=await fixture(page,'/#shortform');
  await expectFourFields(page);await prepareMixed(page,'poster');
  await page.getByRole('button',{name:'버튼 추가',exact:true}).click();
  await page.getByRole('textbox',{name:'버튼 1 문구',exact:true}).fill('보관한 링크');
  await page.getByRole('textbox',{name:'버튼 1 연결 주소',exact:true}).fill('https://example.com/retained');
  await expect(page.getByText('입력한 구성과 자료는 이 기기에 자동 보관됩니다.',{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'릴스·숏츠 광고 만들기',exact:true})).toBeVisible();
  await expectFourFields(page);
  await expect(page.getByRole('textbox',{name:'제목',exact:true})).toHaveValue('오늘의 특별한 한 잔');
  await expect(page.getByRole('textbox',{name:'강조할 내용',exact:true})).toHaveValue('사진 속 제품 그대로\n움직임까지 생생하게');
  await expect(page.getByRole('listitem',{name:'1번 장면',exact:true})).toContainText('red-product.png');
  await expect(page.getByRole('listitem',{name:'2번 장면',exact:true})).toContainText('moving-product.mp4');
  await expect(page.getByRole('spinbutton',{name:'장면 1 길이(초)',exact:true})).toHaveValue('1');
  await expect(page.getByRole('spinbutton',{name:'장면 2 길이(초)',exact:true})).toHaveValue('2');
  await expect(page.getByRole('button',{name:'원페이지 릴스',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'그대로',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('link',{name:'보관한 링크',exact:true})).toHaveAttribute('href','https://example.com/retained');
  // Preview readiness requires the restored File objects to decode, not just their filenames to survive.
  await expect(page.getByRole('button',{name:'미리보기 재생',exact:true})).toBeEnabled();
  await expect(page.getByText('입력한 구성과 자료는 이 기기에 자동 보관됩니다.',{exact:true})).toBeVisible();
  await page.goto('/#carousel');
  await expect(page.getByRole('heading',{name:'캐러셀 이미지 만들기',exact:true})).toBeVisible();
  await expect(page.getByRole('group',{name:'이미지 형식',exact:true})).toHaveCount(0);
  await expect(page.getByRole('combobox',{name:'캐러셀 장수',exact:true})).toHaveValue('4');
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:testInfo.outputPath('carousel-dedicated-route.png')});
  expect(bodies).toHaveLength(0);expect(paidRequests).toEqual([]);
});

test('a sixty-second original and an invalid destination are rejected before rendering',async({page})=>{
  const {paidRequests}=await fixture(page);
  const original=JSON.parse((await command('ffprobe',['-v','error','-show_entries','format=duration','-of','json',sixtySeconds])).stdout);
  expect(Number(original.format.duration)).toBe(60);
  await page.getByLabel('사진·영상 첨부',{exact:true}).setInputFiles(sixtySeconds);
  await expect(page.getByRole('alert')).toContainText('1분 미만');
  await expect(page.getByRole('listitem',{name:'1번 장면',exact:true})).toHaveCount(0);
  await prepareMixed(page);
  await page.getByRole('button',{name:'버튼 추가',exact:true}).click();
  await page.getByRole('textbox',{name:'버튼 1 문구',exact:true}).fill('사이트 방문');
  const destination=page.getByRole('textbox',{name:'버튼 1 연결 주소',exact:true});
  await destination.fill('javascript:alert(1)');
  await expect(destination).toHaveAttribute('aria-invalid','true');
  await expect(page.getByRole('button',{name:'MP4 만들기',exact:true})).toBeDisabled();
  await expect(page.getByRole('link',{name:'사이트 방문',exact:true})).toHaveCount(0);
  await destination.fill('https://example.com/');
  await expect(destination).toHaveAttribute('aria-invalid','false');
  await expect(page.getByRole('button',{name:'MP4 만들기',exact:true})).toBeEnabled();
  expect(bodies).toHaveLength(0);expect(paidRequests).toEqual([]);
});

test('preview plays and pauses, while cancelling an in-flight export leaves no stale download',async({page})=>{
  const {paidRequests}=await fixture(page);await prepareMixed(page);
  const play=page.getByRole('button',{name:'미리보기 재생',exact:true}),position=page.getByRole('slider',{name:'미리보기 재생 위치',exact:true});
  await expect(play).toBeEnabled();await play.click();
  await expect.poll(async()=>Number(await position.inputValue())).toBeGreaterThan(.1);
  await page.getByRole('button',{name:'미리보기 일시정지',exact:true}).click();
  await expect(play).toBeEnabled();await page.getByRole('button',{name:'미리보기 처음으로',exact:true}).click();await expect(position).toHaveValue('0');
  let release!:()=>void,started!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;}),requested=new Promise<void>(resolve=>{started=resolve;});
  const delayed=async(route:Route)=>{started();await held;await route.abort('aborted').catch(()=>{});};
  await page.route('**/api/shortform/render',delayed);
  try{
    await page.getByRole('button',{name:'MP4 만들기',exact:true}).click();await requested;
    await page.getByRole('button',{name:'취소',exact:true}).click();
    await expect(page.getByRole('button',{name:'MP4 만들기',exact:true})).toBeEnabled();
    await expect(page.locator('video[aria-label="완성한 숏폼"]')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'영상 저장',exact:true})).toHaveCount(0);
    await page.getByRole('textbox',{name:'제목',exact:true}).fill('취소 후 다시 편집');
    await expect(page.getByRole('textbox',{name:'제목',exact:true})).toHaveValue('취소 후 다시 편집');
  }finally{release();await page.unroute('**/api/shortform/render',delayed);}
  expect(bodies).toHaveLength(0);expect(paidRequests).toEqual([]);
});

const feedStatus={generation:{enabled:true},wallet:{available:0,reserved:0,credits:{available:100}},budget:{limitMicros:0}};

test('one-page feed: AI chooses composition, real moving footage is rendered with fixed logo and copy, retry never resubmits paid motion',async({page},testInfo)=>{
 await protectedScreen(page,mockSession('feed-ai-motion'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/status',r=>r.fulfill({json:{...feedStatus,assistant:{available:true},feedMotionVideo:{available:true,credits:16},videoTrial:false}}));
 await page.route('**/api/shortform/capability',r=>r.fulfill({json:{available:true}}));
 const plans:any[]=[],submissions:any[]=[];
 let jobId='',renders=0;
 // An unfamiliar subject goes through the AI planner; familiar ones use a tested motion directly.
 const details='부드러운 필기감\n번짐 없는 잉크\n리필 가능\n1자루\n29,000원';
 await page.route('**/api/assistant',r=>{
  const b=r.request().postDataJSON();plans.push(b);
  expect(b.kind).toBe('video-prompt');expect(b.brief.field).toBe('AIADCAST_ONE_PAGE_MOTION_V1');expect(b.brief.description).toBe(details);
  expect(b.references).toHaveLength(4);expect(b.brief.highlight).toContain('Last reference is the fixed company logo');
  return r.fulfill({json:{requestId:b.requestId,shots:['연출\n[PAGE:CD:P] 세럼 용기\n제품의 실제 움직임','제형의 질감','제품 마무리'],audio:{musicMood:'Silent',narration:'번짐 없는 잉크',recommendVoice:false},photoFitsOpening:true}});
 });
 await page.route('**/api/videos',r=>{
  if(r.request().method()!=='POST')return r.fulfill({json:{videos:[]}});
  const b=r.request().postDataJSON();submissions.push(b);jobId=b.requestId;
  expect(b.purpose).toBe('feed-motion');expect(b.seconds).toBe(8);expect(b.expectedCredits).toBe(16);expect(b.ratio).toBe('9:16');expect(b.references).toHaveLength(2);
  expect(b.shots.join(' ')).not.toContain('[PAGE:');expect(b.voice).toBe(false);expect(b.music).toBe(false);
  // Simulate a lost acknowledgement. The same job is recovered by GET below.
  return r.fulfill({status:503,json:{error:{code:'API_UNAVAILABLE'}}});
 });
 await page.route('**/api/videos/*',r=>r.fulfill({json:{state:'ready'}}));
 const mockMovie=await readFile(motionClip);
 await page.route('**/api/videos/*/file',r=>{expect(r.request().url()).toContain(jobId);return r.fulfill({contentType:'video/mp4',body:mockMovie});});
 await page.route('**/api/shortform/render',async r=>{
  renders++;
  if(renders===1)return r.fulfill({status:503,json:{error:{code:'SHORTFORM_RENDER_FAILED'}}});
  const response=await r.fetch({url:bridgeOrigin+'/render',timeout:70_000});
  try{await r.fulfill({response});}finally{await response.dispose();}
 });
 await page.goto('/#feed-motion?own=1');
 await page.getByLabel('회사 로고 첨부',{exact:true}).setInputFiles(photo);
 await expect(page.locator('.fm-logo')).toContainText('red-product.png');
 await page.getByRole('textbox',{name:'제목',exact:true}).fill('손에 익는 볼펜');
 await page.getByRole('textbox',{name:'상세설명',exact:true}).fill(details);
 // 버튼은 고객이 고를 때만 들어간다.
 const closing=page.getByRole('combobox',{name:'마지막 버튼',exact:true});await expect(closing).toHaveValue('none');await closing.selectOption('buy');
 await page.getByLabel('사진·영상 첨부',{exact:true}).setInputFiles([photo,clip]);
 await expect(page.getByRole('listitem',{name:'2번 장면',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/AI 광고 만들기/})).toBeEnabled();
 await page.getByRole('button',{name:/AI 광고 만들기/}).click();
 await page.getByRole('dialog',{name:'제작 전 확인'}).getByRole('button',{name:'제작 시작',exact:true}).click();
 // Depending on transport handling, the first POST may enter GET recovery in
 // the same call, or the user may need to resume explicitly. Neither path
 // may send a second POST.
 await expect.poll(()=>submissions.length).toBe(1);
 await expect(page.getByRole('alert')).toBeVisible({timeout:30000});
 for(let i=0;i<2;i++){
  if(await page.getByRole('heading',{name:'완성된 광고 영상'}).count())break;
  // Once the paid clip is kept, only the free composition is left and needs no confirmation.
  const resume=page.getByRole('button',{name:/제작 이어서 진행|글자 다시 얹기 · 무료/});
  await expect(resume).toBeEnabled();
  const paid=/제작 이어서/.test(await resume.innerText());await resume.click();
  if(paid)await page.getByRole('dialog',{name:'제작 전 확인'}).getByRole('button',{name:'제작 시작',exact:true}).click();
  await expect.poll(async()=>await page.getByRole('heading',{name:'완성된 광고 영상'}).count()||await page.getByRole('alert').count(),{timeout:60000}).toBeGreaterThan(0);
 }
 await expect(page.getByRole('heading',{name:'완성된 광고 영상'})).toBeVisible({timeout:60000});
 expect(plans).toHaveLength(1);expect(submissions).toHaveLength(1);expect(renders).toBe(2);
 expect(bodies).toHaveLength(1);expect(bodies[0]).toMatchObject({format:'9:16',layout:'feed-full',motion:'still',sound:true});
 expect(bodies[0].cues.map((c:any)=>c.start)).toEqual([.8,1.4,2,2.6,3.4]);
 expect(bodies[0].sources.map((s:any)=>s.kind)).toEqual(['video','video']);
 // Later clips carry the finished copy; only the first one reveals it.
 expect(bodies[0].overlays[0]).not.toBe(bodies[0].overlays[1]);
 const download=page.waitForEvent('download');
 await page.locator('.fm-result').getByRole('button',{name:'저장',exact:true}).click();
 const file=await download,out=testInfo.outputPath('one-page-motion.mp4');await file.saveAs(out);
 const meta=JSON.parse((await command('ffprobe',['-v','error','-show_streams','-show_format','-of','json',out])).stdout);
 const video=meta.streams.find((v:any)=>v.codec_type==='video');
 expect(video.width).toBe(720);expect(video.height).toBe(1280);expect(video.codec_name).toBe('h264');
 expect(Math.abs(Number(meta.format.duration)-12)).toBeLessThan(.2);
 const early=await frameAt(out,.3),late=await frameAt(out,5);
 await testInfo.attach('full-page-late.png',{body:late,contentType:'image/png'});
 const moving=async(f:Buffer)=>sharp(f).extract({left:90,top:480,width:540,height:120}).removeAlpha().raw().toBuffer();
 expect(meanDifference(await moving(early),await moving(late))).toBeGreaterThan(5);
 // The white closing button is absent at the start and present at the end.
 const button=async(f:Buffer)=>(await sharp(f).extract({left:62,top:938,width:16,height:60}).greyscale().raw().toBuffer()).reduce((n,v)=>n+v,0)/960;
 expect(await button(early)).toBeLessThan(180);expect(await button(late)).toBeGreaterThan(235);

 // Copy, price and format changes reuse the paid clip: no quote, no new order.
 await page.getByRole('textbox',{name:'가격·혜택',exact:true}).fill('2자루 39,000원');
 await page.getByLabel('화면 비율',{exact:true}).selectOption('4:5');
 await expect(page.getByRole('heading',{name:'완성된 광고 영상'})).toHaveCount(0);
 await page.getByRole('button',{name:/글자 다시 얹기 · 무료/}).click();
 await expect(page.getByRole('heading',{name:'완성된 광고 영상'})).toBeVisible({timeout:60000});
 expect(submissions).toHaveLength(1);expect(plans).toHaveLength(1);
 expect(bodies).toHaveLength(2);expect(bodies[1]).toMatchObject({format:'4:5',layout:'feed-full'});
});

test('one-page feed continues with automatic composition when the text assistant is disabled',async({page})=>{
 await protectedScreen(page,mockSession('feed-disabled-planner'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/status',r=>r.fulfill({json:{...feedStatus,assistant:{available:false,reason:'ASSISTANT_DISABLED'},feedMotionVideo:{available:true,credits:16}}}));
 await page.route('**/api/shortform/capability',r=>r.fulfill({json:{available:true}}));
 let analyses=0,posts=0,id='';
 await page.route('**/api/assistant',r=>{analyses++;return r.fulfill({status:503,json:{error:{code:'ASSISTANT_DISABLED'}}});});
 await page.route('**/api/videos',r=>{
  if(r.request().method()!=='POST')return r.fulfill({json:{videos:[]}});
  posts++;const b=r.request().postDataJSON();id=b.requestId;
  expect(b.purpose).toBe('feed-motion');expect(b.expectedCredits).toBe(16);expect(b.seconds).toBe(8);expect(b.references).toHaveLength(1);
  expect(b.brief.description).toContain('30ml 29,000원');expect(b.shots.join(' ')).toContain('clear water already rippling');
  return r.fulfill({json:{id}});
 });
 await page.route('**/api/videos/*',r=>r.fulfill({json:{state:'ready'}}));
 const mockMovie=await readFile(motionClip);
 await page.route('**/api/videos/*/file',r=>{expect(r.request().url()).toContain(id);return r.fulfill({contentType:'video/mp4',body:mockMovie});});
 await page.route('**/api/shortform/render',async r=>{const response=await r.fetch({url:bridgeOrigin+'/render',timeout:70000});try{await r.fulfill({response});}finally{await response.dispose();}});
 await page.goto('/#feed-motion?own=1');
 await page.getByRole('textbox',{name:'제목',exact:true}).fill('피부에 수분을 채우는 데일리 세럼');
 await page.getByRole('textbox',{name:'상세설명',exact:true}).fill('가볍고 촉촉한 수분 세럼\n히알루론산 함유\n끈적임 없는 산뜻한 사용감\n30ml 29,000원');
 await page.getByLabel('사진·영상 첨부',{exact:true}).setInputFiles(photo);
 await expect(page.getByRole('listitem',{name:'1번 장면',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/AI 광고 만들기/})).toBeEnabled();
 await page.getByRole('button',{name:/AI 광고 만들기/}).click();
 const dialog=page.getByRole('dialog',{name:'제작 전 확인'});await expect(dialog).toContainText('투명한 물방울이 맺혀요');await expect(dialog).toContainText('16');
 expect(posts).toBe(0);
 await dialog.getByRole('button',{name:'제작 시작',exact:true}).click();
 await expect(page.getByRole('heading',{name:'완성된 광고 영상'})).toBeVisible({timeout:70000});
 expect(analyses).toBe(0);expect(posts).toBe(1);expect(bodies).toHaveLength(1);
 expect(bodies[0]).toMatchObject({format:'9:16',layout:'feed-full',motion:'still'});
 await expect(page.locator('.fm-result').getByRole('button',{name:'저장',exact:true})).toBeEnabled();
});

test('one-page feed does not offer TOPVIEW when Gemini is unavailable',async({page})=>{
 await protectedScreen(page,mockSession('feed-veo-unavailable'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/status',r=>r.fulfill({json:{...feedStatus,assistant:{available:true},feedMotionVideo:{available:false},videoTrial:true,videoDurationPrices:{10:20}}}));
 await page.route('**/api/shortform/capability',r=>r.fulfill({json:{available:true}}));
 const posts:string[]=[];
 page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/videos')posts.push(r.url());});
 await page.goto('/#feed-motion?own=1');
 await page.getByRole('textbox',{name:'제목',exact:true}).fill('세럼');
 await page.getByLabel('사진·영상 첨부',{exact:true}).setInputFiles(photo);
 await expect(page.getByRole('listitem',{name:'1번 장면',exact:true})).toBeVisible();
 await page.getByRole('button',{name:/AI 광고 만들기/}).click();
 await expect(page.getByRole('alert')).toHaveText('현재 Google 영상 제작을 사용할 수 없습니다.');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 expect(posts).toEqual([]);
});
