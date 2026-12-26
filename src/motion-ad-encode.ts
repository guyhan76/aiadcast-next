import type {Input} from 'mediabunny';
import {crowded,drawPoster,posterSeconds,type PosterLayer} from './motion-poster';

const width=1080,bitrate=9_000_000,settleAt=4.2,settleFor=.6;
type Frame={image:CanvasImageSource;width:number;height:number;time:number;duration:number};
type Clip={at:(time:number)=>Promise<Frame|undefined>;frames:()=>AsyncIterable<Frame>;close:()=>void};

/** 이 기기에서 만들 수 있는 영상 형식. 크레딧을 쓰기 전에 먼저 확인한다. */
export async function videoCodec(height=1920){
 const {getFirstEncodableVideoCodec}=await import('mediabunny'),probe={width,height,bitrate};
 return await getFirstEncodableVideoCodec(['avc'],probe)??await getFirstEncodableVideoCodec(['vp9','vp8'],probe);
}
/** 영상을 직접 풀지 못하는 기기에서는 화면에 쓰는 video 요소를 한 장면씩 옮겨 가며 읽는다. */
async function elementClip(file:File,start:number,signal:AbortSignal):Promise<Clip>{
 const url=URL.createObjectURL(file),video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';
 const event=(name:string,start:()=>void)=>new Promise<void>((resolve,reject)=>{
  const end=(error?:unknown)=>{clearTimeout(timer);video.removeEventListener(name,ok);video.removeEventListener('error',bad);signal.removeEventListener('abort',stop);error?reject(error):resolve();};
  const ok=()=>end(),bad=()=>end(Error('SHORTFORM_UNREADABLE')),stop=()=>end(signal.reason),timer=setTimeout(bad,10_000);
  video.addEventListener(name,ok,{once:true});video.addEventListener('error',bad,{once:true});signal.addEventListener('abort',stop,{once:true});start();
 });
 const close=()=>{video.removeAttribute('src');video.load();URL.revokeObjectURL(url);};
 try{await event('loadeddata',()=>{video.src=url;});}catch(e){close();throw e;}
 const fps=24,end=Math.min(start+posterSeconds,video.duration||start+posterSeconds);
 const at=async(time:number)=>{const target=Math.min(start+time+.001,Math.max(0,end-.02));if(Math.abs(video.currentTime-target)>.0005)await event('seeked',()=>{video.currentTime=target;});return {image:video,width:video.videoWidth,height:video.videoHeight,time,duration:1/fps};};
 return {at,close,async *frames(){for(let i=0;i<Math.round((end-start)*fps);i++)yield await at(i/fps);}};
}
/** 영상의 start 초부터 8초를 읽는다. 큰 영상도 필요한 곳만 읽는다. */
async function openClip(file:File,input:Input,start:number,signal:AbortSignal):Promise<Clip>{
 const {CanvasSink}=await import('mediabunny'),track=await input.getPrimaryVideoTrack();
 if(!track)throw Error('SHORTFORM_UNREADABLE');
 if(!await track.canDecode())return elementClip(file,start,signal);
 const sink=new CanvasSink(track,{poolSize:2}),wrap=(f:{canvas:HTMLCanvasElement|OffscreenCanvas;timestamp:number;duration:number}):Frame=>({image:f.canvas,width:f.canvas.width,height:f.canvas.height,time:Math.max(0,f.timestamp-start),duration:f.duration});
 return {close:()=>{},at:async time=>{const f=await sink.getCanvas(start+time);return f?wrap(f):undefined;},async *frames(){for await(const f of sink.canvases(start,start+posterSeconds))yield wrap(f);}};
}
/** 고객이 직접 찍은 영상에서 고른 8초만 9:16으로 잘라 작은 파일로 만든다. 서버로 보내지 않는다. */
export async function trimClip(file:File,start:number,signal:AbortSignal,onProgress:(done:number)=>void):Promise<{clip:File;frame:string}>{
 const {ALL_FORMATS,BlobSource,BufferTarget,CanvasSource,EncodedAudioPacketSource,EncodedPacketSink,Input,Mp4OutputFormat,Output,WebMOutputFormat}=await import('mediabunny');
 const height=1920,codec=await videoCodec(height);signal.throwIfAborted();if(!codec)throw Error('MOTION_ENCODER_UNAVAILABLE');
 const mp4=codec==='avc',input=new Input({source:new BlobSource(file),formats:ALL_FORMATS}),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('SHORTFORM_CANVAS');
 const target=new BufferTarget(),output=new Output({format:mp4?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target});let reader:Clip|undefined,frame='';
 try{
  reader=await openClip(file,input,start,signal);
  const source=new CanvasSource(canvas,{codec,bitrate,keyFrameInterval:1});output.addVideoTrack(source,{frameRate:30});
  const sound=mp4?await input.getPrimaryAudioTrack():null,audio=sound?.codec==='aac'?new EncodedAudioPacketSource('aac'):undefined;if(audio)output.addAudioTrack(audio);
  await output.start();
  if(audio){
   const config=await sound!.getDecoderConfig()??undefined,sink=new EncodedPacketSink(sound!),from=await sink.getPacket(start)??undefined;let first=true;
   for await(const packet of sink.packets(from)){if(packet.timestamp<start)continue;if(packet.timestamp>=start+posterSeconds)break;await audio.add(packet.clone({timestamp:packet.timestamp-start}),first?{decoderConfig:config}:undefined);first=false;}
   audio.close();
  }
  let n=0,due=0;
  for await(const f of reader.frames()){
   signal.throwIfAborted();if(f.time<due)continue;due=f.time+1/30-.008;// 초당 60장으로 찍은 영상은 30장으로 줄인다.
   const k=Math.max(width/f.width,height/f.height);ctx.drawImage(f.image,(width-f.width*k)/2,(height-f.height*k)/2,f.width*k,f.height*k);
   await source.add(f.time,Math.max(f.duration,1/30));
   if(!frame&&f.time>=posterSeconds/2)frame=canvas.toDataURL('image/jpeg',.92);
   if(n++%6===0){onProgress(Math.min(1,f.time/posterSeconds));await new Promise(r=>setTimeout(r));}
  }
  if(n<24||!frame)throw Error('SHORTFORM_UNREADABLE');
  await output.finalize();
 }catch(e){if(output.state==='started')await output.cancel().catch(()=>{});throw e;}
 finally{reader?.close();input.dispose();}
 onProgress(1);if(!target.buffer)throw Error('SHORTFORM_FAILED');
 return {clip:new File([target.buffer],'own-clip'+(mp4?'.mp4':'.webm'),{type:mp4?'video/mp4':'video/webm'}),frame};
}
export async function encodePoster(clip:File,layers:PosterLayer[],plate:HTMLImageElement,options:{settle:boolean;/** 카메라가 다가갔다 돌아오는 영상은 다 돌아온 뒤에만 살핀다. */camera?:boolean},signal:AbortSignal,onProgress:(done:number)=>void):Promise<File>{
 const {ALL_FORMATS,BlobSource,BufferTarget,CanvasSource,EncodedAudioPacketSource,EncodedPacketSink,Input,Mp4OutputFormat,Output,WebMOutputFormat}=await import('mediabunny');
 // 광고 비율 그대로 만든다. 9:16 영상은 가운데를 쓴다.
 const height=Math.min(1920,Math.round(width*plate.naturalHeight/plate.naturalWidth/2)*2),codec=await videoCodec(height);signal.throwIfAborted();
 if(!codec)throw Error('MOTION_ENCODER_UNAVAILABLE');
 const mp4=codec==='avc',input=new Input({source:new BlobSource(clip),formats:ALL_FORMATS});let reader:Clip|undefined;
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('SHORTFORM_CANVAS');
 const target=new BufferTarget(),output=new Output({format:mp4?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target});
 try{
  reader=await openClip(clip,input,0,signal);
  // 후반부에 물체가 글자 자리로 들어왔으면, 확인한 광고 사진으로 부드럽게 돌아와 마무리한다.
  let still=false;
  if(options.settle)for(const time of options.camera?[7.1,7.6]:[5,6.2,7.4]){const f=await reader.at(time);if(f&&crowded(f.image,plate,layers)){still=true;break;}}
  const source=new CanvasSource(canvas,{codec,bitrate,keyFrameInterval:2});output.addVideoTrack(source,{frameRate:24});
  const sound=mp4?await input.getPrimaryAudioTrack():null,audio=sound?.codec==='aac'?new EncodedAudioPacketSource('aac'):undefined;
  if(audio)output.addAudioTrack(audio);
  await output.start();
  if(audio){
   const config=await sound!.getDecoderConfig()??undefined;let first=true;
   for await(const packet of new EncodedPacketSink(sound!).packets()){if(packet.timestamp<0||packet.timestamp>=posterSeconds)continue;await audio.add(packet,first?{decoderConfig:config}:undefined);first=false;}
   audio.close();
  }
  let n=0;
  for await(const f of reader.frames()){
   signal.throwIfAborted();
   const back=still?Math.max(0,Math.min(1,(f.time-(options.camera?6.6:settleAt))/settleFor)):0;
   drawPoster(ctx,back<1?f.image:plate,back<1?f.width:plate.naturalWidth,back<1?f.height:plate.naturalHeight,layers,f.time,back>0&&back<1?{image:plate,width:plate.naturalWidth,height:plate.naturalHeight,alpha:back}:undefined);
   await source.add(f.time,f.duration);
   // 화면이 멈춘 것처럼 보이지 않게 한 번씩 쉰다.
   if(n++%6===0){onProgress(Math.min(1,f.time/posterSeconds));await new Promise(r=>setTimeout(r));}
  }
  if(n<24)throw Error('SHORTFORM_UNREADABLE');
  await output.finalize();
 }catch(e){if(output.state==='started')await output.cancel().catch(()=>{});throw e;}
 finally{reader?.close();input.dispose();}
 onProgress(1);
 if(!target.buffer)throw Error('SHORTFORM_FAILED');
 return new File([target.buffer],'aiadcast-'+crypto.randomUUID().slice(0,8)+(mp4?'-01.mp4':'-01.webm'),{type:mp4?'video/mp4':'video/webm'});
}
