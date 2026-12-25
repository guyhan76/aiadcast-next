import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {request as httpRequest} from 'node:http';
import sharp from 'sharp';
import {acquireShortformRender,renderShortform,shortformCapability,validateShortformRequest,SHORTFORM_REQUEST_LIMIT} from '../server/shortform-render.mjs';
import {createGenerationHttpServer} from '../server/generation-server.mjs';
import {createBetaServer} from '../server/beta-server.mjs';
import {BetaStore} from '../server/beta-store.mjs';
import {ApiFailure} from '../server/generation-service.mjs';

const exec=promisify(execFile),asData=(mime,bytes)=>`data:${mime};base64,${bytes.toString('base64')}`;
const available=(await shortformCapability()).available;
const ffmpegTest={skip:available?false:'ffmpeg / ffprobe with H264 + AAC are not installed'};
let directory,photo,overlay,clip,webm,longClip;
before(async()=>{
  directory=await mkdtemp(join(tmpdir(),'aiadcast-shortform-tests-'));
  photo=asData('image/png',await sharp({create:{width:400,height:200,channels:3,background:'#ff0000'}}).png().toBuffer());
  overlay=asData('image/png',await sharp({create:{width:720,height:1280,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer());
  if(!available)return;
  const clipPath=join(directory,'moving.mp4'),webmPath=join(directory,'moving.webm'),longPath=join(directory,'long.mp4');
  await exec('ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','testsrc2=size=160x90:rate=24:duration=2.5','-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=2.5','-c:v','libx264','-preset','ultrafast','-threads','1','-pix_fmt','yuv420p','-c:a','aac','-t','2.5',clipPath]);
  await exec('ffmpeg',['-v','error','-nostdin','-y','-i',clipPath,'-c:v','libvpx','-deadline','realtime','-threads','1','-an',webmPath]);
  await exec('ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','color=blue:s=16x16:r=1:d=60','-c:v','libx264','-preset','ultrafast','-threads','1','-t','60',longPath]);
  clip=asData('video/mp4',await readFile(clipPath));
  webm=asData('video/webm',await readFile(webmPath));
  longClip=asData('video/mp4',await readFile(longPath));
});
after(async()=>{if(directory)await rm(directory,{recursive:true,force:true});});

function body(overrides={}){return {version:1,layout:'sequence',motion:'still',sound:false,sources:[{kind:'image',dataUrl:photo,start:0,duration:1}],overlays:[overlay],...overrides};}
function videoBody(dataUrl=clip,overrides={}){return body({sources:[{kind:'video',dataUrl,start:0,duration:1}],...overrides});}
async function saved(bytes,name){const path=join(directory,name);await writeFile(path,bytes);return path;}
async function metadata(path){const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path]);return JSON.parse(stdout);}
async function frame(path,index,height=1280){const {stdout}=await exec('ffmpeg',['-v','error','-i',path,'-vf',`select=eq(n\\,${index})`,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{encoding:'buffer',maxBuffer:4*1024*1024});assert.equal(stdout.length,720*height*3);return stdout;}
const pixel=(frame,x,y)=>[...frame.subarray((y*720+x)*3,(y*720+x)*3+3)];
const isRed=rgb=>rgb[0]>210&&rgb[1]<45&&rgb[2]<45;
const isWhite=rgb=>rgb.every(value=>value>235);
function redBounds(frame,y){const xs=[];for(let x=0;x<720;x++)if(isRed(pixel(frame,x,y)))xs.push(x);return {left:xs[0],right:xs.at(-1),width:xs.length};}
async function audioSamples(path){const {stdout}=await exec('ffmpeg',['-v','error','-i',path,'-vn','-ac','1','-ar','48000','-f','f32le','pipe:1'],{encoding:'buffer',maxBuffer:4*1024*1024});return new Float32Array(stdout.buffer.slice(stdout.byteOffset,stdout.byteOffset+stdout.length));}
function energy(samples,start,end){let sum=0;for(let i=Math.round(start*48000);i<Math.round(end*48000);i++)sum+=(samples[i]??0)**2;return sum/((end-start)*48000);}

test('request limits reject untrusted URLs, paths, filters, invalid timings, layout and data type before rendering',()=>{
  assert.equal(SHORTFORM_REQUEST_LIMIT,68*1024*1024);
  const changes=[{version:2},{layout:'../poster'},{motion:'crop'},{sound:'true'},{sources:[]},{sources:Array(9).fill(body().sources[0]),overlays:Array(9).fill(overlay)},{overlays:[]},{filter:'movie=http://internal'},{sources:[{...body().sources[0],path:'/etc/passwd'}]},{sources:[{...body().sources[0],start:1}]},{sources:[{...body().sources[0],duration:.5}]},{sources:[{...body().sources[0],duration:31}]},{sources:[{...body().sources[0],duration:Infinity}]},{sources:[{...body().sources[0],dataUrl:'https://internal/image.png'}]}];
  for(const change of changes)assert.throws(()=>validateShortformRequest(body(change)),/INVALID_SHORTFORM|SHORTFORM_MEDIA_INVALID/);
  const source={...body().sources[0],duration:21};
  assert.throws(()=>validateShortformRequest(body({sources:[source,source,source],overlays:[overlay,overlay,overlay]})),/INVALID_SHORTFORM/);
  const valid=validateShortformRequest(body({sources:[{...source,duration:1.25}]}));assert.equal(valid.totalFrames,30);
});

test('feed formats and source-only mode are strict enumerated values rather than ffmpeg options',()=>{
  for(const format of ['720x900','4:5;movie=http://internal',4,null,{},['4:5']])assert.throws(()=>validateShortformRequest(body({format})),/INVALID_SHORTFORM/);
  for(const showText of ['false',0,null,{}])assert.throws(()=>validateShortformRequest(body({showText})),/INVALID_SHORTFORM/);
  assert.equal(validateShortformRequest(body()).format,'9:16');
  assert.equal(validateShortformRequest(body({format:'1:1',layout:'editorial'})).format,'1:1');
  assert.equal(validateShortformRequest(body()).showText,true);
  assert.equal(validateShortformRequest(body({format:'4:5',layout:'editorial',showText:false})).showText,false);
});

test('fractional scenes totaling 60 seconds receive exactly 1440 frames despite rounding and floating-point sums',()=>{
  const cases=[
    {durations:[7.4,7.4,7.4,7.4,7.4,7.4,7.4,8.2],expected:[178,178,178,178,177,177,177,197]},
    {durations:[1.8,1.8,1.8,1.8,1.8,1.8,21.6,27.6],expected:[43,43,43,43,43,43,519,663]},
  ];
  for(const {durations,expected} of cases){
    const input=body({sources:durations.map(duration=>({kind:'image',dataUrl:photo,start:0,duration})),overlays:durations.map(()=>overlay)});
    const valid=validateShortformRequest(input);
    assert.equal(valid.totalFrames,1440);assert.equal(valid.totalFrames/24,60);
    assert.deepEqual(valid.sources.map(source=>source.frames),expected);
    assert.deepEqual(valid.sources.map(source=>source.duration),durations);
    input.sources.at(-1).duration+=.000001;
    assert.throws(()=>validateShortformRequest(input),/INVALID_SHORTFORM/);
  }
});

test('encoded and decoded size limits and media signatures cannot be bypassed with base64 MIME labels',()=>{
  const oversized='data:image/png;base64,'+'A'.repeat(Math.ceil((20*1024*1024+1)/3)*4);
  assert.throws(()=>validateShortformRequest(body({sources:[{...body().sources[0],dataUrl:oversized}]})),/SHORTFORM_TOO_LARGE/);
  assert.throws(()=>validateShortformRequest(body({overlays:['data:image/png;base64,'+'A'.repeat(1_500_000)]})),/SHORTFORM_TOO_LARGE/);
  const padded=Buffer.alloc(15*1024*1024);Buffer.from(photo.split(',')[1],'base64').copy(padded);
  const large={kind:'image',dataUrl:asData('image/png',padded),start:0,duration:1};
  assert.throws(()=>validateShortformRequest(body({sources:[large,large,large],overlays:[overlay,overlay,overlay]})),/SHORTFORM_TOO_LARGE/);
  for(const fake of ['#EXTM3U\nhttp://127.0.0.1/secret','file:///etc/passwd','<svg/>'])assert.throws(()=>validateShortformRequest(videoBody(asData('video/mp4',Buffer.from(fake)))),/SHORTFORM_MEDIA_INVALID/);
  assert.throws(()=>validateShortformRequest(body({overlays:[photo.replace('image/png','image/svg+xml')]})),/SHORTFORM_MEDIA_INVALID/);
});

test('global lease rejects overlapping and reused requests, and releases after validation failures',async()=>{
  const lease=acquireShortformRender();
  assert.throws(()=>acquireShortformRender(),error=>error.code==='SHORTFORM_BUSY'&&error.status===429);
  await assert.rejects(renderShortform(body()),/SHORTFORM_BUSY/);
  await assert.rejects(lease.render({}),/INVALID_SHORTFORM/);
  await assert.rejects(lease.render(body()),/SHORTFORM_BUSY/);lease.release();
  const next=acquireShortformRender();next.release();next.release();
  await assert.rejects(next.render(body()),/SHORTFORM_BUSY/);
});

test('actual MP4 mixes a contained photo and moving clip with exact 24fps boundaries, silence and original audio',ffmpegTest,async()=>{
  const firstOverlay=asData('image/png',await sharp({create:{width:720,height:1280,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).composite([{input:await sharp({create:{width:720,height:80,channels:3,background:'#0044ff'}}).png().toBuffer(),top:0,left:0}]).png().toBuffer());
  const output=await renderShortform(body({sound:true,sources:[{kind:'image',dataUrl:photo,start:0,duration:1.25},{kind:'video',dataUrl:clip,start:.5,duration:1.5}],overlays:[firstOverlay,overlay]}));
  assert.ok(output.length>1000&&output.length<=32*1024*1024);
  const path=await saved(output,'mixed.mp4'),info=await metadata(path),video=info.streams.find(stream=>stream.codec_type==='video'),audio=info.streams.find(stream=>stream.codec_type==='audio');
  assert.equal(video.codec_name,'h264');assert.equal(video.width,720);assert.equal(video.height,1280);assert.equal(video.r_frame_rate,'24/1');assert.equal(Number(video.nb_frames),66);assert.equal(audio.codec_name,'aac');assert.equal(Number(audio.sample_rate),48000);assert.ok(Math.abs(Number(video.duration)-2.75)<.001);
  const lastPhoto=await frame(path,29),firstVideo=await frame(path,30),laterVideo=await frame(path,60);
  assert.ok(isRed(pixel(lastPhoto,10,380)));assert.ok(isWhite(pixel(lastPhoto,10,340)));assert.ok(isWhite(pixel(lastPhoto,10,160)));
  assert.ok(pixel(lastPhoto,20,20)[2]>200);assert.ok(isWhite(pixel(firstVideo,20,20)),'overlay changes at the exact source boundary');
  let motionDifference=0;for(let y=400;y<650;y+=10)for(let x=50;x<650;x+=10)for(let c=0;c<3;c++)motionDifference+=Math.abs(firstVideo[(y*720+x)*3+c]-laterVideo[(y*720+x)*3+c]);assert.ok(motionDifference>10_000,'actual source frames must continue moving');
  const samples=await audioSamples(path);assert.ok(energy(samples,.15,1)<.000001,'photo remains silent');assert.ok(energy(samples,1.5,2.5)>.001,'original video audio is present');
});

test('poster image zoom and pan remain wholly inside the fixed region without cropping or stretching',ffmpegTest,async()=>{
  for(const motion of ['still','zoom','pan']){
    const path=await saved(await renderShortform(body({layout:'poster',motion})),`poster-${motion}.mp4`);
    const first=await frame(path,0),last=await frame(path,23),firstBounds=redBounds(first,536),lastBounds=redBounds(last,536);
    assert.ok(firstBounds.left>=40&&lastBounds.right<680);assert.ok(isWhite(pixel(first,30,536)));assert.ok(isWhite(pixel(last,690,536)));
    if(motion==='still'){assert.ok(Math.abs(firstBounds.width-640)<=2);assert.deepEqual(firstBounds,lastBounds);}
    if(motion==='zoom'){assert.ok(lastBounds.width>firstBounds.width+40);assert.ok(Math.abs(lastBounds.width-640)<=2);}
    if(motion==='pan'){assert.ok(lastBounds.left>firstBounds.left+50);assert.ok(Math.abs(lastBounds.width-firstBounds.width)<=2);}
  }
});

test('4:5 editorial MP4 preserves fixed approved lettering while the right-hand video moves',ffmpegTest,async()=>{
  const fixedCopy=asData('image/png',await sharp(Buffer.from('<svg width="720" height="900" xmlns="http://www.w3.org/2000/svg"><rect width="336" height="900" fill="white"/><text x="32" y="120" font-size="28" fill="black">Approved headline</text><text x="32" y="176" font-size="22" fill="black">Exact source product</text><rect x="32" y="220" width="240" height="12" fill="#0044ff"/></svg>')).png().toBuffer());
  const path=await saved(await renderShortform(videoBody(clip,{format:'4:5',layout:'editorial',sources:[{kind:'video',dataUrl:clip,start:0,duration:2}],overlays:[fixedCopy]})),'feed-editorial.mp4');
  const info=await metadata(path),video=info.streams.find(stream=>stream.codec_type==='video');
  assert.equal(video.width,720);assert.equal(video.height,900);assert.equal(video.codec_name,'h264');assert.equal(video.r_frame_rate,'24/1');assert.equal(Number(video.nb_frames),48);
  const first=await frame(path,0,900),last=await frame(path,36,900);
  let lettering=0,difference=0,samples=0,motion=0;
  for(let y=75;y<235;y++)for(let x=24;x<320;x++){
    if(pixel(first,x,y).every(value=>value<80))lettering++;
    for(let c=0;c<3;c++){difference+=Math.abs(first[(y*720+x)*3+c]-last[(y*720+x)*3+c]);samples++;}
  }
  assert.ok(lettering>400,'the approved copy must actually appear in the encoded frames');
  assert.ok(difference/samples<1,'fixed copy must not travel with the video');
  for(let y=365;y<535;y+=8)for(let x=350;x<710;x+=8)for(let c=0;c<3;c++)motion+=Math.abs(first[(y*720+x)*3+c]-last[(y*720+x)*3+c]);
  assert.ok(motion>10000,'the right-hand clip must contain real motion');
  assert.ok(isWhite(pixel(first,330,450)),'the video must remain inside its shared layout region');
  assert.ok(isWhite(pixel(first,500,280)),'a wide source must be contained rather than cropped to fill the tall region');
});

test('4:5 immersive and source-only cards preserve the whole product and suppress baked duplicate copy',ffmpegTest,async()=>{
  const empty=asData('image/png',await sharp({create:{width:720,height:900,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer());
  const opaqueCopy=asData('image/png',await sharp({create:{width:720,height:900,channels:4,background:'#0044ff'}}).png().toBuffer());
  const immersive=await saved(await renderShortform(body({format:'4:5',layout:'immersive',overlays:[empty]})),'feed-immersive.mp4');
  const a=await frame(immersive,0,900);
  assert.ok(pixel(a,20,20).every(value=>value<35));
  assert.ok(isRed(pixel(a,5,450))&&isRed(pixel(a,714,450)),'both horizontal edges of the source remain visible');
  assert.ok(pixel(a,360,250).every(value=>value<35));
  const original=await saved(await renderShortform(body({format:'4:5',layout:'editorial',showText:false,overlays:[opaqueCopy]})),'feed-source-only.mp4');
  const b=await frame(original,0,900);
  assert.ok(isWhite(pixel(b,20,20)),'source-only export must ignore lettering overlays even when one was supplied');
  assert.ok(isRed(pixel(b,5,450))&&isRed(pixel(b,714,450)),'source-only export uses the entire canvas, including the usual text column');
  await assert.rejects(renderShortform(body({format:'4:5',layout:'editorial'})),/SHORTFORM_MEDIA_INVALID/,'a legacy 1280-high overlay cannot be silently stretched onto a 900-high card');
});

test('muted original video and videos without audio both produce valid silent AAC tracks',ffmpegTest,async()=>{
  for(const [dataUrl,sound] of [[clip,false],[webm,true]]){
    const path=await saved(await renderShortform(videoBody(dataUrl,{sound})),`silent-${sound}.mp4`);
    assert.equal((await metadata(path)).streams.find(stream=>stream.codec_type==='audio').codec_name,'aac');
    assert.ok(energy(await audioSamples(path),.1,.9)<.000001);
  }
});

test('actual container duration, trim range, PNG overlay dimensions and image bomb bounds are enforced',ffmpegTest,async()=>{
  await assert.rejects(renderShortform(videoBody(longClip)),/SHORTFORM_MEDIA_INVALID/);
  await assert.rejects(renderShortform(videoBody(clip,{sources:[{kind:'video',dataUrl:clip,start:1.6,duration:1}]})),/SHORTFORM_MEDIA_INVALID/);
  await assert.rejects(renderShortform(body({overlays:[photo]})),/SHORTFORM_MEDIA_INVALID/);
  const huge=asData('image/png',await sharp({create:{width:8193,height:1,channels:3,background:'red'}}).png().toBuffer());
  await assert.rejects(renderShortform(body({sources:[{kind:'image',dataUrl:huge,start:0,duration:1}]})),/SHORTFORM_MEDIA_INVALID/);
  // Reject a playlist even if its bytes and MIME are disguised as an MP4.
  const disguised=Buffer.concat([Buffer.from([0,0,0,12]),Buffer.from('ftypisom\n#EXTM3U\nhttp://127.0.0.1/secret')]);
  await assert.rejects(renderShortform(videoBody(asData('video/mp4',disguised))),/SHORTFORM_MEDIA_INVALID/);
});

test('cancel and timeout terminate running work, remove temporary originals, and release the global slot',ffmpegTest,async()=>{
  const tempRoot=await mkdtemp(join(directory,'cleanup-'));
  const controller=new AbortController();
  const pending=renderShortform(body({motion:'zoom',sources:[{kind:'image',dataUrl:photo,start:0,duration:30}]}),{signal:controller.signal,tempRoot});
  setTimeout(()=>controller.abort(),150);
  await assert.rejects(pending,error=>error.code==='SHORTFORM_ABORTED');assert.deepEqual(await readdir(tempRoot),[]);
  await assert.rejects(renderShortform(body(),{timeoutMs:1,tempRoot}),error=>error.code==='SHORTFORM_TIMEOUT');assert.deepEqual(await readdir(tempRoot),[]);
  const lease=acquireShortformRender();lease.release();
});

const post=(value,headers={})=>({method:'POST',headers:{'Content-Type':'application/json','X-Aiadcast-Client':'local-studio',...headers},body:JSON.stringify(value)});
const startServer=async server=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return `http://127.0.0.1:${server.address().port}`;};
async function rawRequest(base,headers){return await new Promise((resolve,reject)=>{const req=httpRequest(base+'/api/shortform/render',{method:'POST',headers},res=>{const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks))});req.destroy();});});req.on('error',reject);req.flushHeaders();});}

