import {createHash} from 'node:crypto';
import {pricingCatalog} from '../../src/pricing.ts';
import {refundPolicyVersion} from '../../src/refund-policy.ts';
import {playOrderEvidence} from '../play-order.mjs';
import {playAccountId,playPolicyAccountId,validPlayToken} from '../play-billing.mjs';
import {ApiFailure} from '../generation-service.mjs';
import {BillingLedger} from './billing-base.mjs';
import {PostgresDatabase,cloudSchema} from './postgres.mjs';
import {CustomerImageCosts,customerAccountSql,customerBalanceSql,refundHoldSql} from './customer-image-costs.mjs';

const plans=new Map(pricingCatalog.plans.map(plan=>[plan.playProduct,plan.credits]));
const walletUser='aiadcast-next-local-developer';
const minute=60_000,hour=60*minute,day=24*hour;
const digest=value=>createHash('sha256').update(value).digest('hex');
const fail=(code,status)=>{throw new ApiFailure(code,status);};
const states={SUBSCRIPTION_STATE_PENDING:'pending',SUBSCRIPTION_STATE_ACTIVE:'active',SUBSCRIPTION_STATE_IN_GRACE_PERIOD:'grace',
 SUBSCRIPTION_STATE_ON_HOLD:'hold',SUBSCRIPTION_STATE_PAUSED:'paused',SUBSCRIPTION_STATE_CANCELED:'canceled',SUBSCRIPTION_STATE_EXPIRED:'expired'};

// Google keeps a renewed subscription's token, so the server asks again just after
// each period ends, and at least once a day to notice cancellations.
export function nextSubscriptionCheck(state,expiresAt,now){
 if(['expired','replaced'].includes(state))return null;
 if(state==='grace')return now+6*hour;
 if(['hold','paused'].includes(state))return now+day;
 return Math.min(now+day,expiresAt+5*minute>now?expiresAt+5*minute:now+hour);
}

