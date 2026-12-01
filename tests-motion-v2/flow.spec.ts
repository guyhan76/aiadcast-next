import {test,expect,type Page} from '@playwright/test';
import {mockSession,protectedScreen} from '../tests/helpers/authenticated-session';
import {createServer,type Server} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import sharp from 'sharp';
import {renderShortform} from '../server/shortform-render.mjs';

let directory:string,original:Buffer,photo:Buffer,bridge:Server,bridgeOrigin:string;
const command=promisify(execFile);
test.beforeAll(async()=>{
 directory=await mkdtemp(join(tmpdir(),'motion-v2-'));
 const path=join(directory,'motion.mp4');
 await command('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=8','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart',path]);
 original=await readFile(path);photo=await sharp({create:{width:320,height:240,channels:3,background:'#c42b21'}}).png().toBuffer();
 bridge=createServer(async(req,res)=>{
  if(req.method!=='POST'||req.url!=='/render'){res.writeHead(404);res.end();return;}
  const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort();});
  try{
   let size=0;const chunks:Buffer[]=[];for await(const c of req){size+=c.length;if(size>68*1024*1024)throw Error('REQUEST_TOO_LARGE');chunks.push(Buffer.from(c));}
   const movie=await renderShortform(JSON.parse(Buffer.concat(chunks).toString('utf8')),{signal:controller.signal});
   if(!controller.signal.aborted&&!res.destroyed){res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':movie.length});res.end(movie);}
  }catch(error){if(!res.headersSent&&!res.destroyed){res.writeHead(422,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:error instanceof Error?error.message:'SHORTFORM_FAILED'}}));}}
 });
 await new Promise<void>(resolve=>bridge.listen(0,'127.0.0.1',resolve));
 const a=bridge.address();if(!a||typeof a==='string')throw Error('BRIDGE_ADDRESS');bridgeOrigin='http://127.0.0.1:'+a.port;
});
test.afterAll(async()=>{if(bridge){bridge.closeAllConnections();await new Promise<void>(r=>bridge.close(()=>r()));}if(directory)await rm(directory,{recursive:true,force:true});});

