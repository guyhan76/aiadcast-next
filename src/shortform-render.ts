import {apiRequest,apiUrl,ApiRequestFailure} from './generation-client';
import {betaSession,setBetaSession} from './beta-session';
import {offlineDemo} from './demo-mode';
import {createShortformOverlay,drawShortformFrame,shortformFonts} from './shortform-canvas';
import {shortformIssue,shortformOutputSize,type ShortformDraft} from './shortform';
import {loadVideoScene} from './video-compose';

export async function shortformCapability(signal:AbortSignal):Promise<{available:boolean;reason?:string}> {
  if(offlineDemo())return {available:false,reason:'SHORTFORM_DEMO'};
  try {return await apiRequest('/api/shortform/capability',undefined,signal);}
  catch(error){if(error instanceof ApiRequestFailure&&error.status===404)return {available:false,reason:'SHORTFORM_UNAVAILABLE'};throw error;}
}
export function shortformError(error:unknown):string {
  const code=error instanceof Error?error.message:'';
  const messages:Record<string,string>={
    SHORTFORM_FILE_SIZE:'자료 한 개는 20MB 이하로 첨부해 주세요.',
    SHORTFORM_FILE_TYPE:'JPG, PNG, WebP 사진 또는 MP4, MOV, WebM 영상을 첨부해 주세요.',
    SHORTFORM_UNREADABLE:'자료를 열 수 없어요. 재생 가능한 사진이나 영상으로 바꿔 주세요.',
    SHORTFORM_DIMENSIONS:'사진·영상은 3천만 화소 이하, 가로·세로 각각 8192픽셀 이하로 첨부해 주세요.',
    SHORTFORM_CLIP_DURATION:'영상 원본은 1초 이상, 1분 미만이어야 해요.',
    SHORTFORM_INVALID:'자료의 길이와 영상 구성을 다시 확인해 주세요.',
    INVALID_SHORTFORM:'자료의 길이와 영상 구성을 다시 확인해 주세요.',
    SHORTFORM_MEDIA_INVALID:'사진이나 영상의 형식·길이를 확인해 주세요. 일반 MP4 영상으로 변환해 첨부할 수 있어요.',
    SHORTFORM_RENDER_FAILED:'영상을 완성하지 못했어요. 자료를 확인하고 다시 시도해 주세요.',
    SHORTFORM_BUSY:'다른 영상을 저장하고 있어요. 잠시 후 다시 시도해 주세요.',
    SHORTFORM_UNAVAILABLE:'현재 서버에서 MP4 저장을 준비 중이에요. 구성과 미리보기는 사용할 수 있어요.',
    SHORTFORM_DEMO:'둘러보기에서는 구성을 미리 볼 수 있어요. 로그인 후 MP4를 만들 수 있어요.',
    SHORTFORM_TIMEOUT:'영상을 만드는 데 시간이 오래 걸렸어요. 자료를 줄여 다시 시도해 주세요.',
    SHORTFORM_FAILED:'영상을 완성하지 못했어요. 자료를 확인하고 다시 시도해 주세요.',
    SHORTFORM_OUTPUT_SIZE:'완성 영상이 저장 제한을 넘었어요. 장면 길이를 줄여 주세요.',
    SHORTFORM_TEXT_OVERFLOW:'문구가 화면에 모두 들어가지 않아요. 제목이나 강조할 내용을 조금 줄여 주세요.',
    AUTH_REQUIRED:'MP4를 만들려면 로그인해 주세요.',
    SESSION_CHANGED:'계정 또는 연결이 바뀌었어요. 현재 계정에서 다시 열어 주세요.',
    REQUEST_TOO_LARGE:'첨부 자료의 용량을 줄여 다시 시도해 주세요.',
    SHORTFORM_TOO_LARGE:'자료 한 개는 20MB, 전체 자료는 40MB 이하로 첨부해 주세요.',
  };
  return messages[code]??'영상을 처리하지 못했어요. 자료와 연결 상태를 확인한 뒤 다시 시도해 주세요.';
}
function dataUrl(blob:Blob,signal:AbortSignal):Promise<string> {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();const reader=new FileReader();
    const cleanup=()=>signal.removeEventListener('abort',abort);
    const abort=()=>{reader.abort();cleanup();reject(new DOMException('Cancelled','AbortError'));};
    signal.addEventListener('abort',abort,{once:true});
    reader.onload=()=>{cleanup();resolve(String(reader.result));};reader.onerror=()=>{cleanup();reject(Error('SHORTFORM_UNREADABLE'));};
    reader.readAsDataURL(blob);
  });
}
export async function renderShortform(draft:ShortformDraft,signal:AbortSignal,onState?:(stage:'prepare'|'render')=>void,timed?:{base:HTMLCanvasElement;full:HTMLCanvasElement;cues:{canvas:HTMLCanvasElement;x:number;y:number;start:number}[]}):Promise<File> {
  signal.throwIfAborted();
  if(offlineDemo())throw Error('SHORTFORM_DEMO');
  const issue=shortformIssue(draft);if(issue)throw Error('SHORTFORM_INVALID');
  const session=betaSession(),url=apiUrl('/api/shortform/render'),controller=new AbortController();
  const abort=()=>controller.abort(signal.reason);
  const sessionChanged=()=>controller.abort(Error('SESSION_CHANGED'));
  signal.addEventListener('abort',abort,{once:true});window.addEventListener('aiadcast-session-change',sessionChanged);
  const timeout=setTimeout(()=>controller.abort(Error('SHORTFORM_TIMEOUT')),240000);
  try {
    onState?.('prepare');await shortformFonts(draft,controller.signal);controller.signal.throwIfAborted();
    const sources=[];
    for(const source of draft.sources){
      sources.push({kind:source.kind,dataUrl:await dataUrl(source.file,controller.signal),start:source.start,duration:source.duration});
    }
    const size=shortformOutputSize(draft.format);
    if((draft.layout==='feed-full')!==!!timed||timed&&[timed.base,timed.full].some(c=>c.width!==size.width||c.height!==size.height))throw Error('SHORTFORM_INVALID');
    const overlays=draft.sources.map((_,index)=>(timed?index===0?timed.base:timed.full:createShortformOverlay(draft,index)).toDataURL('image/png'));
    const cues=timed?.cues.map(({canvas,...at})=>({...at,dataUrl:canvas.toDataURL('image/png')}));
    controller.signal.throwIfAborted();onState?.('render');
    const response=await fetch(url,{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json','X-Aiadcast-Client':'local-studio',...(session?{Authorization:'Bearer '+session.token}:{})},
      body:JSON.stringify({version:1,layout:draft.layout,motion:draft.motion,sound:draft.sound,sources,overlays,...(cues?{cues}:{}),...(draft.format?{format:draft.format}:{}),...(draft.showText!==undefined?{showText:draft.showText}:{})}),signal:controller.signal});
    if(apiUrl('/api/shortform/render')!==url||(betaSession()?.token??null)!==(session?.token??null))throw Error('SESSION_CHANGED');
    if(!response.ok){
      const body=await response.json().catch(()=>({})),code=body?.error?.code??'SHORTFORM_FAILED';
      if(response.status===401&&code==='AUTH_REQUIRED'&&session)setBetaSession(null,'login');
      throw new ApiRequestFailure(code,response.status);
    }
    if(!response.headers.get('content-type')?.includes('video/mp4'))throw Error('SHORTFORM_FAILED');
    const blob=await response.blob();controller.signal.throwIfAborted();
    if(apiUrl('/api/shortform/render')!==url||(betaSession()?.token??null)!==(session?.token??null))throw Error('SESSION_CHANGED');
    if(!blob.size||blob.size>32*1024*1024)throw Error('SHORTFORM_OUTPUT_SIZE');
    const head=new Uint8Array(await blob.slice(0,12).arrayBuffer());
    if(String.fromCharCode(...head.slice(4,8))!=='ftyp')throw Error('SHORTFORM_FAILED');
    return new File([blob],'aiadcast-'+crypto.randomUUID().slice(0,8)+'-01.mp4',{type:'video/mp4'});
  } catch(error) {
    if(controller.signal.aborted&&!signal.aborted&&controller.signal.reason instanceof Error)throw controller.signal.reason;
    throw error;
  } finally {
    clearTimeout(timeout);signal.removeEventListener('abort',abort);window.removeEventListener('aiadcast-session-change',sessionChanged);
  }
}

// Still cards are composed locally from the same canvas used by the preview.
// No AI/provider, generation wallet, or server upload is involved in PNG export.
export async function renderCarouselImage(draft:ShortformDraft,signal:AbortSignal):Promise<File> {
  signal.throwIfAborted();
  if(draft.sources.length!==1||draft.sources[0].kind!=='image'||shortformIssue(draft))throw Error('SHORTFORM_INVALID');
  await shortformFonts(draft,signal);signal.throwIfAborted();
  const source=draft.sources[0],scene=await loadVideoScene({kind:'image',name:source.name,media:source.file},signal);
  try {
    signal.throwIfAborted();
    const size=shortformOutputSize(draft.format),canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');
    drawShortformFrame(ctx,{...draft,motion:'still'},0,scene.visual,0);
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('SHORTFORM_FAILED')),'image/png'));
    signal.throwIfAborted();
    return new File([blob],'aiadcast-'+crypto.randomUUID().slice(0,8)+'-01.png',{type:'image/png'});
  }finally{scene.dispose();}
}
