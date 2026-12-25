import {useEffect} from 'react';
import {offerNextScreen} from './next-screen';

const isEditor=(n:Node)=>n instanceof HTMLElement&&n.matches('dialog.selective-editor');
/** 정밀 편집 창은 주소가 없는 창이다. 창이 열리고 닫히는 때를 알려 준다. */
export function watchPrecisionEditor(changed:(open:boolean)=>void){
 const seen=new MutationObserver(list=>{for(const m of list){if([...m.addedNodes].some(isEditor))changed(true);if([...m.removedNodes].some(isEditor))changed(false);}});
 seen.observe(document.body,{childList:true});return()=>seen.disconnect();
}
/** 정밀 편집 창을 닫은 뒤 앞으로 가기를 누르면 같은 사진의 편집 창을 다시 연다. 주문한 결과가 있으면 그 결과가 나온다. */
export function usePrecisionReturn(){
 useEffect(()=>{
  let button:HTMLElement|undefined,withdraw=()=>{};
  const clear=()=>{withdraw();withdraw=()=>{};};
  const clicked=(e:Event)=>{const b=e.target instanceof Element&&(e.target.closest<HTMLElement>('.precision-launch')??(e.type==='change'?e.target.closest('[data-precision-picker]')?.querySelector<HTMLElement>('.precision-launch'):null));if(b)button=b;};
  const stop=watchPrecisionEditor(open=>{
   clear();if(open||!button)return;
   const opener=button;
   withdraw=offerNextScreen(()=>{
    // 사진첩에서 고른 편집은 고르기 창 대신 남겨 둔 사진으로 연다.
    const again=opener.closest('[data-precision-picker]')?document.querySelector<HTMLElement>('[data-precision-kept] .precision-launch'):opener;
    again?.click();
   },true);
  });
  document.addEventListener('click',clicked,true);document.addEventListener('change',clicked,true);window.addEventListener('hashchange',clear);window.addEventListener('aiadcast-session-change',clear);
  return()=>{stop();clear();document.removeEventListener('click',clicked,true);document.removeEventListener('change',clicked,true);window.removeEventListener('hashchange',clear);window.removeEventListener('aiadcast-session-change',clear);};
 },[]);
}
