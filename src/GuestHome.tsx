import {BrandLogo} from './BrandLogo';
import {HomeShowcase} from './HomeShowcase';
import {imageCredits,pricingCatalog} from './pricing';
import {LanguageSwitcher,useUiLanguage} from './ui-language';
import './creation-home.css';
import './guest-home.css';

const freeImages=Math.floor(pricingCatalog.welcomeCredits/imageCredits);
// The server gives the credits once, when a new member first opens the app after signing up.
export function FirstAdOffer(){
 const {t}=useUiLanguage();
 return freeImages<1?null:<p className="first-ad-offer">{t(`새로 가입하면 광고 이미지 ${freeImages}장 무료`,`New members get ${freeImages} free ad image${freeImages>1?'s':''}`)}</p>;
}
// Shown before sign-in. It reads bundled examples only and calls no account or paid API.
export function GuestHome(){
 const {t}=useUiLanguage();
 return <div className="guest-home">
  <header className="guest-home-header"><BrandLogo/><a href="#login">{t('로그인','Sign in')}</a></header>
  <main aria-labelledby="guest-home-heading">
   <div className="guest-home-intro">
    <h1 id="guest-home-heading">{t('상품 사진 한 장으로 광고를 만드세요','Turn one product photo into an ad')}</h1>
    <p>{t('사진을 올리고 상품 정보를 적으면 AI가 광고 이미지를 완성합니다.','Upload a photo, add product details, and AI finishes the ad image.')}</p>
   </div>
   <div className="app-page guest-home-examples"><HomeShowcase/></div>
  </main>
  <footer className="guest-home-footer"><LanguageSwitcher/><a href="https://www.selluplabs.com/privacy/" target="_blank" rel="noreferrer">{t('개인정보처리방침','Privacy policy')}</a></footer>
  <div className="guest-home-action"><a className="guest-home-start" href="#login">{t('내 상품 광고 만들기','Create my product ad')}</a><FirstAdOffer/></div>
 </div>;
}
