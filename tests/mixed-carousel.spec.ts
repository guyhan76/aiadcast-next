import {test,expect,type Page} from '@playwright/test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {carouselRecipeIds} from '../src/story-carousel';
import {renderShortform} from '../server/shortform-render.mjs';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

const command=promisify(execFile);
test.use({baseURL:'http://127.0.0.1:5180'});
test.describe.configure({mode:'default'});
test.setTimeout(90000);
let directory:string,photo:string,clip:string;
test.beforeAll(async()=>{
  directory=await mkdtemp(join(tmpdir(),'aiadcast-mixed-carousel-'));photo=join(directory,'original-product.png');clip=join(directory,'original-motion.mp4');
  await sharp({create:{width:720,height:900,channels:3,background:'#bf3022'}}).png().toFile(photo);
  await command('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=320x240:rate=24:duration=2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart',clip]);
});
test.afterAll(async()=>{await rm(directory,{recursive:true,force:true});});

async function fixture(page:Page){
  await protectedScreen(page,mockSession('mixed_carousel_test'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  // This workspace can symlink node_modules outside Vite's local allowlist.
  // Serve only the same installed Noto font bytes; application rendering stays real.
  await page.route('**/*.woff2',async route=>{
    const url=new URL(route.request().url()),name=decodeURIComponent(url.pathname.split('/').pop()??'');
    if(url.pathname.includes('/@fontsource-variable/noto-sans-kr/')&&/^noto-sans-kr-[a-z0-9-]+\.woff2$/.test(name))return route.fulfill({contentType:'font/woff2',body:await readFile(new URL('../node_modules/@fontsource-variable/noto-sans-kr/files/'+name,import.meta.url))});
    return route.fallback();
  });
  const requests:any[]=[],unexpected:string[]=[];
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(request.method()==='POST'&&path.startsWith('/api/')&&!['/api/assistant','/api/shortform/render'].includes(path))unexpected.push(path);});
  await page.route('**/api/status',route=>route.fulfill({json:{generation:{enabled:false},wallet:{available:0,reserved:0},budget:{limitMicros:0},assistant:{available:true}}}));
  await page.route('**/api/shortform/capability',route=>route.fulfill({json:{available:true}}));
  await page.route('**/api/shortform/render',async route=>{
    const body=route.request().postDataJSON();requests.push(body);
    try{const file=await renderShortform(body,{timeoutMs:60000});await route.fulfill({contentType:'video/mp4',body:file});}
    catch(error){await route.fulfill({status:422,json:{error:{code:error instanceof Error?error.message:'SHORTFORM_FAILED'}}});}
  });
  await page.goto('/tests/fixtures/mixed-carousel.html?lang=ko');
  await expect(page.getByRole('heading',{name:'사진·영상 캐러셀 만들기',exact:true})).toBeVisible();
  return {requests,unexpected};
}
async function choose(page:Page,index:number){await page.getByRole('button',{name:`${index}번 카드 선택`,exact:true}).click();}
async function fillCard(page:Page,index:number,title:string){await choose(page,index);await page.getByRole('textbox',{name:'카드 제목',exact:true}).fill(title);await page.getByRole('textbox',{name:'카드 본문',exact:true}).fill('제공한 원본과 문구');}
async function saved(page:Page){await expect(page.getByText('구성과 원본 자료를 현재 계정으로 이 기기에 보관했습니다.',{exact:true})).toBeVisible();}

