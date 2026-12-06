import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {Minus,Plus,X} from 'lucide-react';
import {useUiLanguage} from './ui-language';
import './image-review.css';

export function ImageReview({children,label,onClose,navigation,onPageChange}:{children:ReactNode;label:string;onClose:()=>void;navigation?:ReactNode;onPageChange?:(step:number)=>void}){
 const {t}=useUiLanguage(),dialog=useRef<HTMLDialogElement>(null),[zoom,setZoom]=useState(false);
 const touch=useRef<{x:number;y:number}|null>(null);
 useEffect(()=>{
  const element=dialog.current!,opener=document.activeElement as HTMLElement|null;element.showModal();
  const previous=document.body.style.overflow;document.body.style.overflow='hidden';
  const back=(event:Event)=>{if(!element.open)return;event.preventDefault();event.stopImmediatePropagation();onClose();};
  window.addEventListener('aiadcast-native-back',back,true);
  return()=>{element.close();document.body.style.overflow=previous;window.removeEventListener('aiadcast-native-back',back,true);if(opener?.isConnected)opener.focus({preventScroll:true});};
 },[]);
 useEffect(()=>{
  if(!onPageChange)return;
  function turnPage(event:KeyboardEvent){
   if(!dialog.current?.open||event.defaultPrevented||event.altKey||event.metaKey||event.ctrlKey)return;
   if(event.key!=='ArrowRight'&&event.key!=='ArrowLeft')return;
   event.preventDefault();
   onPageChange?.(event.key==='ArrowRight'?1:-1);
  }
  window.addEventListener('keydown',turnPage);
  return ()=>window.removeEventListener('keydown',turnPage);
 },[onPageChange]);
 return <dialog ref={dialog} className={navigation?'image-review-dialog has-pages':'image-review-dialog'} aria-label={label} onCancel={e=>{e.preventDefault();onClose();}}>
  <div className="image-review-toolbar"><strong>{label}</strong><button type="button" aria-label={zoom?t('축소','Zoom out'):t('확대','Zoom in')} onClick={()=>setZoom(v=>!v)}>{zoom?<Minus size={18}/>:<Plus size={18}/>} {zoom?'100%':'200%'}</button><button type="button" aria-label={t('확대 보기 닫기','Close enlarged view')} onClick={onClose}><X size={22}/></button></div>
  {navigation}
  <div className="image-review-scroll" onTouchStart={e=>{touch.current=!zoom&&onPageChange&&e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;}} onTouchCancel={()=>{touch.current=null;}} onTouchEnd={e=>{
    const start=touch.current,end=e.changedTouches[0];touch.current=null;
    if(!start||!end||zoom||!onPageChange)return;
    const dx=end.clientX-start.x,dy=end.clientY-start.y;
    if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5)onPageChange(dx<0?1:-1);
  }}><div className={`image-review-content${zoom?' zoomed':''}`}>{children}</div></div>
 </dialog>;
}
