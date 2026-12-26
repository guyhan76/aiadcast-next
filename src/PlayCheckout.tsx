import {PurchaseRefundReceipt,RefundNotice} from './RefundNotice';
import {useEffect,useState} from 'react';
import {useNativeVersion} from './app-version';
import {ApiRequestFailure,apiRequest} from './generation-client';
import {betaSession} from './beta-session';
import {rememberLoginDestination} from './login-navigation';
import {useUiLanguage} from './ui-language';
import {CreditOffers,CreditRates} from './CreditOffers';
import {checkoutOffers,pricingCatalog} from './pricing';
import {MonthlyPlanCard,planOf,useMonthlyPlan,usePlanDate} from './MonthlyPlan';

export const playPackage = 'com.selluplabs.aiadcast.next';
// 서버(play-billing.mjs)는 이 상품 영수증에 100크레딧을 지급한다.
const LEGACY_PLAY_PRODUCT = 'credits_100';
const defaultTopup = pricingCatalog.packs.find(pack=>pack.credits===100) ?? pricingCatalog.packs[0];
type Account = {enabled:boolean;accountId:string;policyAccountId?:string};
type Product = {id:string;price:string};
type Status = 'pending'|'paid'|'verifying'|'retry'|'cancelled'|'error'|'ineligible'|'checking'|'empty'|'lookupFailed'|'elsewhere';
type PurchaseTerms={orderNo:string;ads:number;purchasedAt:string;currency:string;paid:string};
type Receipt = {state:'paid';grantedCredits:number;balance:number;policyReceipt?:PurchaseTerms}|{state:'pending'};
type NativeEvent = {type:'catalog';products:Product[];plans?:Product[]}|{type:'purchase';token:string;account:string;kind?:'subscription'}|
  {type:'pending';account:string}|{type:'cancelled'|'error'|'plan-elsewhere'}|{type:'restore-result';requestId:string;ok:boolean};
function native(type:string, params:Record<string,string>={}) {
  const bridge=(window as Window & {AiadcastNative?:{postMessage:(s:string)=>void}}).AiadcastNative;
  if(!bridge) return false;
  bridge.postMessage(JSON.stringify({type,...params}));
  return true;
}
const CATALOG_KEY='aiadcast.play-catalog';
const sellable=(products:Product[])=>products.filter(p=>p.id===LEGACY_PLAY_PRODUCT||pricingCatalog.packs.some(pack=>'topup_'+pack.credits===p.id));
// 마지막으로 받은 Google Play 가격. 화면에 먼저 보여 주기만 하고, 결제는 새로 받은 가격으로만 연다.
function rememberCatalog(products:Product[],plans:Product[]=[]){try{localStorage.setItem(CATALOG_KEY,JSON.stringify([...sellable(products),...plans.filter(p=>planOf(p.id))]));}catch{/* Storage is optional. */}}
function rememberedCatalog():Product[]|undefined{
  try{
    const saved:unknown=JSON.parse(localStorage.getItem(CATALOG_KEY)??'null');
    return Array.isArray(saved)?saved.filter((p):p is Product=>typeof p?.id==='string'&&typeof p.price==='string'):undefined;
  }catch{return undefined;}
}
function notify(status:Status, balance?:number,policyReceipt?:PurchaseTerms) {
  window.dispatchEvent(new CustomEvent('aiadcast-play-status',{detail:{status,balance,policyReceipt}}));
}