test('development HTTP keeps origin/client guards and refuses busy or oversized requests before reading the body',async t=>{
  const service=new Proxy({}, {get(){throw Error('Free shortform must not touch generation or billing');}});
  const server=createGenerationHttpServer({service,nodeEnvironment:'test'}),base=await startServer(server);t.after(()=>new Promise(resolve=>server.close(resolve)));
  assert.equal((await fetch(base+'/api/shortform/capability',{headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await fetch(base+'/api/shortform/render',{method:'POST'})).status,403);
  assert.deepEqual(await (await fetch(base+'/api/shortform/capability')).json(),available?{available:true}:{available:false,reason:'SHORTFORM_UNAVAILABLE'});
  const lease=acquireShortformRender();
  try{const result=await rawRequest(base,{'Content-Type':'application/json','X-Aiadcast-Client':'local-studio','Content-Length':10000});assert.equal(result.status,429);assert.equal(result.body.error.code,'SHORTFORM_BUSY');}finally{lease.release();}
  const oversized=await rawRequest(base,{'Content-Type':'application/json','X-Aiadcast-Client':'local-studio','Content-Length':SHORTFORM_REQUEST_LIMIT+1});assert.equal(oversized.status,413);assert.equal(oversized.body.error.code,'REQUEST_TOO_LARGE');
  const invalid=await fetch(base+'/api/shortform/render',post({}));assert.equal(invalid.status,400);assert.equal((await invalid.json()).error.code,'INVALID_SHORTFORM');
});

test('disconnecting the HTTP client cancels ffmpeg and frees admission for the next request',ffmpegTest,async t=>{
  const server=createGenerationHttpServer({service:{},nodeEnvironment:'test'}),base=await startServer(server);t.after(()=>new Promise(resolve=>server.close(resolve)));
  const controller=new AbortController();
  const request=fetch(base+'/api/shortform/render',{...post(body({motion:'zoom',sources:[{kind:'image',dataUrl:photo,start:0,duration:30}]})),signal:controller.signal});
  setTimeout(()=>controller.abort(),150);await assert.rejects(request,error=>error.name==='AbortError');
  let released=false;
  for(let attempt=0;attempt<20;attempt++){
    await new Promise(resolve=>setTimeout(resolve,50));
    try{const lease=acquireShortformRender();lease.release();released=true;break;}catch(error){assert.equal(error.code,'SHORTFORM_BUSY');}
  }
  assert.ok(released,'request disconnect must release the global renderer slot promptly');
});

test('beta HTTP applies authentication, origin and membership before free binary export without a wallet or provider',ffmpegTest,async t=>{
  const storeDirectory=await mkdtemp(join(directory,'beta-')),store=new BetaStore(storeDirectory,{monthlyBudgetMicros:0});
  let serviceCalls=0,entries=0,releases=0,blocked=false;
  store.membership={async enter(){entries++;if(blocked)throw new ApiFailure('MEMBERSHIP_BLOCKED',403);return ()=>{releases++;};}};
  const app=createBetaServer({store,publicUrl:'https://studio.example',serviceFactory(){serviceCalls++;throw Error('Billing or provider must not be initialized');}});
  const base=await startServer(app.server);t.after(async()=>{await app.close();store.close();});
  const session=store.login(store.provision({label:'Shortform',budgetMicros:0,credits:0}).invite),headers={Origin:'https://studio.example',Authorization:'Bearer '+session.token};
  assert.equal((await fetch(base+'/api/shortform/capability')).status,401);
  assert.equal((await fetch(base+'/api/shortform/render',post({},headers))).status,400);
  assert.equal((await fetch(base+'/api/shortform/render',post({}, {...headers,Origin:'https://evil.example'}))).status,403);
  blocked=true;assert.equal((await fetch(base+'/api/shortform/render',post(body(),headers))).status,403);blocked=false;
  const response=await fetch(base+'/api/shortform/render',post(body(),headers));assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'video/mp4');assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('Access-Control-Allow-Origin'),'https://studio.example');
  const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.toString('ascii',4,8),'ftyp');assert.equal(serviceCalls,0);assert.equal(releases,entries-1,'every granted membership lease is released');
});

