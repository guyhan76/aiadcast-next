import {storageNamespace} from './beta-session';

/** 뒤로·앞으로 가기로 돌아왔을 때 그 화면에서 보던 작업을 다시 열기 위한 표시. 방문 기록 한 칸마다 따로 남고, 작업 내용은 담지 않는다. */
type Screen={page:string;id:string;view:string};
const pageOf=()=>location.hash.slice(1).split('?')[0];
export function screenMemory(page:string):Screen|undefined{
 const kept=history.state?.aiadcastScreen;
 return kept?.scope===storageNamespace()&&kept.page===page&&pageOf()===page&&typeof kept.id==='string'?kept:undefined;
}
export function rememberScreen(page:string,id:string,view=''){
 if(pageOf()!==page)return;// 이미 다른 화면으로 옮겨 갔으면 남기지 않는다.
 history.replaceState({...history.state,aiadcastScreen:{scope:storageNamespace(),page,id,view}},'');
}
export function forgetScreen(page:string){if(screenMemory(page))history.replaceState({...history.state,aiadcastScreen:undefined},'');}
