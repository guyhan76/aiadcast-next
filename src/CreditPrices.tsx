import {CreditRates} from './CreditOffers';
import {feedMotionEnabled} from './release-channel';
import {formatPrice,imageCredits,pricingCatalog,videoCreditsPerSecond} from './pricing';
import {useUiLanguage} from './ui-language';
import './credit-offers.css';

const playStoreUrl='https://play.google.com/store/apps/details?id=com.selluplabs.aiadcast.next';

/** 앱에서 파는 크레딧 가격표. 웹에서는 살 수 없으므로 고르는 단추 없이 보여 준다. */
export function CreditPriceList(){
 const {t,language}=useUiLanguage();
 return <ul className="credit-prices" aria-label={t('크레딧 가격','Credit prices')}>
  {pricingCatalog.packs.map(pack=>{
   const images=pack.credits/imageCredits,seconds=pack.credits/videoCreditsPerSecond;
   return <li key={pack.id}>
    <span><strong>{t(pack.credits+'크레딧',pack.credits+' credits')}</strong>
     <small>{feedMotionEnabled?t('이미지 '+images+'장 또는 영상 '+seconds+'초',images+' images or '+seconds+' seconds of video'):t('이미지 '+images+'장',images+' images')}</small></span>
    <b>{formatPrice(pack.prices.KRW,'KRW',language)}</b>
   </li>;
  })}
 </ul>;
}

/** 크레딧은 안드로이드 앱에서만 판다. 기기마다 지금 할 수 있는 일을 사실대로 알려 준다. */
export function CreditPurchaseGuide(){
 const {t}=useUiLanguage();
 const android=/Android/i.test(navigator.userAgent);
 const apple=/iPhone|iPad|iPod/i.test(navigator.userAgent)||/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
 return <section className="credit-guide" aria-label={t('크레딧 사는 방법','How to buy credits')}>
  <h2>{t('크레딧 사는 방법','How to buy credits')}</h2>
  <p>{android?t('크레딧은 aiadcast 앱에서 살 수 있어요.','Credits are sold in the aiadcast app.')
   :apple?t('아이폰과 아이패드에서는 아직 크레딧을 살 수 없어요. 안드로이드 휴대폰의 aiadcast 앱에서 살 수 있어요.','You cannot buy credits on iPhone or iPad yet. They are sold in the aiadcast app on Android phones.')
   :t('웹에서는 아직 크레딧을 살 수 없어요. 안드로이드 휴대폰의 aiadcast 앱에서 살 수 있어요.','You cannot buy credits on the web yet. They are sold in the aiadcast app on Android phones.')}</p>
  <p>{t('같은 계정으로 로그인하면 산 크레딧을 여기서도 쓸 수 있어요.','Sign in with the same account to use those credits here too.')}</p>
  {!apple&&<a className="wallet-button wallet-primary" href={playStoreUrl} target="_blank" rel="noreferrer">{android?t('Google Play에서 앱 열기','Open in Google Play'):t('Google Play에서 앱 보기','See the app on Google Play')}</a>}
 </section>;
}

export function CreditPrices(){
 const {t}=useUiLanguage();
 return <><CreditRates/><CreditPriceList/><p className="credit-tax">{t('부가세 포함 · 한 번 결제','VAT included · One-time payment')}</p><CreditPurchaseGuide/></>;
}
