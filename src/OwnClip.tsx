import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {Clapperboard,Pause,Play,Video} from 'lucide-react';
import {useUiLanguage} from './ui-language';
import {trimClip} from './motion-ad-encode';
import type {OwnClip} from './motion-ad-create';
import './own-clip.css';

/** 직접 찍은 영상: 1개, 1분, 200MB. 고른 8초만 휴대폰 안에서 잘라 쓰고 원본은 어디에도 보내지 않는다. */
export const ownClipLimits={seconds:60,bytes:200*1024*1024,use:8};
type Refused={kind:'long';seconds:number}|{kind:'big';bytes:number}|{kind:'short'}|{kind:'unreadable'};
type Picked={file:File;url:string;seconds:number};

const readVideo=(url:string)=>new Promise<HTMLVideoElement>((resolve,reject)=>{
 const v=document.createElement('video'),end=(ok:boolean)=>{clearTimeout(timer);v.onloadeddata=v.onerror=null;ok?resolve(v):reject(Error('SHORTFORM_UNREADABLE'));},timer=setTimeout(()=>end(false),20_000);
 v.muted=true;v.playsInline=true;v.preload='auto';v.onloadeddata=()=>end(v.videoWidth>0);v.onerror=()=>end(false);v.src=url;
});
const seek=(v:HTMLVideoElement,time:number)=>new Promise<void>(done=>{const timer=setTimeout(done,5_000);v.addEventListener('seeked',()=>{clearTimeout(timer);done();},{once:true});v.currentTime=time;});

export function OwnClipField({value,disabled,onChange}:{value?:OwnClip;disabled:boolean;onChange:(value?:OwnClip)=>void}){
 const {t}=useUiLanguage(),input=useRef<HTMLInputElement>(null),[picked,setPicked]=useState<Picked>(),[refused,setRefused]=useState<Refused>(),[opening,setOpening]=useState(false);
 useEffect(()=>()=>{if(picked)URL.revokeObjectURL(picked.url);},[picked]);
 const choose=()=>input.current?.click();
 async function open(file?:File){
  if(!file)return;
  setRefused(undefined);
  if(file.size>ownClipLimits.bytes){setPicked(undefined);setRefused({kind:'big',bytes:file.size});return;}
  setOpening(true);const url=URL.createObjectURL(file);let kept=false;
  try{
   const v=await readVideo(url),seconds=v.duration;v.removeAttribute('src');v.load();
   const no:Refused|undefined=!Number.isFinite(seconds)?{kind:'unreadable'}:seconds>=ownClipLimits.seconds+1?{kind:'long',seconds}:seconds<ownClipLimits.use-.1?{kind:'short'}:undefined;
   if(no){setPicked(undefined);setRefused(no);}else{kept=true;setPicked({file,url,seconds});}
  }catch{setPicked(undefined);setRefused({kind:'unreadable'});}
  finally{if(!kept)URL.revokeObjectURL(url);setOpening(false);}
 }
 const length=(s:number)=>{const n=Math.round(s),m=Math.floor(n/60);return [m&&t(`${m}분`,`${m} min`),n%60&&t(`${n%60}초`,`${n%60} sec`)].filter(Boolean).join(' ');};
 const why=refused&&(refused.kind==='long'?[t('영상이 너무 길어요','This video is too long'),t(`고른 영상은 ${length(refused.seconds)}예요. 1분 이하 영상을 넣어 주세요.`,`It is ${length(refused.seconds)} long. Choose one of 1 minute or less.`)]
  :refused.kind==='big'?[t('영상 용량이 너무 커요','This video is too large'),t(`고른 영상은 ${Math.ceil(refused.bytes/1024/1024)}MB예요. 200MB 이하 영상을 넣어 주세요.`,`It is ${Math.ceil(refused.bytes/1024/1024)}MB. Choose one of 200MB or less.`)]
  :refused.kind==='short'?[t('영상이 너무 짧아요','This video is too short'),t('광고는 8초예요. 8초보다 긴 영상을 넣어 주세요.','The ad is 8 seconds. Choose a video of at least 8 seconds.')]
  :[t('영상을 열지 못했어요','Could not open this video'),t('휴대폰으로 찍은 다른 영상을 골라 주세요.','Choose another video recorded on your phone.')]);
 return <section className="own-clip" aria-label={t('영상 첨부','Add a video')}>
  <input ref={input} className="fm-file" type="file" accept="video/*" disabled={disabled} aria-label={t('영상 첨부 (선택)','Add a video (optional)')} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';void open(f);}}/>
  {why?<div className="own-clip-no" role="alert"><strong>{why[0]}</strong><p>{why[1]}</p>
    {(refused!.kind==='long'||refused!.kind==='big')&&<p>{t('휴대폰 갤러리에서 필요한 부분만 잘라 저장한 뒤 다시 고르면 돼요.','Trim it in your phone gallery, save it, then choose it again.')}</p>}
    <button type="button" className="fm-primary" onClick={choose}>{t('영상 다시 고르기','Choose another video')}</button><button type="button" onClick={()=>setRefused(undefined)}>{value?t('넣어 둔 영상 그대로 쓰기','Keep the current video'):t('사진만으로 만들기','Use photos only')}</button></div>
   :value?<div className="own-clip-in"><img src={value.frame} alt={t('고른 영상의 한 장면','A frame of your video')}/><div><strong>{t('영상 8초를 넣었어요','8 seconds of video added')}</strong><small>{t('이 영상 위에 광고 글자를 얹어요.','Your ad copy goes over this video.')}</small>
     <span><button type="button" onClick={choose}>{t('바꾸기','Change')}</button><button type="button" onClick={()=>onChange(undefined)}>{t('빼기','Remove')}</button></span></div></div>
   :<button type="button" className="own-clip-add" onClick={choose}><i><Video size={26}/></i><span><strong>{t('영상 첨부','Add a video')} <em>{t('선택','Optional')}</em></strong><small>{opening?t('영상을 여는 중…','Opening…'):<>{t('찍은 영상에서 8초를 골라 광고로 만들어요.','Pick 8 seconds of your own video for the ad.')}<br/>{t('1개, 1분 이하, 200MB 이하','One video, up to 1 minute and 200MB')}</>}</small></span></button>}
  {picked&&<ClipPicker key={picked.url} picked={picked} onOther={choose} onClose={()=>setPicked(undefined)} onDone={v=>{setPicked(undefined);onChange(v);}}/>}
 </section>;
}