export class PlaySubscriptions {
 constructor(store,records,now=Date.now){this.store=store;this.db=store.db;this.records=records;this.now=now;}
 get provider(){return this.records.provider;}
 required(){if(!this.provider?.subscription)fail('PLAY_BILLING_UNAVAILABLE',503);return this.provider;}
 async route(user,method,path,body,serviceFor){
  if(method==='GET'&&path==='/api/membership/subscription')return {subscription:await this.current(user.id)};
  if(method==='POST'&&path==='/api/membership/subscription/verify'){
   if(!validPlayToken(body?.token))fail('INVALID_PURCHASE_TOKEN',400);
   this.required();
   // Creates the member's wallet tables before credits are recorded in them.
   const service=await serviceFor(user);
   const result=await this.sync(user.id,body.token);
   if(result.state==='pending')return {state:'pending'};
   const order=await this.records.order(result.orderNo);
   return {state:'paid',grantedCredits:result.granted,...(order?.refund_policy&&order.paid!==null?{policyReceipt:{orderNo:order.order_no,ads:order.ads,
     purchasedAt:new Date(order.purchased_at).toISOString(),currency:order.currency,paid:order.paid}}:{}),balance:(await service.wallet()).credits.available,subscription:await this.current(user.id,false)};
  }
  fail('NOT_FOUND',404);
 }
 // The plan shown to the member. Opening the screen asks Google again, so a
 // cancellation made in Google Play appears as soon as the member returns.
 async current(userId,refresh=true){
  const read=()=>this.db.prepare(`SELECT * FROM play_subscriptions WHERE account_id=? AND state NOT IN ('expired','replaced')
   ORDER BY expires_at DESC,created_at DESC LIMIT 1`).get(userId);
  let row=await read();
  if(row&&refresh&&this.provider?.subscription&&this.now()-new Date(row.checked_at).getTime()>15_000){
   try{await this.sync(userId,row.purchase_token);row=await read();}
   catch{console.warn('Play subscription refresh deferred');}
  }
  if(!row)return null;
  const months=await this.months(userId),left=months.reduce((sum,month)=>sum+month.unused,0);
  return {product:row.product,state:row.state,autoRenew:row.auto_renew,expiresAt:new Date(row.expires_at).toISOString(),
   ...(months.length?{credits:left,creditsUntil:new Date(Math.max(...months.map(month=>new Date(month.expires_at).getTime()))).toISOString()}:{})};
 }
 // Paid months whose credits have not ended, without what running work already holds.
 // A month under refund review waits, because its refund amount is fixed.
 async months(accountId){
  const rows=await this.db.prepare(`SELECT s.purchase_id,s.expires_at,greatest(0,s.credits-s.revoked_credits-(SELECT coalesce(sum(d.credits),0)
    FROM commerce_deliveries d WHERE d.order_no=l.order_no AND d.credit_returned_at IS NULL)) AS unused
   FROM customer_image_sales s JOIN commerce_order_links l ON l.purchase_key=s.purchase_id
   WHERE s.account_id=? AND s.expires_at IS NOT NULL AND s.expired_credits IS NULL AND NOT ${refundHoldSql('l.order_no')}
   ORDER BY s.expires_at,s.recorded_at`).all(accountId);
  if(!rows.length)return [];
  let held=Number((await this.db.prepare(customerBalanceSql('"'+cloudSchema(accountId)+'".','?')).get(accountId)).reserved);
  return rows.map(row=>{const kept=Math.min(held,Number(row.unused));held-=kept;return {...row,unused:Number(row.unused)-kept};});
 }
 // Unused plan credits end at each payment date. Purchased credits are never touched.
 async endMonths(accountId,before){
  await this.db.transaction(async()=>{
   for(const month of await this.months(accountId))if(new Date(month.expires_at).getTime()<=before)
    await this.db.prepare('UPDATE customer_image_sales SET revoked_credits=revoked_credits+?,expired_credits=? WHERE purchase_id=? AND expired_credits IS NULL')
     .run(month.unused,month.unused,month.purchase_id);
  });
 }
 async sync(accountId,token){
  const provider=this.required(),purchase=await provider.subscription(token);
  let owner=(purchase?.externalAccountIdentifiers??purchase?.outOfAppPurchaseContext?.expiredExternalAccountIdentifiers)?.obfuscatedExternalAccountId;
  // A plan restarted in the Play Store app may name only the purchase it continues.
  const earlier=owner?undefined:purchase?.linkedPurchaseToken??purchase?.outOfAppPurchaseContext?.expiredPurchaseToken;
  if(earlier&&await this.db.prepare('SELECT 1 FROM play_subscriptions WHERE token_key=? AND account_id=?').get(digest(earlier),accountId))owner=playAccountId(accountId);
  const acceptedPolicy=owner===playPolicyAccountId(accountId);
  if(!acceptedPolicy&&owner!==playAccountId(accountId))fail('PLAY_ACCOUNT_MISMATCH',403);
  const state=states[purchase.subscriptionState],item=purchase.lineItems?.length===1?purchase.lineItems[0]:undefined;
  if(state==='pending')return {state,granted:0};
  const expiresAt=Date.parse(item?.expiryTime);
  if(!state||!plans.has(item?.productId)||item.offerDetails?.basePlanId!=='monthly'||!Number.isFinite(expiresAt))fail('PLAY_PURCHASE_NOT_ELIGIBLE',409);
  const live=!purchase.testPurchase,orderNo=item.latestSuccessfulOrderId;
  if(typeof orderNo!=='string'||!orderNo||orderNo.length>160)fail('PLAY_VERIFICATION_UNAVAILABLE',503);
  const recorded=await this.db.prepare(live?'SELECT account_id FROM commerce_order_links WHERE order_no=?'
   :`SELECT account_id FROM play_subscriptions WHERE last_order=?`).get(orderNo);
  if(recorded&&recorded.account_id!==accountId)fail('PURCHASE_RECORD_CONFLICT',409);
  const receipt=recorded?null:await this.receipt(provider,purchase,item,token,live,acceptedPolicy);
  const acknowledged=purchase.acknowledgementState==='ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',key=digest(token);
  const row=acknowledged||receipt?.refunded?nextSubscriptionCheck(state,expiresAt,this.now()):this.now()+5*minute;
  const granted=await this.db.transaction(async()=>{
   const member=await this.db.prepare('SELECT role FROM users WHERE id=? AND disabled=0').get(accountId);
   if(!member)fail('AUTH_REQUIRED',401);
   const customer=Boolean(this.store.customerGeneration)&&member.role!=='admin'&&
    Boolean(await this.db.prepare('SELECT 1 FROM users u WHERE u.id=? AND '+customerAccountSql('u.id')).get(accountId));
   if(!live&&customer)fail('PLAY_TEST_PURCHASE_NOT_ELIGIBLE',409);
   const renewed=await this.db.prepare('SELECT 1 FROM play_subscriptions WHERE token_key=?').get(key);
   const credits=receipt?.credits?await this.grant(accountId,receipt,customer):0;
   if(credits&&live&&customer){
    // A renewal ends the month before it. An upgrade adds to it until the new payment date.
    if(renewed)await this.endMonths(accountId,this.now()+2*day);
    else if(purchase.linkedPurchaseToken)await this.db.prepare(`UPDATE customer_image_sales SET expires_at=greatest(expires_at,?::timestamptz)
     WHERE account_id=? AND expires_at>now() AND expired_credits IS NULL`).run(new Date(expiresAt).toISOString(),accountId);
    await this.db.prepare('UPDATE customer_image_sales SET expires_at=?::timestamptz WHERE purchase_id=?').run(new Date(expiresAt).toISOString(),receipt.purchaseId);
   }
   const saved=await this.db.prepare(`INSERT INTO play_subscriptions(token_key,account_id,purchase_token,product,state,auto_renew,expires_at,last_order,acknowledged,next_check_at)
    VALUES(?,?,?,?,?,?,?::timestamptz,?,?,?::timestamptz) ON CONFLICT(token_key) DO UPDATE SET product=EXCLUDED.product,state=EXCLUDED.state,
    auto_renew=EXCLUDED.auto_renew,expires_at=EXCLUDED.expires_at,last_order=EXCLUDED.last_order,acknowledged=EXCLUDED.acknowledged,
    checked_at=now(),next_check_at=EXCLUDED.next_check_at WHERE play_subscriptions.account_id=EXCLUDED.account_id AND play_subscriptions.state<>'replaced'`)
    .run(key,accountId,token,item.productId,state,item.autoRenewingPlan?.autoRenewEnabled===true,new Date(expiresAt).toISOString(),orderNo,acknowledged,
     row===null?null:new Date(row).toISOString());
   // A plan change or a return before expiry issues a new token that replaces the old one.
   if(saved.changes&&purchase.linkedPurchaseToken)await this.db.prepare("UPDATE play_subscriptions SET state='replaced',auto_renew=false,next_check_at=NULL WHERE token_key=? AND account_id=?")
    .run(digest(purchase.linkedPurchaseToken),accountId);
   return credits;
  });
  // Google refunds a purchase that is not acknowledged within three days. Credits are
  // already recorded, so a failure here is retried by the next check.
  if(!acknowledged&&!receipt?.refunded){
   try{
    await provider.acknowledgeSubscription(item.productId,token);
    const next=nextSubscriptionCheck(state,expiresAt,this.now());
    await this.db.prepare("UPDATE play_subscriptions SET acknowledged=true,next_check_at=?::timestamptz WHERE token_key=? AND state<>'replaced'").run(next===null?null:new Date(next).toISOString(),key);
   }catch{console.error('Play subscription acknowledgement deferred');}
  }
  return {state,granted,orderNo};
 }
 // Each successful payment has its own order number, so one order grants one month.
 async receipt(provider,purchase,item,token,live,acceptedPolicy){
  const orderNo=item.latestSuccessfulOrderId,base={purchaseId:'play-sub:'+digest(orderNo),unit:'credit-v2',livePlayPurchase:live};
  if(!live)return {...base,credits:plans.get(item.productId)};
  const order=await provider.order(orderNo),product=order?.lineItems?.[0]?.productId;
  // After a plan change the latest payment can still belong to the previous token and plan.
  if(!plans.has(product)||![token,purchase.linkedPurchaseToken].includes(order.purchaseToken))fail('PLAY_VERIFICATION_UNAVAILABLE',503);
  if(['REFUNDED','PENDING_REFUND'].includes(order.state))return {...base,credits:0,refunded:true};
  let evidence;try{evidence=playOrderEvidence(order,orderNo,product);}catch{fail('PLAY_VERIFICATION_UNAVAILABLE',503);}
  if(evidence.paid==='0')return {...base,credits:0};
  return {...base,credits:plans.get(product),product,orderNo,purchasedAt:evidence.purchasedAt,evidence,...(acceptedPolicy?{refundPolicy:refundPolicyVersion}:{})};
 }
 // Runs inside the caller's transaction: sale, order record and wallet change together.
 async grant(accountId,receipt,customer){
  const ledger=new BillingLedger();
  ledger.db=new PostgresDatabase(this.db.pool,cloudSchema(accountId),{guard:this.db.guard});ledger.now=this.now;
  if(await ledger.db.prepare('SELECT 1 FROM purchases WHERE purchase_id=?').get(receipt.purchaseId))return 0;
  if(receipt.livePlayPurchase){
   if(customer)await new CustomerImageCosts(this.db,accountId).sale(receipt,false);
   await this.records.recordSale(receipt,accountId,false);
  }
  await ledger.recordVerifiedPurchase({purchaseId:receipt.purchaseId,userId:walletUser,credits:receipt.credits,unit:'credit-v2'});
  return receipt.credits;
 }
 async reconcileDue(){
  if(!this.provider?.subscription)return;
  // The hour is a lease: a failed check is retried then instead of on every sweep.
  const rows=await this.db.prepare(`UPDATE play_subscriptions SET next_check_at=now()+interval '1 hour'
   WHERE token_key IN (SELECT token_key FROM play_subscriptions s JOIN users u ON u.id=s.account_id AND u.disabled=0
    WHERE next_check_at<=now() ORDER BY next_check_at LIMIT 5 FOR UPDATE OF s SKIP LOCKED) RETURNING token_key,account_id,purchase_token,expires_at`).all();
  for(const row of rows){
   try{await this.sync(row.account_id,row.purchase_token);}
   catch{
    console.error('Play subscription check deferred');
    // Google forgets a token 60 days after the subscription ended.
    if(new Date(row.expires_at).getTime()<this.now()-60*day)await this.db.prepare("UPDATE play_subscriptions SET state='expired',auto_renew=false,next_check_at=NULL WHERE token_key=?").run(row.token_key);
   }
  }
 }
 // Runs even while Google cannot be reached. The margin lets a renewal arrive first,
 // so a member with a running plan does not see an empty balance in between.
 async endDueMonths(){
  const margin=15*minute;
  const rows=await this.db.prepare(`SELECT DISTINCT s.account_id FROM customer_image_sales s JOIN commerce_order_links l ON l.purchase_key=s.purchase_id
   WHERE s.account_id IS NOT NULL AND s.expired_credits IS NULL AND s.expires_at<=?::timestamptz AND NOT ${refundHoldSql('l.order_no')} LIMIT 20`)
   .all(new Date(this.now()-margin).toISOString());
  for(const row of rows){
   try{await this.endMonths(row.account_id,this.now()-margin);}
   catch{console.error('Plan credit expiry deferred');}
  }
 }
 // Deleting the account must not leave a card being charged every month.
 async stopRenewals(accountId){
  const rows=await this.db.prepare("SELECT purchase_token,token_key FROM play_subscriptions WHERE account_id=? AND state NOT IN ('expired','replaced')").all(accountId);
  for(const row of rows){
   try{
    const purchase=await this.required().subscription(row.purchase_token);
    if(purchase.lineItems?.some(item=>item.autoRenewingPlan?.autoRenewEnabled))await this.provider.cancelSubscription(row.purchase_token);
   }catch(error){if(error?.code!=='PLAY_PURCHASE_NOT_FOUND')fail('SUBSCRIPTION_CANCEL_FAILED',503);}
   await this.db.prepare("UPDATE play_subscriptions SET auto_renew=false,state=CASE WHEN state='active' THEN 'canceled' ELSE state END WHERE token_key=?").run(row.token_key);
  }
 }
}
