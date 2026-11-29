import {useEffect,useRef,useState} from 'react';
import {Play,Pause,RotateCcw} from 'lucide-react';
import {loadVideoScene,type LoadedVideoScene} from './video-compose';
import {createShortformOverlay,drawShortformFrame,shortformFonts} from './shortform-canvas';
import {shortformDuration,shortformOutputSize,type ShortformDraft} from './shortform';
import {shortformFrameCounts,shortformFps} from './shortform-timing';
import {useUiLanguage} from './ui-language';

export function ShortformPreview({draft,variant='reels'}:{draft:ShortformDraft;variant?:'feed'|'reels'}) {
  const {t}=useUiLanguage();
  const canvas=useRef<HTMLCanvasElement>(null),scenes=useRef<LoadedVideoScene[]>([]),layers=useRef<HTMLCanvasElement[]>([]);
  const frame=useRef(0),cursor=useRef(0),active=useRef(-1),playStarted=useRef(0),running=useRef(false),live=useRef(draft);
  const [ready,setReady]=useState(false),[playing,setPlaying]=useState(false),[time,setTime]=useState(0),[error,setError]=useState('');
  live.current=draft;
  const duration=shortformDuration(draft),size=shortformOutputSize(draft.format);
  function pause(){
    running.current=false;setPlaying(false);cancelAnimationFrame(frame.current);
    scenes.current.forEach(scene=>{if(scene.visual instanceof HTMLVideoElement)scene.visual.pause();});
  }
  function paint(at:number,play:boolean) {
    const current=live.current,ctx=canvas.current?.getContext('2d');if(!ctx)return;
    const seconds=shortformFrameCounts(current.sources.map(source=>Number.isFinite(source.duration)&&source.duration>=0&&source.duration<=30?source.duration:0)).map(frames=>frames/shortformFps);
    let index=0,offset=0;
    for(let i=0;i<current.sources.length-1;i++){
      if(at<offset+seconds[i])break;
      offset+=seconds[i];index=i+1;
    }
    const source=current.sources[index],scene=scenes.current[index],progress=source&&seconds[index]?(at-offset)/Math.max(1/shortformFps,seconds[index]-1/shortformFps):0;
    if(index!==active.current){
      scenes.current.forEach(item=>{if(item.visual instanceof HTMLVideoElement)item.visual.pause();});
      active.current=index;
      if(scene?.visual instanceof HTMLVideoElement){
        const video=scene.visual;
        video.currentTime=(source?.start??0)+Math.max(0,at-offset);video.muted=!current.sound;
        if(play)void video.play().catch(()=>{pause();setError(t('미리보기 재생을 시작하지 못했어요. 다시 눌러 주세요.','Could not play the preview. Try again.'));});
      }
    }
    drawShortformFrame(ctx,current,index,scene?.visual,progress,layers.current[index]);
  }
  useEffect(()=>{
    pause();cursor.current=0;active.current=-1;setTime(0);setReady(false);setError('');
    const controller=new AbortController(),resources:LoadedVideoScene[]=[];
    void (async()=>{
      try {
        await shortformFonts(draft,controller.signal);controller.signal.throwIfAborted();
        layers.current=(draft.sources.length?draft.sources:[undefined]).map((_,index)=>createShortformOverlay(draft,index));
        for(const source of draft.sources){
          const scene=await loadVideoScene({kind:source.kind,name:source.name,media:source.file},controller.signal);
          if(controller.signal.aborted){scene.dispose();return;}
          resources.push(scene);
          if(scene.visual instanceof HTMLVideoElement){
            scene.visual.currentTime=source.start;
            scene.visual.addEventListener('seeked',()=>{if(!controller.signal.aborted&&!running.current)paint(cursor.current,false);});
          }
        }
        if(controller.signal.aborted)return;
        scenes.current=resources;paint(0,false);setReady(resources.length>0);
      }catch(error){if(!controller.signal.aborted)setError(error instanceof Error&&error.message==='SHORTFORM_TEXT_OVERFLOW'?t('문구가 화면에 모두 들어가도록 조금 줄여 주세요.','Shorten the copy to fit the frame.'):t('미리보기를 열 수 없어요. 자료를 확인해 주세요.','Could not load the preview. Check your files.'));}
    })();
    return()=>{controller.abort();running.current=false;cancelAnimationFrame(frame.current);resources.forEach(resource=>resource.dispose());scenes.current=[];};
  },[draft]);
  function start(){
    if(!ready||!Number.isFinite(duration)||duration<=0)return;
    if(cursor.current>=duration){cursor.current=0;active.current=-1;}
    running.current=true;setPlaying(true);setError('');active.current=-1;
    playStarted.current=performance.now()-cursor.current*1000;
    const tick=(now:number)=>{
      if(!running.current)return;
      const at=Math.min(duration,(now-playStarted.current)/1000);cursor.current=at;setTime(at);
      try {paint(at,true);}catch{pause();return;}
      if(at>=duration){pause();return;}
      frame.current=requestAnimationFrame(tick);
    };
    tick(performance.now());
  }
  function seek(at:number){
    pause();cursor.current=at;active.current=-1;setTime(at);
    try{paint(at,false);}catch{/* The input message explains invalid copy. */}
  }
  return <div className="sf-preview-player">
    <canvas ref={canvas} width={size.width} height={size.height} role="img" aria-label={variant==='feed'?t('피드 모션 미리보기','Feed motion preview'):draft.format==='4:5'?t('캐러셀 카드 미리보기','Carousel card preview'):t('숏폼 영상 구성 미리보기','Short-form composition preview')} style={{display:'block',width:'100%',height:'auto',aspectRatio:`${size.width} / ${size.height}`,background:'#fff',borderRadius:16}}/>
    <div className="sf-preview-controls" style={{display:'flex',alignItems:'center',gap:8,marginTop:12}}>
      <button type="button" disabled={!ready} onClick={playing?pause:start} aria-label={playing?t('미리보기 일시정지','Pause preview'):t('미리보기 재생','Play preview')}>{playing?<Pause size={18}/>:<Play size={18}/>}</button>
      <button type="button" disabled={!ready} onClick={()=>seek(0)} aria-label={t('미리보기 처음으로','Restart preview')}><RotateCcw size={18}/></button>
      <input type="range" style={{minWidth:0,flex:1}} min={0} max={Number.isFinite(duration)?Math.max(.1,duration):1} step={.1} value={Number.isFinite(duration)?Math.min(time,Math.max(.1,duration)):0} disabled={!ready} aria-label={t('미리보기 재생 위치','Preview position')} onChange={event=>seek(Number(event.target.value))}/>
      <span style={{fontSize:12,whiteSpace:'nowrap'}}>{time.toFixed(1)} / {Number.isFinite(duration)?duration.toFixed(1):'0'}s</span>
    </div>
    {error&&<p role="status">{error}</p>}
  </div>;
}