test('real mixed originals produce separate 4:5 PNG and MP4, native saves stay single-file, and edits clear stale exports',async({page},testInfo)=>{
  const {requests,unexpected}=await fixture(page);
  await page.getByLabel('캐러셀 사진·영상 첨부',{exact:true}).setInputFiles([photo,clip]);
  await fillCard(page,1,'사진 카드 제목');await fillCard(page,2,'영상 카드 제목');
  await page.getByRole('button',{name:'전체 화면',exact:true}).click();
  await page.getByRole('spinbutton',{name:'길이(초)',exact:true}).fill('1');
  await expect(page.getByRole('button',{name:'전체 2장 파일 만들기',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'전체 2장 파일 만들기',exact:true}).click();
  await expect(page.getByRole('button',{name:'2번 카드 저장',exact:true})).toBeEnabled({timeout:60000});
  expect(requests).toHaveLength(1);expect(requests[0]).toMatchObject({format:'4:5',layout:'immersive',showText:true,sources:[{kind:'video',duration:1}]});
  const pngDownload=page.waitForEvent('download');await page.getByRole('button',{name:'1번 카드 저장',exact:true}).click();
  const png=await pngDownload,pngPath=testInfo.outputPath('mixed-card-01.png');expect(png.suggestedFilename()).toMatch(/-01\.png$/);await png.saveAs(pngPath);
  const pngInfo=await sharp(await readFile(pngPath)).metadata();expect(pngInfo).toMatchObject({width:720,height:900});
  const mp4Download=page.waitForEvent('download');await page.getByRole('button',{name:'2번 카드 저장',exact:true}).click();
  const mp4=await mp4Download,mp4Path=testInfo.outputPath('mixed-card-02.mp4');expect(mp4.suggestedFilename()).toMatch(/-02\.mp4$/);await mp4.saveAs(mp4Path);
  const {stdout}=await command('ffprobe',['-v','error','-show_streams','-of','json',mp4Path]);
  expect(JSON.parse(stdout).streams.find((stream:any)=>stream.codec_type==='video')).toMatchObject({width:720,height:900,codec_name:'h264',nb_frames:'24'});
  await page.evaluate(()=>{const target=window as any;target.nativeCalls=[];target.AiadcastNative={postMessage:(json:string)=>{const value=JSON.parse(json);target.nativeCalls.push({op:value.op,count:value.count,name:value.name});queueMicrotask(()=>window.dispatchEvent(new CustomEvent('aiadcast-batch-export',{detail:{id:value.id,ok:true}})));}};});
  await page.getByRole('button',{name:'1번 카드 공유',exact:true}).click();await expect(page.getByRole('button',{name:'2번 카드 공유',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'2번 카드 공유',exact:true}).click();await expect(page.getByRole('button',{name:'2번 카드 공유',exact:true})).toBeEnabled();
  const native=await page.evaluate(()=>(window as any).nativeCalls);expect(native.filter((v:any)=>v.op==='begin').map((v:any)=>v.count)).toEqual([1,1]);expect(native.filter((v:any)=>v.op==='file').map((v:any)=>v.name)).toEqual([expect.stringMatching(/\.png$/),expect.stringMatching(/\.mp4$/)]);
  await fillCard(page,1,'수정한 사진 카드');await expect(page.getByRole('button',{name:'1번 카드 저장',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'2번 카드 저장',exact:true})).toHaveCount(0);
  await saved(page);await page.reload();await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveValue('수정한 사진 카드');
  await choose(page,2);await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveValue('영상 카드 제목');await expect(page.getByText('original-motion.mp4 · MP4',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);expect(unexpected).toEqual([]);
  await page.screenshot({path:testInfo.outputPath('mixed-carousel-mobile-layout.png'),fullPage:true});
});

test('three-card AI planning is explicit, preserves media, and forwards approved scene notes to the quoted AI route',async({page})=>{
  const {unexpected}=await fixture(page);let calls=0,requested:any;
  await page.route('**/api/assistant',route=>{calls++;requested=route.request().postDataJSON();return route.fulfill({json:{requestId:requested.requestId,plan:{version:3,style:'expert',compositionPolicy:'varied',referenceRoles:requested.references.map((ref:any)=>({referenceId:ref.id,role:'subject',summary:'첨부한 원본 사진'})),continuity:'제공 정보를 순서대로 설명합니다.',cards:Array.from({length:requested.count},(_,i)=>({scene:`원본 사진의 장면 ${i+1}`,caption:`안내 제목 ${i+1}`,body:`확정 내용 ${i+1}`,purpose:i===0?'hook':i===requested.count-1?'closing':'explain',layout:i%2?'editorial':'immersive',motion:'카메라가 천천히 이동합니다.',primarySkill:carouselRecipeIds[i],accentSkills:[],composition:i===0?'hero':i===requested.count-1?'closing':'editorial',modelPolicy:'none',referenceIds:[requested.references[i%requested.references.length].id],protectedRegions:[]}))}}});});
  const second=join(directory,'second-original.png');
  await sharp({create:{width:400,height:600,channels:3,background:'#234f72'}}).png().toFile(second);
  await page.getByLabel('캐러셀 사진·영상 첨부',{exact:true}).setInputFiles([photo,second,photo]);
  await page.getByRole('textbox',{name:'상품·서비스와 전달할 내용',exact:true}).fill('상담 서비스의 실제 진행 순서와 안내 내용');
  expect(calls).toBe(0);await page.getByRole('button',{name:'AI 구성 만들기',exact:true}).click();
  await expect(page.getByRole('button',{name:'구성 적용',exact:true})).toBeVisible();expect(requested).toMatchObject({planVersion:3,count:3,style:'auto'});
  expect(requested.references).toHaveLength(2);
  expect(requested.references.map((ref:any)=>ref.id)).toEqual(await Promise.all([photo,second].map(async path=>createHash('sha256').update(await readFile(path)).digest('hex'))));
  for(const ref of requested.references)expect(ref.image).toMatch(/^data:image\/jpeg;base64,/);
  await page.getByRole('button',{name:'구성 적용',exact:true}).click();await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveValue('안내 제목 1');
  await choose(page,2);await expect(page.getByRole('textbox',{name:'카드 본문',exact:true})).toHaveValue('확정 내용 2');
  await page.getByRole('button',{name:'이 카드에 AI 움직임 만들기',exact:true}).click();
  const info=JSON.parse(await page.getByTestId('mixed-ai-request').textContent()??'{}');expect(info.kind).toBe('service');expect(info.highlights).toContain('원본 사진의 장면 2');expect(info.highlights).toContain('카메라가 천천히 이동합니다.');
  expect(calls).toBe(1);expect(unexpected).toEqual([]);
});

test('generated images remain source-only and the previous editable composition can be restored',async({page})=>{
  await fixture(page);await page.getByLabel('캐러셀 사진·영상 첨부',{exact:true}).setInputFiles([photo,clip]);
  await fillCard(page,1,'보관할 이전 제목');await saved(page);
  await page.getByLabel('완성 이미지 가져오기',{exact:true}).setInputFiles([photo,photo]);
  await expect(page.getByRole('checkbox',{name:'문구 표시',exact:true})).not.toBeChecked();await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'이 카드 PNG 만들기',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'이 카드 PNG 만들기',exact:true}).click();await expect(page.getByRole('button',{name:'1번 카드 저장',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'이전 구성 복구',exact:true})).toBeVisible();await page.getByRole('button',{name:'이전 구성 복구',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveValue('보관할 이전 제목');await choose(page,2);await expect(page.getByText('original-motion.mp4 · MP4',{exact:true})).toBeVisible();
});

test('failed AI imports offer retry and cancel, while an account switch never displays the prior account files',async({page})=>{
  await fixture(page);await page.getByLabel('캐러셀 사진·영상 첨부',{exact:true}).setInputFiles([photo,photo]);await fillCard(page,1,'첫 계정의 제목');await saved(page);
  await page.getByText('로컬 검증용 · 유료 생성 없음',{exact:true}).click();await page.getByLabel('없는 카드로 반환',{exact:true}).check();await page.getByLabel('AI 영상 돌아오기',{exact:true}).setInputFiles(clip);
  await expect(page.getByRole('alert')).toContainText('원래 카드를 찾을 수 없어요');await expect(page.getByRole('button',{name:'다시 가져오기',exact:true})).toBeVisible();await page.getByRole('button',{name:'가져오기 취소',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveValue('첫 계정의 제목');
  await page.getByRole('button',{name:'모의 계정 바꾸기',exact:true}).click();await expect(page.getByRole('textbox',{name:'카드 제목',exact:true})).toHaveValue('');await expect(page.getByText('original-product.png · PNG',{exact:true})).toHaveCount(0);
});

test('cancelling an in-flight AI plan does not apply late copy or leave inputs locked',async({page})=>{
  await fixture(page);let release:()=>void=()=>{};const pending=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/assistant',async route=>{await pending;try{await route.fulfill({status:503,json:{error:{code:'PROVIDER_INCOMPLETE_RESPONSE'}}});}catch{/* The request was cancelled by the actual UI. */}});
  await page.getByRole('textbox',{name:'상품·서비스와 전달할 내용',exact:true}).fill('제공된 상품 정보');await page.getByRole('button',{name:'AI 구성 만들기',exact:true}).click();
  await expect(page.getByRole('button',{name:'취소',exact:true})).toBeVisible();await page.getByRole('button',{name:'취소',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'상품·서비스와 전달할 내용',exact:true})).toBeEnabled();release();await expect(page.getByRole('button',{name:'구성 적용',exact:true})).toHaveCount(0);
});

test('Meta Ads Manager uses 1:1 for videos, preserving 4:5 post export and originals',async({page},testInfo)=>{
  const {requests,unexpected}=await fixture(page);
  const publishing=page.getByRole('combobox',{name:'게시 목적',exact:true});
  await expect(publishing).toHaveValue('post');
  await publishing.selectOption('ads');
  await expect(page.getByText('추천 출력 비율 4:5 · 영상 추가 시 1:1',{exact:true})).toBeVisible();
  await page.getByLabel('캐러셀 사진·영상 첨부',{exact:true}).setInputFiles([photo,clip]);
  await expect(page.getByText('추천 출력 비율 1:1',{exact:true})).toBeVisible();
  await fillCard(page,1,'정사각형 사진 광고');
  await fillCard(page,2,'정사각형 영상 광고');
  await page.getByRole('button',{name:'전체 화면',exact:true}).click();
  await page.getByRole('spinbutton',{name:'길이(초)',exact:true}).fill('1');
  await page.getByRole('button',{name:'전체 2장 파일 만들기',exact:true}).click();
  await expect(page.getByRole('button',{name:'2번 카드 저장',exact:true})).toBeEnabled({timeout:60000});
  expect(requests).toHaveLength(1);
  expect(requests[0].format).toBe('1:1');
  const pngPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'1번 카드 저장',exact:true}).click();
  const pngFile=await pngPromise;
  const pngPath=testInfo.outputPath('square-card.png');await pngFile.saveAs(pngPath);
  expect(await sharp(await readFile(pngPath)).metadata()).toMatchObject({width:720,height:720});
  const mp4Promise=page.waitForEvent('download');
  await page.getByRole('button',{name:'2번 카드 저장',exact:true}).click();
  const movie=await mp4Promise,mp4Path=testInfo.outputPath('square-card.mp4');await movie.saveAs(mp4Path);
  const probe=await command('ffprobe',['-v','error','-show_streams','-of','json',mp4Path]);
  expect(JSON.parse(probe.stdout).streams.find((stream:any)=>stream.codec_type==='video')).toMatchObject({codec_name:'h264',width:720,height:720});
  await publishing.selectOption('post');
  await expect(page.getByText('추천 출력 비율 4:5',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'1번 카드 저장',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'2번 카드 저장',exact:true})).toHaveCount(0);
  await saved(page);
  await page.reload();
  await expect(publishing).toHaveValue('post');
  await choose(page,2);
  await expect(page.getByText('original-motion.mp4 · MP4',{exact:true})).toBeVisible();
  await publishing.selectOption('ads');
  await saved(page);
  await page.reload();
  await expect(publishing).toHaveValue('ads');
  await expect(page.getByText('추천 출력 비율 1:1',{exact:true})).toBeVisible();
  expect(unexpected).toEqual([]);
});