async function fixture(page:Page,available=30,fillForm=true){
 const state={posts:0,reads:0,downloads:0,renders:0,id:'',quote:20,available,failRender:false,loseReceipt:false};
 await protectedScreen(page,mockSession('motion-v2-fixture'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,selectiveEdit:true},wallet:{available:0,reserved:0,credits:{available:state.available,reserved:0}},budget:{limitMicros:8000000},feedMotionVideo:{available:true,credits:state.quote}}}));
 await page.route('**/api/shortform/capability',r=>r.fulfill({json:{available:true}}));
 await page.route('**/api/videos',r=>{
  expect(r.request().method()).toBe('POST');state.posts++;const b=r.request().postDataJSON();state.id=b.requestId;
  expect(b).toMatchObject({purpose:'feed-motion',seconds:8,ratio:'16:9',music:false,voice:false,expectedCredits:20,promptMode:'auto'});
  expect(b.requestId).toMatch(/^[a-f0-9-]{36}$/);expect(b.references).toHaveLength(1);expect(b.shots).toHaveLength(3);
  expect(b.shots.join(' ')).toContain('Keep exact reference identity');
  if(state.loseReceipt)return r.abort('failed');
  return r.fulfill({json:{id:state.id}});
 });
 await page.route('**/api/videos/*',r=>{state.reads++;expect(r.request().method()).toBe('GET');expect(r.request().url().endsWith('/'+state.id)).toBe(true);return state.loseReceipt?r.fulfill({status:503,json:{error:{code:'API_UNAVAILABLE'}}}):r.fulfill({json:{state:'ready'}});});
 await page.route('**/api/videos/*/file',r=>{state.downloads++;expect(r.request().url()).toContain(state.id);return r.fulfill({contentType:'video/mp4',body:original});});
 await page.route('**/api/shortform/render',async r=>{
  state.renders++;const b=r.request().postDataJSON();expect(b).toMatchObject({format:'4:5',layout:'feed-center-light',motion:'still',sound:false});
  expect(b.sources).toHaveLength(1);expect(b.sources[0].kind).toBe('video');expect(b.overlays).toHaveLength(1);
  if(state.failRender)return r.fulfill({status:503,json:{error:{code:'SHORTFORM_RENDER_FAILED'}}});
  const response=await r.fetch({url:bridgeOrigin+'/render',timeout:70000});try{await r.fulfill({response});}finally{await response.dispose();}
 });
 await page.goto('/#feed-motion');
 const section=page.getByRole('region',{name:'원페이지 모션 독립 개발판'});
 await expect(section).toBeVisible();
 if(!fillForm)return {state,section};
 await section.getByLabel('제목',{exact:true}).fill('피부 수분 세럼');
 await section.getByLabel('광고 문구',{exact:true}).fill('30ml · 29,000원');
 await section.getByLabel('움직임 요청 (선택)',{exact:true}).fill('제품 형태를 유지하고 촉촉하게');
 await section.getByLabel('참조 사진 (최대 3장)',{exact:true}).setInputFiles({name:'product.png',mimeType:'image/png',buffer:photo});
 return {state,section};
}
test('quote confirmation, cancellation and insufficient credits never submit',async({page})=>{
 const {state,section}=await fixture(page);
 await section.getByRole('button',{name:'AI 광고 만들기',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'제작 전 확인'});
 await expect(dialog).toContainText('20크레딧');await expect(dialog).toContainText('30ml · 29,000원');
 await dialog.getByRole('button',{name:'취소',exact:true}).click();expect(state.posts).toBe(0);
 state.available=5;
 await section.getByRole('button',{name:'AI 광고 만들기',exact:true}).click();
 await expect(section.getByRole('alert')).toContainText('크레딧이 부족합니다');expect(state.posts).toBe(0);
});
test('changed quote requires new approval before any video request',async({page})=>{
 const {state,section}=await fixture(page);
 await section.getByRole('button',{name:'AI 광고 만들기',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'제작 전 확인'});await expect(dialog).toContainText('20크레딧');
 state.quote=24;await dialog.getByRole('button',{name:'제작 시작',exact:true}).click();
 await expect(section.getByRole('alert')).toContainText('크레딧이 변경되었습니다');expect(state.posts).toBe(0);
});
test('lost submission and failed composition resume the same request across reload',async({page},info)=>{
 const {state,section}=await fixture(page);state.loseReceipt=true;state.failRender=true;
 await section.getByRole('button',{name:'AI 광고 만들기',exact:true}).click();
 await page.getByRole('dialog',{name:'제작 전 확인'}).getByRole('button',{name:'제작 시작',exact:true}).click();
 await expect(section.getByRole('alert')).toBeVisible({timeout:30000});
 expect(state.posts).toBe(1);expect(state.renders).toBe(0);
 state.loseReceipt=false;await page.reload();
 await section.getByRole('button',{name:'기존 결과 확인',exact:true}).click();
 await expect(section.getByRole('alert')).toBeVisible({timeout:30000});
 expect(state.posts).toBe(1);expect(state.downloads).toBe(1);expect(state.renders).toBe(1);
 state.failRender=false;await page.reload();
 await section.getByRole('button',{name:'영상 다시 합성',exact:true}).click();
 await expect(section.getByRole('heading',{name:'완성 영상',exact:true})).toBeVisible({timeout:70000});
 expect(state.posts).toBe(1);expect(state.downloads).toBe(1);expect(state.renders).toBe(2);
 const video=section.locator('video');
 await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>({w:v.videoWidth,h:v.videoHeight}))).toEqual({w:720,h:900});
 expect(await video.evaluate((v:HTMLVideoElement)=>v.duration)).toBeCloseTo(8,0);
 const download=page.waitForEvent('download');await section.getByRole('button',{name:'저장',exact:true}).click();
 const path=info.outputPath('motion-v2.mp4');await (await download).saveAs(path);
 const {stdout}=await command('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path]);const meta=JSON.parse(stdout);
 expect(meta.streams.find((s:any)=>s.codec_type==='video')).toMatchObject({width:720,height:900,codec_name:'h264'});
 expect(Math.abs(Number(meta.format.duration)-8)).toBeLessThan(.25);
 await page.reload();await expect(section.getByRole('heading',{name:'완성 영상'})).toBeVisible();expect(state.posts).toBe(1);
});

test('a stale tab opens the newer completed ad when starting over',async({page,context})=>{
 const first=await fixture(page);
 const start=async()=>{
  await first.section.getByRole('button',{name:'AI 광고 만들기',exact:true}).click();
  await page.getByRole('dialog',{name:'제작 전 확인'}).getByRole('button',{name:'제작 시작',exact:true}).click();
  await expect(first.section.getByRole('heading',{name:'완성 영상',exact:true})).toBeVisible({timeout:70000});
 };
 await start();
 const other=await context.newPage();
 const stale=await fixture(other,30,false);
 await expect(stale.section.getByRole('heading',{name:'완성 영상',exact:true})).toBeVisible();
 await first.section.getByRole('button',{name:'새로 만들기',exact:true}).click();
 await first.section.getByLabel('제목',{exact:true}).fill('두 번째 수분 세럼');
 await first.section.getByLabel('참조 사진 (최대 3장)',{exact:true}).setInputFiles({name:'second.png',mimeType:'image/png',buffer:photo});
 await start();
 await stale.section.getByRole('button',{name:'새로 만들기',exact:true}).click();
 await expect(stale.section.getByRole('status')).toContainText('최신 광고를 열었습니다');
 await expect(stale.section.getByLabel('제목',{exact:true})).toHaveValue('두 번째 수분 세럼');
 await other.reload();
 await expect(stale.section.getByRole('heading',{name:'완성 영상',exact:true})).toBeVisible();
 await expect(stale.section.getByLabel('제목',{exact:true})).toHaveValue('두 번째 수분 세럼');
 expect(first.state.posts).toBe(2);
 expect(stale.state.posts).toBe(0);
 expect(stale.state.renders).toBe(0);
});
