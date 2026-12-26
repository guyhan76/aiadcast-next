import {apiIdentity,configuredApiOrigin} from './api-origin';
export type BetaSession={token:string;expires:number;user:{id:string;label:string;role?:'member'|'admin'};origin?:string;formSession?:string};
const key='aiadcast.beta-session';
// 휴대폰 앱은 닫히면 창 저장(sessionStorage)이 사라져 열 때마다 다시 로그인해야 했다.
// 앱 전용 저장에도 함께 두어 로그인을 잇는다. 여러 사람이 쓸 수 있는 웹 브라우저는 창을 닫으면 끝난다.
const keeps=()=>'AiadcastNative' in window;
function stored():string|null{
 const now=sessionStorage.getItem(key);
 if(now!==null||!keeps())return now;
 const kept=localStorage.getItem(key);
 if(kept!==null)sessionStorage.setItem(key,kept);
 return kept;
}
export function betaSession():BetaSession|null {try{const s=JSON.parse(stored()??'null');return s&&/^[A-Za-z0-9_-]{43}$/.test(s.token)&&/^[A-Za-z0-9_-]{8,100}$/.test(s.user?.id)&&typeof s.user.label==='string'&&Number.isFinite(s.expires)&&s.expires>Date.now()&&(s.origin?s.origin===apiIdentity():!configuredApiOrigin())?s:null;}catch{return null;}}
export function setBetaSession(s:BetaSession|null,returnPage='home',resumeDraft=false){
 if(s){
  const previous=betaSession();
  // The dedicated recovery page explicitly resumes this account’s saved work.
  const freshLogin=returnPage==='home'&&!resumeDraft&&location.hash!=='#account-recovery';
  const formSession=previous?.user.id===s.user.id ? previous.formSession :
   freshLogin ? crypto.randomUUID() : undefined;
  const value=JSON.stringify({...s,origin:apiIdentity(),formSession});
  sessionStorage.setItem(key,value);
  // 저장 공간이 없어도 로그인 자체는 된다. 이전 계정의 기록이 남지 않게 먼저 지운다.
  try{localStorage.removeItem(key);if(keeps())localStorage.setItem(key,value);}catch{}
 }else{sessionStorage.removeItem(key);try{localStorage.removeItem(key);}catch{}}
 window.dispatchEvent(new CustomEvent('aiadcast-session-change',{detail:{returnPage}}));
}
export function accountNamespace(id:string){const origin=apiIdentity()==='local-demo://device'?'local-demo://device':configuredApiOrigin();return origin?id+'@'+encodeURIComponent(origin):id;}
export function storageNamespace(){const s=betaSession();return s?accountNamespace(s.user.id):'guest';}


// Expiration is local UI invalidation, not a server logout or data deletion.
export function watchSessionExpiry(onExpired:()=>void){
 let timer:ReturnType<typeof setTimeout>|undefined;
 const check=()=>{
  clearTimeout(timer);
  const session=betaSession();
  if(!session){onExpired();return;}
  timer=setTimeout(check,Math.min(2147483647,Math.max(1,session.expires-Date.now())));
 };
 check();window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
 return()=>{clearTimeout(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
}
