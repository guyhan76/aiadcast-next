import {useEffect,useRef,type ReactNode} from 'react';
import type {BatchPrice} from './batch-price';
import {useUiLanguage} from './ui-language';

export function BatchConfirmation({price,busy,pending=false,onConfirm,onClose,children,carousel=false,format,canConfirm=true}:{children?:ReactNode;carousel?:boolean;format?:string;canConfirm?:boolean;price:BatchPrice;busy:boolean;pending?:boolean;onConfirm:()=>void;onClose:()=>void}){
 const insufficientCredits=price.creditsAfter<0;
 const isCarousel=carousel||!!children;
 const dialog=useRef<HTMLDialogElement>(null),{t}=useUiLanguage();
 useEffect(()=>{const el=dialog.current!;el.showModal();return()=>el.close();},[]);
 return <dialog className={'batch-confirm'+(isCarousel?' carousel-confirm':'')} aria-labelledby="batch-confirm-title" ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <h2 id="batch-confirm-title">{isCarousel?t('캐러셀 구성 확인','Review carousel'):t('광고 생성 확인','Confirm generation')}</h2>
  <p className="batch-summary">{isCarousel?<><span>{format?t(`${format} · ${price.count}장`,`${format} · ${price.count} cards`):t(`인스타 피드 · 4:5 · ${price.count}장`,`Instagram feed · 4:5 · ${price.count} cards`)}</span><strong>{price.admin?t('차감 없음','No charge'):t(`${price.creditsUsed}크레딧`,`${price.creditsUsed} credits`)}</strong></>:t(`광고 이미지 ${price.count}장을 생성합니다.`,`Generate ${price.count} ad image(s).`)}</p>
  <div className="batch-confirm-body">
  <dl>
   <dt>{t('현재 크레딧','Current credits')}</dt><dd>{price.credits.toLocaleString()}</dd>
   <dt>{t('차감 예정','Credits to use')}</dt><dd>{price.creditsUsed.toLocaleString()}</dd>
   <dt>{t('생성 후 잔여 크레딧','Remaining credits')}</dt><dd>{insufficientCredits?'—':price.creditsAfter.toLocaleString()}</dd>
   {price.ticketsUsed>0&&<><dt>{t('기존 이용권 사용','Legacy tickets used')}</dt><dd>{price.ticketsUsed} / {price.tickets}</dd></>}
  </dl>
  {price.admin&&<p>{t('관리자 테스트 · 차감 없음','Administrator test · no charge')}</p>}
  {insufficientCredits?<p role="alert">{t(`${-price.creditsAfter}크레딧이 부족합니다. 장수를 줄이거나 크레딧을 충전해주세요.`,`You need ${-price.creditsAfter} more credits. Choose fewer images or add credits.`)}</p>:
   !price.admin&&<p>{t('확인하면 사용 가능 잔액에서 예약됩니다. 생성 실패분은 복원됩니다.','Confirmation reserves the amount from your available balance. Failed images are credited back.')}</p>}
  {children}
  {busy&&pending&&<p className="help" role="status">{t('서버 접수를 확인 중입니다. 다시 누르지 마세요.','Checking server submission. Do not submit again.')}</p>}
  </div>
  <div className="batch-actions">
   <button type="button" disabled={busy} onClick={onClose}>{t('취소','Cancel')}</button>
   <button type="button" disabled={busy||insufficientCredits||!canConfirm} onClick={onConfirm}>{busy?t('접수 중…','Submitting…'):isCarousel?t(`캐러셀 ${price.count}장 생성`,`Generate ${price.count} cards`):t('확인','Confirm')}</button>
   {insufficientCredits&&<button type="button" disabled={busy} onClick={()=>{
    onClose();
    location.hash='checkout?from=generation';
   }}>{t('크레딧 구매하기','Buy credits')}</button>}
  </div>
 </dialog>;
}
