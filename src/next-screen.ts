import {useSyncExternalStore} from 'react';

/** 방문 기록에 앞 화면이 없어도(앱을 다시 열었거나 앞 단계로 돌아온 경우) 앞으로 가기로 열 수 있는, 이미 만들어 둔 화면. */
type Open=()=>void;
let next:Open|undefined;
const listeners=new Set<()=>void>();
const set=(open:Open|undefined)=>{next=open;listeners.forEach(f=>f());};
/** 앞으로 가기를 맡고, 화면을 떠날 때 부를 해제 함수를 돌려준다. */
export function offerNextScreen(open:Open){set(open);return()=>{if(next===open)set(undefined);};}
export const useNextScreen=()=>useSyncExternalStore(f=>{listeners.add(f);return()=>{listeners.delete(f);};},()=>next);
