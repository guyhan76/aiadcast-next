import {useEffect,useRef,useState} from 'react';
import {useUiLanguage} from './ui-language';
import type {PreviewMove} from './motion-directions';

const ends=[0,3,6,8],total=8000;
type Pose=[scale:number,x:number,turn:number];
const css=([s,x,r]:Pose)=>`translateX(${x}%) scale(${s}) rotateY(${r}deg)`;
/** 장면 셋을 이어진 카메라 움직임 하나로 바꾼다. 마지막에는 처음 모습으로 돌아온다. */
export function previewFrames(moves:readonly PreviewMove[]):{offset:number;transform:string}[]{
 let at:Pose=[.92,0,0];const out=[{offset:0,transform:css(at)}],add=(time:number,next:Pose)=>{at=next;out.push({offset:time/8,transform:css(next)});};
 // 되풀이할 때 튀지 않게 마지막 0.8초에는 처음 모습으로 돌아온다.
 moves.forEach((move,i)=>{const a=ends[i],b=i===2?7.2:ends[i+1],mid=(a+b)/2;
  if(move==='closer')add(b,[Math.min(1.75,at[0]+.45),0,0]);
  else if(move==='turn'){const s=Math.max(1.05,Math.min(at[0],1.3));add(a+(b-a)*.35,[s,0,-24]);add(a+(b-a)*.8,[s,0,24]);add(b,[s,0,0]);}
  else if(move==='glide'){const s=Math.max(1.45,at[0]);add(a+(b-a)*.3,[s,13,0]);add(b,[s,-13,0]);}
  else if(move==='whole')add(mid,[.92,0,0]),add(b,[.92,0,0]);
  else add(b,at);
 });
 add(8,[.92,0,0]);
 return out;
}
/** 올린 사진으로 움직임만 보여 준다. AI를 부르지 않아 비용이 없다. */
export function MotionPreview({photo,moves,scenes}:{photo?:string;moves:readonly PreviewMove[];scenes:readonly string[]}){
 const {t}=useUiLanguage(),image=useRef<HTMLImageElement>(null),light=useRef<HTMLDivElement>(null),run=useRef<Animation[]>([]),[scene,setScene]=useState(-1),key=moves.join();
 const play=(repeat:boolean)=>{
  run.current.forEach(a=>a.cancel());if(!image.current||!light.current)return;
  setScene(0);
  const timing={duration:total,iterations:repeat?Infinity:1,easing:'linear'};
  const frames=previewFrames(moves).map(f=>({...f,easing:'ease-in-out'}));
  const sweep=moves.flatMap((m,i)=>m==='light'?[{offset:ends[i]/8,transform:'translateX(-130%)',opacity:1,easing:'ease-in-out'},{offset:(ends[i+1]-.05)/8,transform:'translateX(130%)',opacity:1},{offset:ends[i+1]/8,transform:'translateX(-130%)',opacity:0}]:[]);
  run.current=[image.current.animate(frames,timing),...(sweep.length?[light.current.animate(sweep,timing)]:[])];
 };
 useEffect(()=>{
  // 휴대폰에서 움직임 줄이기를 켰으면 눌렀을 때만 한 번 보여 준다.
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)play(true);
  const timer=setInterval(()=>{const a=run.current[0];if(!a||a.playState!=='running'){setScene(-1);return;}const time=Number(a.currentTime??0)%total/1000;setScene(time<3?0:time<6?1:2);},200);
  return()=>{clearInterval(timer);run.current.forEach(a=>a.cancel());run.current=[];};
 },[key,photo]);
 return <><button type="button" className="ma-preview" aria-label={t('움직임 미리보기 다시 재생','Replay the motion preview')} onClick={()=>play(!matchMedia('(prefers-reduced-motion: reduce)').matches)}>
   {photo&&<img ref={image} src={photo} alt=""/>}<div ref={light} className="ma-preview-light"/><span>{scene<0?t('▶ 누르면 움직여요','▶ Tap to see it move'):t('무료 움직임 미리보기','Free motion preview')}</span></button>
  <p className="ma-note ma-info"><b>{t('완성 영상이 아니에요.','This is not the finished video.')}</b> {moves.includes('action')?t('올린 사진으로 카메라 움직임만 보여 줘요. 사람·음식·물의 움직임과 배경은 실제 영상에서 만들어져요.','It shows camera movement on your photo. People, food, water and the background are made in the real video.'):t('올린 사진으로 움직임만 보여 줘요. 실제 영상은 배경과 조명이 새로 만들어져요.','It shows movement on your photo. The background and lighting are made in the real video.')}</p>
  <ol className="ma-scenes" aria-label={t('8초 동안 보여 줄 장면','What appears in 8 seconds')}>{scenes.map((s,i)=><li key={i} data-now={scene===i||undefined}><b>{['0~3','3~6','6~8'][i]}{t('초','s')}</b>{s}</li>)}</ol></>;
}
