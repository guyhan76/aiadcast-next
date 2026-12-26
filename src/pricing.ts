// Beta top-up catalog. This is display data, not an executable quote.
// Checkout must use verified store/server product prices and billing country.
export type PricingLanguage = 'ko' | 'en';
export type PricingCurrency = 'KRW' | 'USD';
export const imageCredits = 5;
export const videoCreditsPerSecond = 2;
// 원페이지 모션 한 편(8초). 바탕 이미지는 imageCredits 를 따로 받는다(대표 결정 2026-12-24).
export const motionVideoCredits = 8 * videoCreditsPerSecond;
export const pricingCatalog = {
  version: 'monthly-plans-2026-12-25', status: 'beta', purchasesEnabled: false,
  welcomeCredits: 0,
  standardCredits: imageCredits,
  packs: [
    {id:'credits-v3-50', credits:50, creditsPerGeneration:imageCredits, prices:{KRW:21900, USD:null}},
    {id:'credits-v3-100', credits:100, creditsPerGeneration:imageCredits, prices:{KRW:41900, USD:null}},
    {id:'credits-v3-250', credits:250, creditsPerGeneration:imageCredits, prices:{KRW:94500, USD:null}},
    {id:'credits-v3-500', credits:500, creditsPerGeneration:imageCredits, prices:{KRW:169000, USD:null}},
  ],
  // Google Play bills playProduct every month (base plan 'monthly'). Annual billing is no longer
  // offered; annualMonthly only settles earlier test orders.
  plans: [
    {id:'plus', playProduct:'plan_basic', ko:'베이직', en:'Basic', credits:100, monthly:39800, annualMonthly:25900},
    {id:'business', playProduct:'plan_business', ko:'비즈니스', en:'Business', credits:250, monthly:89500, annualMonthly:61900},
    {id:'ultra', playProduct:'plan_ultra', ko:'울트라', en:'Ultra', credits:500, monthly:159000, annualMonthly:116900},
  ],
} as const;
// One-time credits are sold in one size (owner decision 2026-12-26). The other packs stay in the
// catalog so earlier purchases, pending payments and refunds still resolve; add a size here to sell it again.
const topupCreditsOnSale:readonly number[]=[100];
export const packsOnSale=pricingCatalog.packs.filter(pack=>topupCreditsOnSale.includes(pack.credits));
export type BillingPeriod='monthly'|'annual'|'topup';
export const checkoutOffers=[
  ...pricingCatalog.plans.flatMap(plan=>(['monthly','annual'] as const).map(period=>({
    id:'plan-'+plan.id+'-'+period, period, ko:plan.ko, en:plan.en, credits:plan.credits,
    monthlyRate:period==='annual'?plan.annualMonthly:plan.monthly,
    prices:{KRW:period==='annual'?plan.annualMonthly*12:plan.monthly,USD:null}
  }))),
  ...pricingCatalog.packs.map(pack=>({...pack,period:'topup' as const,ko:'크레딧 추가',en:'Top-up',monthlyRate:0}))
];
// What a customer can choose today. checkoutOffers also settles earlier orders.
export const offersOnSale=checkoutOffers.filter(offer=>offer.period==='monthly'||packsOnSale.some(pack=>pack.id===offer.id));
export function billingAnniversary(start:number,months:number){
  const offset=9*3600_000, local=new Date(start+offset);
  const last=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+months+1,0)).getUTCDate();
  local.setUTCDate(Math.min(last,local.getUTCDate()));
  local.setUTCMonth(local.getUTCMonth()+months);
  return local.getTime()-offset;
}
// Compatibility export for integrations written before the prices were approved.
export const pricingProposal = pricingCatalog;
// KRW amounts are won; USD amounts are cents. Language is never a billing input.
export function pricingCurrency(savedCurrency:unknown):PricingCurrency {
  return savedCurrency==='USD'?'USD':'KRW';
}
export function formatPrice(amountMinor:number|null, currency:PricingCurrency, language:PricingLanguage) {
  if(amountMinor===null)return language==='ko'?'가격 미정':'Not priced';
  if(!Number.isFinite(amountMinor)||amountMinor<0)throw Error('Invalid display amount');
  return new Intl.NumberFormat(language==='en'?'en-US':'ko-KR', {
    style:'currency',currency,minimumFractionDigits:currency==='USD'?2:0,
    maximumFractionDigits:currency==='USD'?2:0,
  }).format(amountMinor/(currency==='USD'?100:1));
}