function ClipPicker({picked,onOther,onClose,onDone}:{picked:Picked;onOther:()=>void;onClose:()=>void;onDone:(value:OwnClip)=>void}){
 const {t}=useUiLanguage(),dialog=useRef<HTMLDialogElement>(null),video=useRef<HTMLVideoElement>(null),work=useRef<AbortController|null>(null);
 const [from,setFrom]=useState(0),[playing,setPlaying]=useState(false),[strip,setStrip]=useState<string[]>([]),[progress,setProgress]=useState<number>(),[failed,setFailed]=useState('');
 const last=Math.max(0,picked.seconds-ownClipLimits.use),until=Math.min(picked.seconds,from+ownClipLimits.use),clock=(s:number)=>t(`${Math.round(s)}초`,`${Math.round(s)}s`);
 useEffect(()=>{dialog.current?.showModal();return()=>work.current?.abort();},[]);
 // 필름 띠: 보이는 영상과 따로 읽어야 고르는 동안 화면이 튀지 않는다.
 useEffect(()=>{
  let live=true,v:HTMLVideoElement|undefined;
  void(async()=>{
   v=await readVideo(picked.url);const c=document.createElement('canvas'),k=96/v.videoHeight;c.height=96;c.width=Math.max(1,Math.round(v.videoWidth*k));const g=c.getContext('2d');if(!g)return;
   for(let i=0;i<8&&live;i++){await seek(v,(i+.5)/8*picked.seconds);g.drawImage(v,0,0,c.width,c.height);const image=c.toDataURL('image/jpeg',.7);if(live)setStrip(s=>[...s.slice(0,i),image]);}
  })().catch(()=>{}).finally(()=>{v?.removeAttribute('src');v?.load();});
  return()=>{live=false;};
 },[picked.url]);
 // 네모가 멈춘 자리의 장면을 보여 준다. 앞선 이동이 끝나지 않았으면 끝난 뒤 마지막 자리로 간다.
 useEffect(()=>{
  const v=video.current;if(!v)return;v.pause();
  const go=()=>{if(Math.abs(v.currentTime-from)>.05)v.currentTime=from;};if(!v.seeking){go();return;}
  v.addEventListener('seeked',go,{once:true});return()=>v.removeEventListener('seeked',go);
 },[from]);
 useEffect(()=>{
  if(!playing)return;let frame=0;const watch=()=>{const v=video.current;if(v&&v.currentTime>=until-.03){v.pause();v.currentTime=from;return;}frame=requestAnimationFrame(watch);};
  frame=requestAnimationFrame(watch);return()=>cancelAnimationFrame(frame);
 },[playing,from,until]);
 function toggle(){const v=video.current;if(!v)return;if(!v.paused){v.pause();return;}if(v.currentTime<from-.05||v.currentTime>=until-.1)v.currentTime=from;void v.play().catch(()=>{});}
 async function use(){
  if(work.current)return;
  const c=new AbortController();work.current=c;video.current?.pause();setFailed('');setProgress(0);
  try{const made=await trimClip(picked.file,from,c.signal,setProgress);c.signal.throwIfAborted();onDone({...made,from});}
  catch(e){if(!c.signal.aborted)setFailed(e instanceof Error&&e.message==='MOTION_ENCODER_UNAVAILABLE'?t('이 기기에서는 영상을 만들 수 없어요. 앱이나 크롬을 최신으로 바꿔 주세요.','This device cannot create video. Update the app or Chrome.'):t('이 영상은 자르지 못했어요. 다른 영상을 골라 주세요.','Could not cut this video. Choose another one.'));}
  finally{if(work.current===c)work.current=null;if(!c.signal.aborted)setProgress(undefined);}
 }
 const busy=progress!==undefined;
 return <dialog ref={dialog} className="own-clip-pick" aria-label={t('광고에 쓸 8초 고르기','Choose 8 seconds')} onCancel={e=>{e.preventDefault();onClose();}} onClose={onClose}>
  <h2>{t('광고에 쓸 8초를 골라 주세요','Choose the 8 seconds for your ad')}</h2>
  <div className="own-clip-view"><video ref={video} src={picked.url} playsInline preload="auto" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} aria-label={t('고른 영상','Your video')}/>
   <button type="button" disabled={busy} data-playing={playing||undefined} aria-label={playing?t('멈추기','Pause'):t('고른 8초 보기','Play these 8 seconds')} onClick={toggle}>{playing?<Pause size={34}/>:<Play size={34} fill="currentColor"/>}</button></div>
  <div className="own-clip-strip" style={{'--w':Math.min(1,ownClipLimits.use/picked.seconds),'--at':from/picked.seconds} as CSSProperties}>
   <div aria-hidden="true">{Array.from({length:8},(_,i)=><span key={i} style={strip[i]?{backgroundImage:`url(${strip[i]})`}:undefined}/>)}</div>
   <input type="range" min={0} max={last} step={.1} value={from} disabled={busy||last<.1} aria-label={t('시작하는 때','Start')} aria-valuetext={t(`${clock(from)}부터 ${clock(until)}까지`,`${clock(from)} to ${clock(until)}`)} onChange={e=>setFrom(Number(e.target.value))}/></div>
  <p className="own-clip-time"><strong>{t(`${clock(from)}부터 ${clock(until)}까지`,`${clock(from)} to ${clock(until)}`)}</strong><span>{t(`전체 ${clock(picked.seconds)}`,`of ${clock(picked.seconds)}`)}</span></p>
  <p className="own-clip-help">{t('파란 네모를 손가락으로 밀어 고르고, ▶를 눌러 확인하세요.','Slide the blue box to choose, then press ▶ to check.')}</p>
  {failed&&<p className="fm-error" role="alert">{failed}</p>}
  {busy?<div className="fm-progress" role="status"><span>{t('고른 8초를 자르고 있어요. 이 화면을 켜 두세요.','Cutting your 8 seconds. Keep this page open.')} <b>{Math.round(progress*100)}%</b></span><progress max={1} value={progress}/></div>
   :<button type="button" className="fm-primary" onClick={()=>void use()}><Clapperboard size={19}/>{t('이 8초 쓰기','Use these 8 seconds')}</button>}
  <button type="button" disabled={busy} onClick={onOther}>{t('다른 영상 고르기','Choose another video')}</button>
  <button type="button" className="own-clip-close" onClick={onClose}>{t('취소','Cancel')}</button>
 </dialog>;
}
