import {useEffect,useRef,useState} from 'react';
import {Pause,Play} from 'lucide-react';
import {pageFonts} from './detail-page/fonts.ts';
import {movieWidth,movieHeight,prepareMovie,type PageMovie} from './detail-page/page-movie.ts';
import type {DetailPage} from './detail-page/schema.ts';

export function useMovie(page:DetailPage|undefined) {
  const [ready,setReady]=useState<{source:DetailPage;movie?:PageMovie}>();
  useEffect(()=>{
    setReady(undefined);
    if(!page)return;
    const ctl=new AbortController();
    let prepared:PageMovie|undefined;
    void pageFonts().then(fonts=>prepareMovie(page,ctl.signal,fonts)).then(movie=>{
      if(ctl.signal.aborted){movie.dispose();return;}
      prepared=movie;
      setReady({source:page,movie});
    }).catch(()=>{if(!ctl.signal.aborted)setReady({source:page});});
    return ()=>{ctl.abort();prepared?.dispose();};
  },[page]);
  return ready?.source===page?ready:undefined;
}

export function DetailMovie({movie,busy}:{movie:PageMovie;busy:boolean}){
  const ref=useRef<HTMLCanvasElement>(null);
  const position=useRef(0);
  const [time,setTime]=useState(0);
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    const g=ref.current?.getContext('2d',{alpha:false});
    if(!g)return;
    const start=performance.now()-position.current*1000;
    let id=0,last=-100;
    function tick(now:number){
      if(now-last>=1000/30){
        last=now;
        const t=Math.min(movie.seconds,Math.max(0,(now-start)/1000));
        movie.draw(g!,t);
        position.current=t;setTime(Math.floor(t*10)/10);
        if(t>=movie.seconds){setPaused(true);return;}
      }
      id=requestAnimationFrame(tick);
    }
    movie.draw(g,position.current);
    if(!busy&&!paused)id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  },[movie,busy,paused]);
  const seek=(t:number)=>{
    position.current=t;setTime(t);
    const g=ref.current?.getContext('2d');
    if(g)movie.draw(g,t);
  };
  const toggle=()=>{
    if(position.current>=movie.seconds)seek(0);
    setPaused(p=>!p);
  };
  return <div className="dcs-movie">
    <canvas ref={ref} width={movieWidth} height={movieHeight} aria-label={'상세페이지 전체 모션 · '+movie.label}/>
    <div className="dcs-transport">
      <button type="button" disabled={busy} onClick={toggle} aria-label={paused?'모션 재생':'모션 일시정지'}>
        {paused?<Play size={17} fill="currentColor"/>:<Pause size={17} fill="currentColor"/>}
      </button>
      <input aria-label="모션 재생 위치" type="range" min={0} max={movie.seconds} step={0.1} value={time}
        disabled={busy} onChange={e=>{setPaused(true);seek(e.currentTarget.valueAsNumber);}}/>
      <span>{Math.floor(time)} / {movie.seconds}초</span>
    </div>
    <p>{movie.label} · 전체 상세페이지</p>
  </div>;
}
