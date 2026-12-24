import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import sharp from 'sharp';
import {shortformFrameCounts} from '../src/shortform-timing.ts';
import {feedLayoutFormat,shortformLayouts,shortformFormats,shortformOutputSize,shortformMediaRect,shortformBackground} from '../src/shortform.ts';

// These routes only compose uploaded originals. They never call an AI provider,
// fetch a URL, or initialize a generation service / credit wallet.
export const SHORTFORM_REQUEST_LIMIT=68*1024*1024;
const MiB=1024*1024, FPS=24, SAMPLE_RATE=48000;
const MAX_OUTPUT=32*MiB, DEFAULT_TIMEOUT=180_000;
const IMAGE_MIMES=new Set(['image/png','image/jpeg','image/webp']);
const VIDEO_MIMES=new Set(['video/mp4','video/quicktime','video/webm']);
const VIDEO_CODECS=new Set(['h264','hevc','vp8','vp9','av1','mpeg4']);
const CONTAINERS=new Set(['mov','mp4','m4a','3gp','3g2','mj2','matroska','webm']);

export class ShortformFailure extends Error {
  constructor(code,status=400){super(code);this.name='ShortformFailure';this.code=code;this.status=status;}
}
const fail=(code,status)=>{throw new ShortformFailure(code,status);};
const invalid=()=>fail('INVALID_SHORTFORM',400);
const mediaInvalid=()=>fail('SHORTFORM_MEDIA_INVALID',400);
const ownObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const keysWithin=(value,keys)=>ownObject(value)&&Object.keys(value).every(key=>keys.includes(key));

function check(context){
  if(context.signal?.aborted)fail('SHORTFORM_ABORTED',499);
  if(Date.now()>=context.deadline)fail('SHORTFORM_TIMEOUT',504);
}

// stdout/stderr and elapsed time are bounded even for malformed containers.
// No shell, user-provided option, URL, pathname, or filter reaches a subprocess.
function command(executable,args,{signal,timeoutMs=10_000,maxOutput=64*1024}={}){
  if(signal?.aborted)return Promise.reject(new ShortformFailure('SHORTFORM_ABORTED',499));
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true});
    const chunks=[];let outputSize=0,errorSize=0,failure;
    const stop=error=>{failure??=error;child.kill('SIGKILL');};
    const abort=()=>stop(new ShortformFailure('SHORTFORM_ABORTED',499));
    const timer=setTimeout(()=>stop(new ShortformFailure('SHORTFORM_TIMEOUT',504)),Math.max(1,timeoutMs));
    timer.unref?.();signal?.addEventListener('abort',abort,{once:true});
    child.stdout.on('data',chunk=>{
      outputSize+=chunk.length;
      if(outputSize>maxOutput)stop(new ShortformFailure('SHORTFORM_MEDIA_INVALID',400));
      else chunks.push(chunk);
    });
    child.stderr.on('data',chunk=>{errorSize+=chunk.length;if(errorSize>64*1024)stop(new ShortformFailure('SHORTFORM_MEDIA_INVALID',400));});
    child.on('error',()=>{failure??=new ShortformFailure('SHORTFORM_UNAVAILABLE',503);});
    child.on('close',code=>{
      clearTimeout(timer);signal?.removeEventListener('abort',abort);
      if(failure)reject(failure);
      else if(code!==0)reject(new ShortformFailure('SHORTFORM_MEDIA_INVALID',400));
      else resolve(Buffer.concat(chunks));
    });
  });
}

let capabilityPromise;
export async function shortformCapability(){
  capabilityPromise??=Promise.all([
    command('ffmpeg',['-hide_banner','-encoders'],{maxOutput:256*1024}),
    command('ffprobe',['-version'],{maxOutput:16*1024}),
  ]).then(([encoders])=>{
    const text=encoders.toString('utf8');
    return /\blibx264\b/.test(text)&&/\baac\b/.test(text)
      ? {available:true} : {available:false,reason:'SHORTFORM_UNAVAILABLE'};
  },()=>({available:false,reason:'SHORTFORM_UNAVAILABLE'}));
  return capabilityPromise;
}

