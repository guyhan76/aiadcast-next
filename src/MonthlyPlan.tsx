import {useCallback,useEffect,useState} from 'react';
import {apiRequest} from './generation-client';
import {betaSession} from './beta-session';
import {pricingCatalog} from './pricing';
import {useUiLanguage} from './ui-language';
import './credit-offers.css';

export type MonthlyPlan={product:string;state:'active'|'grace'|'hold'|'paused'|'canceled';autoRenew:boolean;expiresAt:string;credits?:number;creditsUntil?:string};
export const planOf=(product?:string)=>pricingCatalog.plans.find(plan=>plan.playProduct===product);

// undefined while unknown, null when the member has no monthly plan.
export function useMonthlyPlan(){
 const token=betaSession()?.token,[plan,setPlan]=useState<MonthlyPlan|null>(),[failed,setFailed]=useState(false);
 const load=useCallback(async(active:()=>boolean=()=>true)=>{
  if(!token)return;
  try{
   const {subscription}=await apiRequest<{subscription:MonthlyPlan|null}>('/api/membership/subscription');
   if(active()&&token===betaSession()?.token){setPlan(planOf(subscription?.product)?subscription:null);setFailed(false);}
  }catch{if(active())setFailed(true);}
 },[token]);
 useEffect(()=>{
  let mounted=true;const active=()=>mounted;
  setPlan(undefined);setFailed(false);void load(active);
  // Members cancel or fix a payment in Google Play and then come back to this screen.
  const refresh=()=>{if(document.visibilityState==='visible')void load(active);};
  document.addEventListener('visibilitychange',refresh);window.addEventListener('aiadcast-credit-refresh',refresh);
  return()=>{mounted=false;document.removeEventListener('visibilitychange',refresh);window.removeEventListener('aiadcast-credit-refresh',refresh);};
 },[load]);
 return {plan,failed,reload:()=>void load()};
}
export function usePlanDate(){
 const {language}=useUiLanguage();
 return (value:string)=>new Intl.DateTimeFormat(language==='ko'?'ko-KR':'en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'}).format(new Date(value));
}
export function MonthlyPlanCard({plan}:{plan?:MonthlyPlan|null}){
 const {t}=useUiLanguage(),date=usePlanDate(),offer=planOf(plan?.product);
 if(!plan||!offer)return null;
 const when=date(plan.expiresAt),failing=plan.state==='grace'||plan.state==='hold',ended=!plan.autoRenew;
 const link='https://play.google.com/store/account/subscriptions?sku='+plan.product+'&package=com.selluplabs.aiadcast.next';
 return <section className="plan-card" aria-label={t('이용 중인 월 요금제','Your monthly plan')}>
  <h2>{t(offer.ko+' 월 요금제',offer.en+' monthly plan')}</h2>
  {failing?<p role="alert">{t('이번 달 결제가 되지 않았습니다. Google Play에서 결제수단을 확인해 주세요. 결제되면 월 크레딧 '+offer.credits+'개로 새로 시작합니다. 따로 추가한 크레딧은 그대로 있습니다.','This month’s payment did not go through. Check your payment method in Google Play. You get '+offer.credits+' new plan credits after payment. Credits you added separately are unchanged.')}</p>
   :plan.state==='paused'?<p>{t('자동 결제를 잠시 멈춘 상태입니다.','Automatic payment is paused.')}</p>
   :ended?<p>{t('자동 결제를 해지했습니다. '+when+'부터 결제되지 않습니다.','Automatic payment is off. You will not be charged from '+when+'.')}</p>
   :<p>{t('다음 결제일 '+when+' · 매월 '+offer.credits+'크레딧','Next payment '+when+' · '+offer.credits+' credits each month')}</p>}
  {plan.credits!==undefined&&plan.creditsUntil&&<p>{t('남은 월 크레딧 '+plan.credits+'개 · '+date(plan.creditsUntil)+' 결제일 전까지 사용',plan.credits+' plan credits left · use before '+date(plan.creditsUntil))}</p>}
  <a className="wallet-button wallet-secondary" href={link} target="_blank" rel="noreferrer">{failing?t('결제수단 변경 · 해지','Change payment or cancel'):plan.state==='paused'||ended?t('Google Play에서 다시 켜기','Turn on in Google Play'):t('해지 · 결제수단 변경','Cancel or change payment')}</a>
 </section>;
}
