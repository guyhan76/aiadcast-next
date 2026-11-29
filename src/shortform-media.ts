import {shortformLimits,type ShortformSource} from './shortform';

export async function readShortformSource(file:File,signal:AbortSignal):Promise<ShortformSource> {
  signal.throwIfAborted();
  if(!file.size||file.size>shortformLimits.fileBytes)throw Error('SHORTFORM_FILE_SIZE');
  const kind=/^image\/(jpeg|png|webp)$/.test(file.type)?'image':/^video\/(mp4|webm|quicktime)$/.test(file.type)?'video':undefined;
  if(!kind)throw Error('SHORTFORM_FILE_TYPE');
  const url=URL.createObjectURL(file),visual=kind==='image'?new Image():document.createElement('video');
  try {
    if(visual instanceof HTMLVideoElement){visual.preload='metadata';visual.muted=true;visual.playsInline=true;}
    await new Promise<void>((resolve,reject)=>{
      const event=kind==='image'?'load':'loadedmetadata';
      const finish=(error?:Error)=>{clearTimeout(timeout);signal.removeEventListener('abort',abort);visual.removeEventListener(event,loaded);visual.removeEventListener('error',failed);error?reject(error):resolve();};
      const abort=()=>finish(new DOMException('Cancelled','AbortError'));
      const loaded=()=>finish(),failed=()=>finish(Error('SHORTFORM_UNREADABLE'));
      const timeout=setTimeout(failed,20000);
      signal.addEventListener('abort',abort,{once:true});visual.addEventListener(event,loaded,{once:true});visual.addEventListener('error',failed,{once:true});visual.src=url;
    });
    signal.throwIfAborted();
    const width=visual instanceof HTMLVideoElement?visual.videoWidth:visual.naturalWidth;
    const height=visual instanceof HTMLVideoElement?visual.videoHeight:visual.naturalHeight;
    if(!width||!height||width*height>30_000_000||width>8192||height>8192)throw Error('SHORTFORM_DIMENSIONS');
    const mediaDuration=visual instanceof HTMLVideoElement?visual.duration:undefined;
    if(kind==='video'&&(!Number.isFinite(mediaDuration)||mediaDuration!>=60||mediaDuration!<1))throw Error('SHORTFORM_CLIP_DURATION');
    return {id:crypto.randomUUID(),name:file.name,kind,file,width,height,start:0,duration:kind==='image'?4:Math.min(10,Math.floor(mediaDuration!*10)/10),...(mediaDuration===undefined?{}:{mediaDuration})};
  } finally {
    if(visual instanceof HTMLVideoElement){visual.pause();visual.removeAttribute('src');visual.load();}else visual.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