function dataBytes(value,allowed,max){
  if(typeof value!=='string')mediaInvalid();
  if(value.length>Math.ceil(max/3)*4+100)fail('SHORTFORM_TOO_LARGE',413);
  const match=/^data:([a-z0-9/+.-]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(value);
  if(!match||!allowed.has(match[1])||match[2].length===0||match[2].length%4!==0)mediaInvalid();
  const bytes=Buffer.from(match[2],'base64');
  if(bytes.length>max)fail('SHORTFORM_TOO_LARGE',413);
  if(bytes.toString('base64')!==match[2])mediaInvalid();
  return {bytes,mime:match[1]};
}

function imageKind(bytes){
  if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpeg';
  if(bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'webp';
  mediaInvalid();
}

function videoDemuxer(bytes,mime){
  if(bytes.length>=12&&bytes.toString('ascii',4,8)==='ftyp'&&mime!=='video/webm')return 'mov';
  if(bytes.length>=4&&bytes.subarray(0,4).equals(Buffer.from([26,69,223,163]))&&mime==='video/webm')return 'matroska';
  mediaInvalid();
}

export function validateShortformRequest(body){
  if(!keysWithin(body,['version','layout','motion','sound','sources','overlays','format','showText','cues'])||body.version!==1||!shortformLayouts.includes(body.layout)||!['still','zoom','pan'].includes(body.motion)||typeof body.sound!=='boolean'||
    (body.format!==undefined&&!shortformFormats.includes(body.format))||(body.showText!==undefined&&typeof body.showText!=='boolean'))invalid();
  if(!Array.isArray(body.sources)||body.sources.length<1||body.sources.length>8||!Array.isArray(body.overlays)||body.overlays.length!==body.sources.length)invalid();
  if(body.cues!==undefined&&(body.layout!=='feed-full'||!Array.isArray(body.cues)||body.cues.length>5))invalid();
  if(body.layout.startsWith('feed-')&&(!feedLayoutFormat(body.layout,body.format)||body.motion!=='still'||body.showText===false||body.sources.some(s=>s?.kind!=='video')))invalid();
  let totalBytes=0,totalDuration=0;
  const validatedSources=body.sources.map(source=>{
    if(!keysWithin(source,['kind','dataUrl','start','duration'])||!['image','video'].includes(source.kind)||!Number.isFinite(source.start)||source.start<0||!Number.isFinite(source.duration)||source.duration<1||source.duration>30)invalid();
    if(source.kind==='image'&&source.start!==0)invalid();
    if(source.kind==='video'&&(source.start>=60||source.start+source.duration>60.05))invalid();
    totalDuration+=source.duration;
    const decoded=dataBytes(source.dataUrl,source.kind==='image'?IMAGE_MIMES:VIDEO_MIMES,20*MiB);
    totalBytes+=decoded.bytes.length;
    if(totalBytes>40*MiB)fail('SHORTFORM_TOO_LARGE',413);
    const encoding=source.kind==='image'?imageKind(decoded.bytes):videoDemuxer(decoded.bytes,decoded.mime);
    return {kind:source.kind,start:source.start,duration:source.duration,...decoded,encoding};
  });
  if(totalDuration>60+1e-8)invalid();
  const frameCounts=shortformFrameCounts(validatedSources.map(source=>source.duration));
  const totalFrames=frameCounts.reduce((sum,frames)=>sum+frames,0);
  if(totalFrames>FPS*60)invalid();
  const sources=validatedSources.map((source,index)=>({...source,frames:frameCounts[index]}));
  let overlayBytes=0;
  const overlays=body.overlays.map(value=>{
    const {bytes}=dataBytes(value,new Set(['image/png']),MiB);
    overlayBytes+=bytes.length;
    if(overlayBytes>8*MiB)fail('SHORTFORM_TOO_LARGE',413);
    if(imageKind(bytes)!=='png')mediaInvalid();
    return bytes;
  });
  // Copy that appears over time, already drawn and cropped by the app. Only positions and start times are accepted.
  const cues=(body.cues??[]).map(cue=>{
    if(!keysWithin(cue,['dataUrl','x','y','start'])||!Number.isInteger(cue.x)||!Number.isInteger(cue.y)||cue.x<0||cue.y<0||cue.x>=720||cue.y>=1280||!Number.isFinite(cue.start)||cue.start<0||cue.start>6)invalid();
    const {bytes}=dataBytes(cue.dataUrl,new Set(['image/png']),MiB);
    overlayBytes+=bytes.length;
    if(overlayBytes>8*MiB)fail('SHORTFORM_TOO_LARGE',413);
    if(imageKind(bytes)!=='png')mediaInvalid();
    return {bytes,x:cue.x,y:cue.y,start:cue.start};
  });
  return {cues,layout:body.layout,format:body.format??'9:16',showText:body.showText!==false,motion:body.motion,sound:body.sound,sources,overlays,totalFrames};
}

function mediaRegion(plan){
  const box=shortformMediaRect(plan.layout,plan.format,plan.showText);
  return {x:box.x,y:box.y,w:box.width,h:box.height};
}

async function probe(path,context,demuxer){
  check(context);
  const args=['-v','error','-max_alloc','67108864','-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm','-probesize','5242880','-analyzeduration','3000000'];
  if(demuxer)args.push('-f',demuxer);
  if(demuxer==='mov')args.push('-enable_drefs','0','-use_absolute_path','0');
  args.push('-show_entries','format=format_name,duration:stream=index,codec_type,codec_name,width,height,duration,sample_aspect_ratio,nb_frames,r_frame_rate,sample_rate,channels:stream_disposition=attached_pic:stream_side_data=rotation','-of','json',path);
  const result=await command('ffprobe',args,{signal:context.signal,timeoutMs:Math.min(10_000,context.deadline-Date.now()),maxOutput:32*1024});
  try{return JSON.parse(result.toString('utf8'));}catch{mediaInvalid();}
}

function dimensionsAllowed(width,height){return Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width<=8192&&height<=8192&&width*height<=30_000_000;}

async function prepareCue(cue,path,size,context){
  check(context);
  try{
    const image=sharp(cue.bytes,{limitInputPixels:1_000_000,animated:false,failOn:'error'}),metadata=await image.metadata();
    if(metadata.format!=='png'||cue.x+metadata.width>size.width||cue.y+metadata.height>size.height)mediaInvalid();
    await image.png().toFile(path);
  }catch(error){if(error instanceof ShortformFailure)throw error;mediaInvalid();}
  check(context);
}

async function prepareImage(bytes,path,region,context,overlaySize){
  check(context);
  try{
    const source=sharp(bytes,{limitInputPixels:30_000_000,animated:false,failOn:'error'});
    const metadata=await source.metadata();
    if(!['png','jpeg','webp'].includes(metadata.format)||!dimensionsAllowed(metadata.width,metadata.height)||(metadata.pages??1)!==1)mediaInvalid();
    if(overlaySize&&(metadata.format!=='png'||metadata.width!==overlaySize.width||metadata.height!==overlaySize.height))mediaInvalid();
    // Rotate from EXIF and fit once before ffmpeg to bound decoder memory. This
    // preserves the whole photographed product, including transparent margins.
    let pipeline=source.rotate();
    if(!overlaySize)pipeline=pipeline.resize({width:region.w,height:region.h,fit:'inside',withoutEnlargement:false});
    await pipeline.png().toFile(path);
  }catch(error){if(error instanceof ShortformFailure)throw error;mediaInvalid();}
  check(context);
}

async function prepareSources(plan,directory,context){
  const region=mediaRegion(plan),size=shortformOutputSize(plan.format),prepared=[];
  for(let index=0;index<plan.sources.length;index++){
    check(context);
    const source=plan.sources[index],path=join(directory,`source-${index}.${source.kind==='image'?'png':source.encoding==='mov'?'mp4':'webm'}`),overlayPath=join(directory,`overlay-${index}.png`);
    let videoIndex=0,audioIndex,aspect;
    if(source.kind==='image')await prepareImage(source.bytes,path,region,context);
    else{
      await writeFile(path,source.bytes,{flag:'wx'});
      const metadata=await probe(path,context,source.encoding);
      if(!metadata.format?.format_name?.split(',').every(name=>CONTAINERS.has(name)))mediaInvalid();
      const streams=metadata.streams??[],videos=streams.filter(stream=>stream.codec_type==='video'&&!stream.disposition?.attached_pic);
      if(videos.length!==1||!VIDEO_CODECS.has(videos[0].codec_name)||!dimensionsAllowed(videos[0].width,videos[0].height))mediaInvalid();
      const duration=Number(videos[0].duration??metadata.format.duration);
      const containerDuration=Number(metadata.format.duration);
      if(!Number.isFinite(duration)||duration<=0||duration>=60||!Number.isFinite(containerDuration)||containerDuration>=60||source.start+source.duration>duration+0.05)mediaInvalid();
      videoIndex=videos[0].index;
      const [sarW,sarH]=String(videos[0].sample_aspect_ratio??'').split(':').map(Number),turned=Math.abs(Number(videos[0].side_data_list?.find(item=>item.rotation!==undefined)?.rotation??0))%180===90;
      aspect=videos[0].width/videos[0].height*(sarW>0&&sarH>0?sarW/sarH:1);
      if(turned)aspect=1/aspect;
      audioIndex=streams.find(stream=>stream.codec_type==='audio')?.index;
    }
    await prepareImage(plan.overlays[index],overlayPath,region,context,size);
    // The timed copy plays once, on the first clip. Later clips carry the finished copy in their overlay.
    const cues=[];
    for(const [n,cue] of (index===0?plan.cues:[]).entries()){
      const cuePath=join(directory,`cue-${n}.png`);await prepareCue(cue,cuePath,size,context);
      cues.push({path:cuePath,x:cue.x,y:cue.y,start:cue.start});
    }
    prepared.push({...source,bytes:undefined,path,overlayPath,videoIndex,audioIndex,aspect,cues});
  }
  return prepared;
}

const inputGuards=['-protocol_whitelist','file,pipe','-threads','2'];
// 한 화면 전체 영상은 어두운 그라데이션과 작은 글자가 뭉개지지 않게 화질을 높인다. 60초여도 32MB 안에 든다.
const encodingArgs=plan=>['-c:v','libx264','-preset','veryfast',...(plan.layout==='feed-full'?['-crf','17','-maxrate','4000k','-bufsize','8000k']:['-crf','21','-maxrate','2500k','-bufsize','5000k']),'-pix_fmt','yuv420p','-r',String(FPS),'-threads','2','-c:a','aac','-b:a','128k','-ar',String(SAMPLE_RATE),'-ac','2','-map_metadata','-1','-map_chapters','-1','-movflags','+faststart'];

// Full-page motion ads fill the frame. A clip whose shape is far from the page is shown whole over a
// blurred copy of itself, so an uploaded wide video never loses the product at its edges.
function fullPageGraph(source,plan,{width,height},frames){
  const page=width/height,kept=Math.min(source.aspect/page,page/source.aspect),sar='if(gt(sar,0),sar,1)';
  const scale=(w,h,pick,round)=>{const f=`${pick}(${w}/(iw*${sar}),${h}/ih)`;return `scale=w='max(2,${round}(iw*${sar}*${f}/2)*2)':h='max(2,${round}(ih*${f}/2)*2)',setsar=1`;};
  const trim=`[0:${source.videoIndex}]setpts=PTS-STARTPTS,fps=${FPS},tpad=stop_mode=clone:stop_duration=0.05,trim=end_frame=${frames},setpts=N/(${FPS}*TB)`;
  const graph=kept>=0.6
    ? [`${trim},${scale(width,height,'max','ceil')},crop=${width}:${height}[scene]`]
    : [`${trim},split[back][front]`,`[back]${scale(width/4,height/4,'max','ceil')},crop=${width/4}:${height/4},boxblur=8:2,scale=${width}:${height},setsar=1[blur]`,
      `[front]${scale(width,height,'min','trunc')}[whole]`,'[blur][whole]overlay=(W-w)/2:(H-h)/2:shortest=1[scene]'];
  graph.push('[1:v:0]format=rgba[copy]','[scene][copy]overlay=0:0:shortest=1:format=auto[page0]');
  source.cues.forEach((cue,n)=>{
    graph.push(`[${n+2}:v:0]format=rgba,fade=t=in:st=${cue.start}:d=0.3:alpha=1[cue${n}]`,
      `[page${n}][cue${n}]overlay=x=${cue.x}:y='${cue.y}+20*max(0,1-(t-${cue.start})/0.3)':enable='gte(t,${cue.start})':shortest=1:format=auto[page${n+1}]`);
  });
  graph.push(`[page${source.cues.length}]format=yuv420p[video]`,audioGraph(source,plan,frames));
  return graph.join(';');
}

function audioGraph(source,plan,frames){
  const samples=frames*(SAMPLE_RATE/FPS);
  return plan.sound&&source.audioIndex!==undefined
    ? `[0:${source.audioIndex}]aresample=${SAMPLE_RATE}:async=1:first_pts=0,apad=whole_len=${samples},atrim=end_sample=${samples},asetpts=N/SR/TB,aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}:channel_layouts=stereo[audio]`
    : `anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=end_sample=${samples},asetpts=N/SR/TB[audio]`;
}

function segmentGraph(source,plan){
  const region=mediaRegion(plan),size=shortformOutputSize(plan.format),frames=source.frames,duration=frames/FPS;
  const photo=source.kind==='image',pan=photo&&plan.motion==='pan',zoom=photo&&plan.motion==='zoom';
  const motionScale=zoom?`(0.92+0.08*min(n/${frames-1},1))`:pan?'0.9':'1';
  const aspect='if(gt(sar,0),sar,1)';
  const fit=`min(${region.w}/(iw*${aspect}),${region.h}/ih)*${motionScale}`;
  const scale=`scale=w='max(2,trunc(iw*${aspect}*(${fit})/2)*2)':h='max(2,trunc(ih*(${fit})/2)*2)':eval=frame,setsar=1`;
  const x=pan?`${region.x}+(${region.w}-overlay_w)*min(max(n-1,0)/${frames-1},1)`:`${region.x}+(${region.w}-overlay_w)/2`;
  const y=`${region.y}+(${region.h}-overlay_h)/2`;
  if(plan.layout==='feed-full')return fullPageGraph(source,plan,size,frames);
  const graph=[
    `color=c=${shortformBackground(plan.layout,plan.showText).replace('#','0x')}:s=${size.width}x${size.height}:r=${FPS}:d=${duration}[base]`,
    `[0:${source.videoIndex}]setpts=PTS-STARTPTS,fps=${FPS},tpad=stop_mode=clone:stop_duration=0.05,trim=end_frame=${frames},setpts=N/(${FPS}*TB),${scale}[media]`,
    `[base][media]overlay=x='${x}':y='${y}':shortest=1:format=auto[scene]`,
  ];
  if(plan.showText)graph.push(`[1:v:0]format=rgba[copy]`,`[scene][copy]overlay=0:0:shortest=1:format=auto,format=yuv420p[video]`);
  else graph.push('[scene]format=yuv420p[video]');
  graph.push(audioGraph(source,plan,frames));
  return graph.join(';');
}

async function encode(args,context){
  check(context);
  await command('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-max_alloc','67108864','-filter_complex_threads','1',...args],{signal:context.signal,timeoutMs:context.deadline-Date.now(),maxOutput:1024});
}

async function renderSegment(source,plan,destination,context){
  const args=[...inputGuards];
  if(source.kind==='image')args.push('-loop','1','-framerate',String(FPS),'-f','image2','-pattern_type','none','-i',source.path);
  else{
    args.push('-f',source.encoding);
    if(source.encoding==='mov')args.push('-enable_drefs','0','-use_absolute_path','0');
    args.push('-ss',String(source.start),'-t',String(source.duration+0.05),'-i',source.path);
  }
  args.push(...inputGuards,'-loop','1','-framerate',String(FPS),'-f','image2','-pattern_type','none','-i',source.overlayPath);
  for(const cue of source.cues)args.push(...inputGuards,'-loop','1','-framerate',String(FPS),'-f','image2','-pattern_type','none','-i',cue.path);
  args.push('-filter_complex',segmentGraph(source,plan),'-map','[video]','-map','[audio]',...encodingArgs(plan),'-frames:v',String(source.frames),'-t',String(source.frames/FPS),'-fs',String(MAX_OUTPUT),destination);
  await encode(args,context);
  const metadata=await probe(destination,context,'mov'),video=metadata.streams?.find(stream=>stream.codec_type==='video');
  if(Number(video?.nb_frames)!==source.frames)mediaInvalid();
}

async function joinSegments(paths,sources,destination,context,plan){
  const args=[],graph=[],inputs=[];
  for(let i=0;i<paths.length;i++){
    args.push(...inputGuards,'-f','mov','-enable_drefs','0','-use_absolute_path','0','-i',paths[i]);
    graph.push(`[${i}:v:0]trim=end_frame=${sources[i].frames},setpts=N/(${FPS}*TB)[v${i}]`);
    graph.push(`[${i}:a:0]apad=whole_len=${sources[i].frames*2000},atrim=end_sample=${sources[i].frames*2000},asetpts=N/SR/TB[a${i}]`);
    inputs.push(`[v${i}][a${i}]`);
  }
  graph.push(`${inputs.join('')}concat=n=${paths.length}:v=1:a=1[video][audio]`);
  const totalFrames=sources.reduce((sum,source)=>sum+source.frames,0);
  args.push('-filter_complex',graph.join(';'),'-map','[video]','-map','[audio]',...encodingArgs(plan),'-frames:v',String(totalFrames),'-t',String(totalFrames/FPS),'-fs',String(MAX_OUTPUT),destination);
  await encode(args,context);
}

async function render(body,{signal,timeoutMs=DEFAULT_TIMEOUT,tempRoot=tmpdir()}={}){
  const context={signal,deadline:Date.now()+Math.max(1,Math.min(DEFAULT_TIMEOUT,timeoutMs))};
  check(context);
  const plan=validateShortformRequest(body);
  if(!(await shortformCapability()).available)fail('SHORTFORM_UNAVAILABLE',503);
  check(context);
  const directory=await mkdtemp(join(tempRoot,'aiadcast-shortform-'));
  try{
    const sources=await prepareSources(plan,directory,context),paths=[];
    for(let index=0;index<sources.length;index++){
      const destination=join(directory,`segment-${index}.mp4`);
      await renderSegment(sources[index],plan,destination,context);paths.push(destination);
    }
    const output=paths.length===1?paths[0]:join(directory,'output.mp4');
    if(paths.length>1)await joinSegments(paths,sources,output,context,plan);
    const byteSize=(await stat(output)).size;
    if(byteSize>MAX_OUTPUT)fail('SHORTFORM_TOO_LARGE',413);
    const metadata=await probe(output,context,'mov'),video=metadata.streams?.find(stream=>stream.codec_type==='video'),audio=metadata.streams?.find(stream=>stream.codec_type==='audio');
    const size=shortformOutputSize(plan.format);
    if(video?.codec_name!=='h264'||video.width!==size.width||video.height!==size.height||video.r_frame_rate!==`${FPS}/1`||Number(video.nb_frames)!==plan.totalFrames||audio?.codec_name!=='aac')fail('SHORTFORM_RENDER_FAILED',500);
    check(context);
    return await readFile(output);
  }finally{await rm(directory,{recursive:true,force:true});}
}

let activeLease;
export function acquireShortformRender(){
  if(activeLease)fail('SHORTFORM_BUSY',429);
  const token={};activeLease=token;let used=false,running=false,releaseRequested=false;
  const release=()=>{releaseRequested=true;if(!running&&activeLease===token)activeLease=undefined;};
  return {
    async render(body,options){
      if(activeLease!==token||used||releaseRequested)fail('SHORTFORM_BUSY',429);
      used=true;running=true;
      try{return await render(body,options);}finally{running=false;if(releaseRequested)release();}
    },release,
  };
}

export async function renderShortform(body,options){
  const lease=acquireShortformRender();
  try{return await lease.render(body,options);}finally{lease.release();}
}

// Call only after the server's existing auth, membership, origin and client
// checks. Admission deliberately precedes JSON buffering and base64 decoding.
export async function sendShortformRender(req,res,{readBody,origin}){
  const lease=acquireShortformRender(),controller=new AbortController();
  const abort=()=>controller.abort();
  const close=()=>{if(!res.writableEnded)abort();};
  req.once('aborted',abort);res.once('close',close);
  try{
    if(req.aborted||res.destroyed)abort();
    const body=await readBody(req,SHORTFORM_REQUEST_LIMIT);
    const bytes=await lease.render(body,{signal:controller.signal});
    if(controller.signal.aborted)return;
    res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})});
    res.end(bytes);
  }finally{req.removeListener('aborted',abort);res.removeListener('close',close);lease.release();}
}
