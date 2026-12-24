import {motionAdSize} from './motion-ad-scene';

/** 기기에서 그린 화면을 영상 파일로 만든다. 대부분의 휴대폰은 MP4로 바로 만들고,
 *  MP4를 못 만드는 브라우저는 WebM으로 만든 뒤 서버가 MP4로 바꾼다. */
export async function encodeMotionAd(draw:(ctx:CanvasRenderingContext2D,t:number)=>void,signal:AbortSignal,onProgress:(done:number)=>void):Promise<File>{
 const {width,height,fps,seconds}=motionAdSize,{Output,Mp4OutputFormat,WebMOutputFormat,BufferTarget,CanvasSource,getFirstEncodableVideoCodec}=await import('mediabunny');
 signal.throwIfAborted();
 const bitrate=9_000_000,probe={width,height,bitrate};
 const avc=await getFirstEncodableVideoCodec(['avc'],probe),codec=avc??await getFirstEncodableVideoCodec(['vp9','vp8'],probe);
 if(!codec)throw Error('MOTION_ENCODER_UNAVAILABLE');
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('SHORTFORM_CANVAS');
 const target=new BufferTarget(),output=new Output({format:avc?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target});
 const source=new CanvasSource(canvas,{codec,bitrate,keyFrameInterval:2});
 output.addVideoTrack(source,{frameRate:fps});
 try{
  await output.start();
  const frames=fps*seconds;
  for(let i=0;i<frames;i++){
   signal.throwIfAborted();
   draw(ctx,i/fps);await source.add(i/fps,1/fps);
   // 화면이 멈춘 것처럼 보이지 않게 한 번씩 쉰다.
   if(i%6===0){onProgress(i/frames);await new Promise(r=>setTimeout(r));}
  }
  await output.finalize();
 }catch(e){if(output.state==='started')await output.cancel().catch(()=>{});throw e;}
 onProgress(1);
 if(!target.buffer)throw Error('SHORTFORM_FAILED');
 return new File([target.buffer],'aiadcast-'+crypto.randomUUID().slice(0,8)+(avc?'-01.mp4':'-01.webm'),{type:avc?'video/mp4':'video/webm'});
}