// Restore completed purchases on sign-in and startup, including purchases completed while the app was closed.
export function PlayPurchaseRecovery(){
  const version=useNativeVersion();
  useEffect(()=>{
    if(version?.packageName!==playPackage) return;
    let active=true,account:Account|undefined,owner:string|undefined,epoch=0;
    let running=new Set<string>();
    const interrupted=new Map<string,boolean>();
    function restore(requestId?:string){
      if(requestId && running.size)notify('verifying');
      // Play may already have consumed a purchase whose verification response was lost.
      for(const [purchaseToken,plan] of interrupted)void verify(purchaseToken,plan);
      native('play-restore',requestId?{requestId}:{});
    }
    async function recover(event?:Event){
      const token=betaSession()?.token;
      const requestId=event?.type==='aiadcast-play-recover'?(event as CustomEvent<{requestId?:string}>).detail?.requestId:undefined;
      if(requestId && token && token===owner && account?.enabled){restore(requestId);return;}
      const request=++epoch;
      if(token!==owner){owner=token;account=undefined;running=new Set();interrupted.clear();}
      if(!token)return;
      try {
        const info=await apiRequest<Account>('/api/checkout/play/account');
        if(!active||owner!==token||token!==betaSession()?.token)return;
        if(request===epoch||!account&&requestId)account=info;
        if((request===epoch||requestId)&&account?.enabled)restore(requestId);
      } catch { if(active && request===epoch) notify('retry'); }
    }
    // unclaimed: a plan restarted in the Play Store app names no member, so it may not be ours.
    async function verify(token:string,plan=false,unclaimed=false){
      if(running.has(token))return;
      const session=owner,inFlight=running;
      const current=()=>active&&inFlight===running&&session===betaSession()?.token;
      inFlight.add(token);
      try {
        if(!unclaimed)notify('verifying');
        const receipt=await apiRequest<Receipt>(plan?'/api/membership/subscription/verify':'/api/checkout/play/verify',{token});
        if(!current())return;
        interrupted.delete(token);
        if(receipt.state==='paid'){
          window.dispatchEvent(new Event('aiadcast-credit-refresh'));
          notify('paid',receipt.balance,receipt.policyReceipt);
        }else{
          notify('pending');
        }
      } catch(error){
        if(!current())return;
        if(error instanceof ApiRequestFailure&&[400,403,409].includes(error.status)){
          interrupted.delete(token);
          if(!unclaimed)notify('ineligible');
        }else if(!unclaimed){
          interrupted.set(token,plan);
          notify('retry');
        }
      } finally{inFlight.delete(token);}
    }
    function receive(event:Event){
      const detail=(event as CustomEvent<NativeEvent>).detail;
      if(detail?.type==='catalog')rememberCatalog(detail.products,detail.plans);
      if(!detail||!account?.enabled||owner!==betaSession()?.token)return;
      const plan=detail.type==='purchase'&&detail.kind==='subscription';
      if(plan&&!detail.account&&detail.token){void verify(detail.token,true,true);return;}
      const matches='account' in detail&&typeof detail.account==='string'&&[account.accountId,account.policyAccountId].includes(detail.account);
      if(!matches)return;
      if(detail.type==='pending')notify('pending');
      if(detail.type==='purchase'&&typeof detail.token==='string'&&detail.token)void verify(detail.token,plan);
    }
    const visible=()=>{if(document.visibilityState==='visible')void recover();};
    window.addEventListener('aiadcast-play',receive);
    window.addEventListener('aiadcast-session-change',recover);
    window.addEventListener('aiadcast-play-recover',recover);
    window.addEventListener('online',recover);
    document.addEventListener('visibilitychange',visible);
    // 이용권 화면을 열기 전에 가격을 미리 받아 둔다.
    native('play-catalog');
    void recover();
    return ()=>{active=false;window.removeEventListener('aiadcast-play',receive);window.removeEventListener('aiadcast-session-change',recover);window.removeEventListener('aiadcast-play-recover',recover);window.removeEventListener('online',recover);document.removeEventListener('visibilitychange',visible);};
  },[version?.packageName]);
  return null;
}