test('timed copy is accepted only on the full-page layout with bounded positions and starts',()=>{
  const cue={dataUrl:photo,x:0,y:0,start:1},full={layout:'feed-full',format:'9:16',sources:[{kind:'video',dataUrl:asData('video/mp4',Buffer.from([0,0,0,24,102,116,121,112,105,115,111,109])),start:0,duration:1}]};
  assert.equal(validateShortformRequest(body({...full,cues:[cue]})).cues.length,1);
  assert.deepEqual(validateShortformRequest(body(full)).cues,[]);
  assert.throws(()=>validateShortformRequest(body({cues:[cue]})),/INVALID_SHORTFORM/);
  assert.throws(()=>validateShortformRequest(body({...full,format:'1:1'})),/INVALID_SHORTFORM/);
  for(const change of [{x:-1},{x:720},{y:1280},{x:1.5},{start:7},{start:-1},{start:'0'},{path:'/etc/passwd'}])assert.throws(()=>validateShortformRequest(body({...full,cues:[{...cue,...change}]})),/INVALID_SHORTFORM/);
  assert.throws(()=>validateShortformRequest(body({...full,cues:Array(6).fill(cue)})),/INVALID_SHORTFORM/);
});

test('full-page render fills the frame, brings copy in at its start time and shows it at once on later clips',ffmpegTest,async()=>{
  const cue=asData('image/png',await sharp({create:{width:200,height:100,channels:3,background:'#ff0000'}}).png().toBuffer());
  const done=asData('image/png',await sharp({create:{width:720,height:1280,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).composite([{input:Buffer.from(cue.split(',')[1],'base64'),left:60,top:900}]).png().toBuffer());
  const source={kind:'video',dataUrl:clip,start:0,duration:2};
  const path=await saved(await renderShortform(body({layout:'feed-full',format:'9:16',sources:[source,source],overlays:[overlay,done],cues:[{dataUrl:cue,x:60,y:900,start:1}]})),'full-page.mp4');
  const meta=await metadata(path),video=meta.streams.find(s=>s.codec_type==='video');
  assert.equal(video.width,720);assert.equal(video.height,1280);assert.equal(Number(video.nb_frames),96);
  assert.equal(isRed(pixel(await frame(path,12),150,950)),false);
  assert.equal(isRed(pixel(await frame(path,40),150,950)),true);
  assert.equal(isRed(pixel(await frame(path,50),150,950)),true);
  // The wide clip is kept whole in the middle; its blurred copy, not a black bar, covers the rest.
  const first=await frame(path,4);let bright=0;for(let x=0;x<720;x+=20)if(pixel(first,x,60).some(v=>v>40))bright++;
  assert.ok(bright>18);
  await assert.rejects(renderShortform(body({layout:'feed-full',format:'4:5',sources:[source],overlays:[asData('image/png',await sharp({create:{width:720,height:900,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer())],cues:[{dataUrl:cue,x:60,y:850,start:1}]})),/SHORTFORM_MEDIA_INVALID/);
});
