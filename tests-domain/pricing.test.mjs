import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {imageCredits,pricingCurrency,formatPrice,pricingCatalog,pricingProposal,checkoutOffers,offersOnSale,packsOnSale,billingAnniversary} from '../src/pricing.ts';
import {estimateUnitCost,estimatePackContribution,estimateMixedBreakEven} from '../server/pricing-economics.mjs';
const assumptions=JSON.parse(readFileSync(new URL('../config/pricing-assumptions.json',import.meta.url),'utf8'));
const legacyPacks=[{id:'trial',credits:3,prices:{KRW:6900,USD:499}},{id:'basic',credits:10,prices:{KRW:19900,USD:1499}},{id:'bundle',credits:30,prices:{KRW:49900,USD:3999}}];
const base={pack:legacyPacks[1],currency:'KRW',unitCostKrw:350,krwPerUsd:1400,vatRate:.1,storeFeeRate:.15,refundReserveRate:.02};
test('every pack costs more per credit than the plan with the same credits',()=>{
 for(const plan of pricingCatalog.plans){
  const pack=pricingCatalog.packs.find(p=>p.credits===plan.credits);assert.ok(pack.prices.KRW>plan.monthly,plan.id);
 }
 assert.deepEqual(pricingCatalog.plans.map(p=>[p.ko,p.playProduct,p.credits]),[['베이직','plan_basic',100],['비즈니스','plan_business',250],['울트라','plan_ultra',500]]);
});
test('only the 100-credit pack is on sale while every earlier pack still settles',()=>{
 assert.deepEqual(packsOnSale.map(p=>[p.credits,p.prices.KRW]),[[100,44000]]);
 assert.deepEqual(offersOnSale.map(o=>o.id),['plan-plus-monthly','plan-business-monthly','plan-ultra-monthly','credits-v3-100']);
 for(const credits of [50,100,250,500])assert.ok(checkoutOffers.some(o=>o.id==='credits-v3-'+credits));
});
test('Korean catalog keeps four shared top-ups and one free image of welcome credits',()=>{
 assert.deepEqual(pricingCatalog.packs.map(p=>[p.credits,p.prices.KRW,p.prices.USD]),[[50,21900,null],[100,44000,null],[250,94500,null],[500,169000,null]]);
 assert.equal(pricingCatalog.status,'beta');assert.equal(pricingCatalog.purchasesEnabled,false);
 assert.equal(pricingCatalog.welcomeCredits,5);assert.equal(pricingCatalog.welcomeCredits,imageCredits);assert.equal(pricingCatalog.standardCredits,5);assert.equal('premiumCredits' in pricingCatalog,false);
 assert.equal(pricingProposal,pricingCatalog);
 assert.equal(formatPrice(6900,'KRW','ko'),'₩6,900');assert.equal(formatPrice(499,'USD','en'),'$4.99');
 assert.throws(()=>formatPrice(-1,'USD','en'),/Invalid/);
});
test('pricing language never determines billing or display currency',()=>{
 assert.equal(pricingCurrency('USD'),'USD');assert.equal(pricingCurrency('KRW'),'KRW');
 assert.equal(pricingCurrency('en'),'KRW');assert.equal(pricingCurrency(null),'KRW');
 assert.equal(formatPrice(19900,'KRW','en'),'₩19,900');assert.equal(formatPrice(1499,'USD','ko'),'US$14.99');
});
test('350 KRW remains an explicit planning budget, not a measured cost ceiling',()=>{
 const cost=estimateUnitCost(assumptions);
 assert.equal(cost.krwPerNewAd,350);assert.equal(cost.usdPerNewAd,.25);assert.equal(cost.measured,false);
 assert.throws(()=>estimateUnitCost({...assumptions,krwPerUsd:0}),/Invalid/);
 assert.throws(()=>estimateUnitCost({...assumptions,plannedUnitCostKrw:-1}),/Invalid/);
});
test('tax, store fees, refund reserve and all purchased ads are reflected once',()=>{
 const result=estimatePackContribution(base);
 assert.ok(Math.abs(result.netReceipts-19900/1.1*.85)<1e-8);
 assert.ok(Math.abs(result.refundReserve-result.netReceipts*.02)<1e-8);
 assert.equal(result.variableCost,3500);
 assert.ok(Math.abs(result.contributionPerPack-11569.72727272727)<1e-8);
 const usd=estimatePackContribution({...base,currency:'USD',vatRate:0});
 assert.ok(Math.abs(usd.netReceipts-14.99*.85)<1e-8);assert.equal(usd.variableCost,2.5);
 assert.ok(estimatePackContribution({...base,storeFeeRate:.3}).contributionPerPack<result.contributionPerPack);
 assert.ok(estimatePackContribution({...base,unitCostKrw:2000}).contributionPerPack<0);
 for(const change of [{currency:'EUR'},{refundReserveRate:1.1},{unitCostKrw:-1},{pack:{credits:1.5,prices:{KRW:6900}}}])assert.throws(()=>estimatePackContribution({...base,...change}));
});
test('cash break-even covers 22 million cash outflow including unsplit debt repayments',()=>{
 const args={...base,packs:legacyPacks,mix:assumptions.normalPackMix,monthlyCashOutflowKrw:assumptions.monthlyCashOutflowKrw};
 const result=estimateMixedBreakEven(args);
 assert.equal(Object.values(assumptions.monthlyCashOutflowBreakdownKrw).reduce((a,b)=>a+b,0),22000000);
 assert.equal(assumptions.loanPrincipalInterestSplitKnown,false);
 assert.equal(result.averagePrice,28900);assert.equal(result.averageAds,16);
 assert.ok(Math.abs(result.contributionPerPurchase-16285.18181818182)<1e-8);
 assert.equal(result.breakEvenPurchases,1351);
 assert.equal(estimateMixedBreakEven({...args,currency:'USD',vatRate:0}).breakEvenPurchases,1067);
 assert.equal(estimateMixedBreakEven({...args,unitCostKrw:2000}).breakEvenPurchases,null);
 assert.throws(()=>estimateMixedBreakEven({...args,mix:{basic:.7}}),/sum/);
 assert.throws(()=>estimateMixedBreakEven({...args,mix:{unknown:1}}),/Unknown/);
});

test('new packs count five credits per image without inventing a USD launch price',()=>{const p=pricingCatalog.packs[1];const value=estimatePackContribution({...base,pack:p});assert.equal(value.ads,20);assert.equal(value.variableCost,7000);assert.equal(value.price,44000);assert.equal(formatPrice(p.prices.USD,'USD','en'),'Not priced');assert.throws(()=>estimatePackContribution({...base,pack:p,currency:'USD'}),/Invalid price/);});

test('plan prices, settled annual totals and monthly allowances are independent of billing frequency',()=>{
 const annual=checkoutOffers.filter(o=>o.period==='annual');
 assert.deepEqual(annual.map(o=>[o.credits,o.prices.KRW]),[[100,310800],[250,742800],[500,1402800]]);
 assert.deepEqual(checkoutOffers.filter(o=>o.period==='monthly').map(o=>o.prices.KRW),[39800,89500,159000]);
 assert.equal(new Set(checkoutOffers.map(o=>o.id)).size,10);
 const jan=Date.parse('2027-01-31T02:00:00+09:00');
 assert.equal(billingAnniversary(jan,1),Date.parse('2027-02-28T02:00:00+09:00'));
 assert.equal(billingAnniversary(jan,2),Date.parse('2027-03-31T02:00:00+09:00'));
});