export function PlayCheckoutPage({preserve,returnPage}:{preserve:()=>Promise<void>;returnPage:string}){
  const {t}=useUiLanguage(),session=betaSession();
  const [account,setAccount]=useState<Account>(),[products,setProducts]=useState<Product[]>();
  const [check,setCheck]=useState<{owner:string;id:string}>();
  const requestId=check && check.owner===session?.token?check.id:undefined;
  const [agreed,setAgreed]=useState(false),[policyReceipt,setPolicyReceipt]=useState<PurchaseTerms>();
  const [plans,setPlans]=useState<Product[]>(),[choice,setChoice]=useState<string>();
  const {plan:current,failed:planFailed,reload:reloadPlan}=useMonthlyPlan(),planDate=usePlanDate();
  const [remembered]=useState(rememberedCatalog),[waited,setWaited]=useState(false);
  const billingOff=account?.enabled===false;
  // Older apps and a store without plans sell credit packs only.
  const shownPlans=billingOff?undefined:products?plans:remembered?.filter(p=>planOf(p.id));
  const offer=choice??(shownPlans?.length?'plan-plus-monthly':defaultTopup.id);
  const topup=pricingCatalog.packs.find(p=>p.id===offer)??defaultTopup;
  // 앱 버전에 따라 topup_* 대신 예전 상품(credits_100)을 팔 수 있다. 앱이 알려 준 상품 목록으로 판단한다.
  const playProduct=(credits:number,from=products)=>from?.find(p=>p.id==='topup_'+credits)??(credits===100?from?.find(p=>p.id===LEGACY_PLAY_PRODUCT):undefined);
  const monthly=shownPlans?.length?checkoutOffers.find(o=>o.id===offer&&o.period==='monthly'):undefined;
  const planProduct=(credits:number,from=plans)=>from?.find(p=>p.id===pricingCatalog.plans.find(plan=>plan.credits===credits)?.playProduct);
  const planPrice=(credits:number)=>planProduct(credits,shownPlans)?.price;
  const currentPlan=planOf(current?.product);
  // One member keeps one plan: buying beside a plan with a payment problem could bill twice later.
  const planBlocked=current===undefined||Boolean(currentPlan&&(['grace','hold','paused'].includes(current!.state)||currentPlan.credits===monthly?.credits));
  const playPrice=(credits:number)=>billingOff?undefined:playProduct(credits,products??remembered)?.price;
  // Consent and payment open only with the live price. The shown one may be remembered.
  const price=(monthly?planProduct(monthly.credits):playProduct(topup.credits))?.price;
  const shownPrice=monthly?planPrice(monthly.credits):playPrice(topup.credits);
  const [busy,setBusy]=useState(false),[status,setStatus]=useState<Status>(),[balance,setBalance]=useState<number>();
  useEffect(()=>{
    let active=true,awaiting=Boolean(requestId);
    const hasCatalog=Boolean(requestId&&account?.enabled&&products?.length);
    if(!hasCatalog){setAccount(undefined);setProducts(undefined);setPlans(undefined);}
    setAgreed(false);setPolicyReceipt(undefined);setStatus(awaiting?'checking':undefined);setBalance(undefined);setBusy(awaiting);
    if(!session)return;
    const current=()=>active && session.token===betaSession()?.token;
    const timer=requestId?window.setTimeout(()=>finishCheck('lookupFailed'),20000):undefined;
    function stopWaiting(){awaiting=false;window.clearTimeout(timer);}
    function finishCheck(outcome:Status|undefined){
      if(!awaiting||!current())return;
      stopWaiting();setBusy(false);setStatus(outcome);
    }
    function receive(event:Event){
      if(!current())return;
      const detail=(event as CustomEvent<NativeEvent>).detail;
      if(detail?.type==='restore-result'&&detail.requestId===requestId)finishCheck(detail.ok?'empty':'lookupFailed');
      if(detail?.type==='catalog'){setProducts(sellable(detail.products));setPlans(detail.plans?.filter(p=>planOf(p.id)));}
      if(!awaiting&&(detail?.type==='cancelled'||detail?.type==='error')){setBusy(false);setStatus(detail.type);}
      if(!awaiting&&detail?.type==='plan-elsewhere'){setBusy(false);setStatus('elsewhere');}
    }
    function update(event:Event){
      if(!current())return;
      const v=(event as CustomEvent<{status:Status;balance?:number;policyReceipt?:PurchaseTerms}>).detail;
      stopWaiting();setStatus(v.status);setPolicyReceipt(v.policyReceipt);setBusy(v.status==='verifying');if(v.balance!==undefined)setBalance(v.balance);
    }
    window.addEventListener('aiadcast-play',receive);window.addEventListener('aiadcast-play-status',update);
    void apiRequest<Account>('/api/checkout/play/account').then(info=>{
      if(!current())return;
      setAccount(info);
      if(!info.enabled){setProducts(undefined);finishCheck(undefined);return;}
      if(!hasCatalog&&!native('play-catalog')){if(awaiting)finishCheck('lookupFailed');else setStatus('error');return;}
      window.dispatchEvent(new CustomEvent('aiadcast-play-recover',{detail:{requestId}}));
    }).catch(()=>{if(current()){if(awaiting)finishCheck('lookupFailed');else if(!requestId)setStatus('error');}});
    return ()=>{active=false;stopWaiting();window.removeEventListener('aiadcast-play',receive);window.removeEventListener('aiadcast-play-status',update);};
  },[session?.token,requestId]);
  useEffect(()=>{setAgreed(false);},[price,offer]);
  async function buy(){
    if(!session){await preserve();rememberLoginDestination('checkout');location.hash='login';return;}
    if(busy||!agreed||!account?.policyAccountId||!account.enabled||!price||monthly&&planBlocked)return;
    setAgreed(false);setBusy(true);setStatus(undefined);
    const product=monthly?planProduct(monthly.credits):playProduct(topup.credits);
    if(!product||!native(monthly?'play-subscribe':'play-buy',{product:product.id,account:account.policyAccountId,...(monthly?{current:current?.product??''}:{})})){setStatus('error');setBusy(false);}
  }
  const loading=Boolean(session)&&!products&&!billingOff&&!waited&&status!=='error'&&status!=='lookupFailed';
  useEffect(()=>{
    if(!loading)return;
    const timer=window.setTimeout(()=>setWaited(true),15000);
    return ()=>window.clearTimeout(timer);
  },[loading]);
  const messages:Record<Status,string>={
    checking:t('Google Play 구매 내역을 확인하고 있습니다.','Checking your Google Play purchases.'),
    empty:t('새로 복원할 구매가 없습니다.','There are no new purchases to restore.'),
    lookupFailed:t('구매 내역을 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.','Could not check your purchases. Please try again.'),
    pending:t('결제 대기 중입니다. 승인 후 크레딧이 지급됩니다.','Payment is pending. Credits are added after approval.'),
    paid:t('구매를 확인했습니다.','Purchase confirmed.'),verifying:t('Google Play 구매를 확인하고 있습니다.','Verifying your Google Play purchase.'),
    retry:t('구매 확인이 지연되고 있습니다. 결제 내역을 다시 확인해 주세요.','Verification is delayed. Check your purchases again.'),
    ineligible:t('이 구매로 이용권을 지급할 수 없습니다. Google Play의 구매 계정과 주문 상태를 확인해 주세요.','These credits could not be granted. Check the purchasing account and order status in Google Play.'),
    elsewhere:t('이용 중인 월 요금제를 이 휴대폰에서 찾지 못했습니다. Play 스토어에서 처음 결제한 Google 계정으로 바꾼 뒤 다시 시도해 주세요.','Your monthly plan was not found on this phone. Switch the Play Store to the Google account that bought it, then try again.'),
    cancelled:t('결제를 취소했습니다.','Purchase canceled.'),error:t('Google Play에 연결하지 못했습니다.','Could not connect to Google Play.')
  };
  if(status==='paid'&&policyReceipt)return <section className="account-page checkout-page">
    <h1>{t('결제 완료','Payment complete')}</h1>
 <CreditRates/><p role="status">{messages.paid} {balance!==undefined&&t('잔액 '+balance+' 크레딧','Balance: '+balance+' credits')}</p>
    <section className="checkout-summary"><h2>{t('구매 영수증','Purchase receipt')}</h2><p>{t('판매자 셀업랩스 · 결제처 Google Play','Sellup Labs · Google Play')}</p><p>{t('주문번호','Order number')} {policyReceipt.orderNo}</p><p>{new Date(policyReceipt.purchasedAt).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} · {policyReceipt.ads*10}{t('크레딧',' credits')} · {new Intl.NumberFormat(undefined,{style:'currency',currency:policyReceipt.currency}).format(Number(policyReceipt.paid)/1e9)}</p><PurchaseRefundReceipt key={policyReceipt.orderNo} orderNo={policyReceipt.orderNo}/></section>
    <a className="primary-action" href={returnPage==='video'?'#video':'#credits'}>{returnPage==='video'?t('영상 만들기 계속','Continue making video'):t('내 이용권 보기','View my credits')}</a>
    <button className="wallet-button wallet-secondary" onClick={()=>{setStatus(undefined);setPolicyReceipt(undefined);setAgreed(false);}}>{t('다른 이용권 구매','Make another purchase')}</button>
  </section>;
  return <section className="account-page checkout-page"><a className="page-back" href={'#'+returnPage}>{t('돌아가기','Back')}</a><h1>{shownPlans?.length?t('요금제와 크레딧','Plans and credits'):t('크레딧 충전','Top up credits')}</h1>
    <MonthlyPlanCard plan={current}/>
    {session&&billingOff&&!status&&<p>{t('Google Play 결제 준비 중입니다.','Google Play billing is not available yet.')}</p>}
    <CreditOffers value={offer} playPrice={playPrice} playPlanPrice={shownPlans?.length?planPrice:undefined} currentCredits={currentPlan?.credits} loading={loading} disabled={busy} change={id=>{setChoice(id);setAgreed(false);}}/>
    {monthly&&<ul className="plan-terms"><li>{t('매월 자동으로 결제됩니다. 표시된 금액은 부가세를 포함합니다.','You are charged automatically every month. Prices include Korean VAT.')}</li>
     <li>{t('월 크레딧은 결제일마다 새로 시작합니다. 다 쓰지 못한 월 크레딧은 다음 결제일에 사라집니다.','Plan credits start afresh on each payment date. Unused plan credits end on the next payment date.')}</li>
     <li>{t('월 크레딧을 먼저 쓰고, 따로 추가한 크레딧은 사라지지 않습니다.','Plan credits are used first. Credits you add separately do not end.')}</li>
     <li>{t('다음 결제일 전에 Google Play에서 언제든 해지할 수 있습니다.','Cancel any time in Google Play before the next payment date.')}</li></ul>}
    {monthly&&!planBlocked&&currentPlan&&price&&<p className="plan-change"><strong>{monthly.credits>currentPlan.credits
     ?t('지금 '+price+'이 결제되고 '+monthly.credits+'크레딧이 바로 들어옵니다. 기존 요금제에서 남은 금액을 날짜로 바꿔 다음 결제일을 늦춰 드리고, 지금 남은 월 크레딧도 그날까지 쓸 수 있습니다.','You pay '+price+' now and get '+monthly.credits+' credits right away. The unused value of your current plan is converted into extra days before the next payment, and your remaining plan credits last until then.')
     :t('지금은 결제되지 않습니다. 다음 결제일('+planDate(current!.expiresAt)+')부터 매월 '+price+'이 결제되고 '+monthly.credits+'크레딧이 들어옵니다.','Nothing is charged now. From '+planDate(current!.expiresAt)+' you pay '+price+' and get '+monthly.credits+' credits each month.')}</strong></p>}
    {monthly&&planFailed&&current===undefined&&<p role="alert">{t('이용 중인 요금제를 확인하지 못했습니다.','Could not check your current plan.')} <button className="guest-link" onClick={reloadPlan}>{t('다시 확인','Check again')}</button></p>}

    <RefundNotice compact/>
    {session&&(account?.enabled||loading)&&<label className="checkout-consent"><input type="checkbox" checked={agreed} disabled={busy||!price||!account?.enabled||Boolean(monthly&&planBlocked)} onChange={e=>setAgreed(e.target.checked)}/>{monthly?t('매월 자동 결제·금액·크레딧 기한·환불 조건 확인','I confirm the monthly charge, price, credit end date and refund terms.'):t('수량·금액·환불 조건 확인','I confirm the quantity, price and refund terms.')}</label>}
    {(!session||account?.enabled||loading)&&<button className="primary-action" disabled={Boolean(session)&&(!price||!agreed||Boolean(monthly&&planBlocked)||!account?.policyAccountId||busy||status==='retry')} onClick={()=>void buy()}>
      {!session?t('로그인하고 계속','Sign in to continue'):monthly&&currentPlan?.credits===monthly.credits?['grace','hold'].includes(current!.state)?t('결제 확인이 필요한 요금제','Payment needs attention'):t('이용 중인 요금제','Your current plan'):monthly&&shownPrice?t('월 '+shownPrice+' 정기 결제','Subscribe for '+shownPrice+' / month'):shownPrice?shownPrice+' · '+t('Google Play 결제','Pay with Google Play'):t('Google Play 결제','Pay with Google Play')}</button>}
    {status&&<p role="status">{messages[status]} {status==='paid'&&balance!==undefined&&t('잔액 '+balance+' 크레딧','Balance: '+balance+' credits')}</p>}
    {(status==='empty'||status==='lookupFailed')&&<a className="guest-link" href="#credits">{t('내 이용권 보기','View my credits')}</a>}
    {session&&<button className="guest-link" disabled={busy} onClick={()=>setCheck({owner:session.token,id:crypto.randomUUID()})}>{t('구매 내역 다시 확인','Check purchases again')}</button>}
  </section>;
}
