import {createHmac} from 'node:crypto';

// New verified signups receive one free advertisement. The amount is fixed on the
// eligibility row at signup, so members from before the offer (credits=0) never receive it.
// Digests are keyed by a server secret kept outside the database. Rotating that secret only
// means a member who withdrew earlier could receive one more free advertisement.
export class WelcomeCredits {
 constructor(db,secret){this.db=db;this.secret=secret;}
 digest(kind,value){return createHmac('sha256',this.secret).update('welcome-credits-v1:'+kind+':'+value).digest('hex');}
 async identities(userId){
  const email=await this.db.prepare('SELECT email FROM email_identities WHERE user_id=?').get(userId);
  const google=await this.db.prepare('SELECT subject FROM google_identities WHERE user_id=?').get(userId);
  const kakao=await this.db.prepare('SELECT subject FROM kakao_identities WHERE user_id=?').get(userId);
  return [email&&this.digest('email',email.email),google&&this.digest('google',google.subject),kakao&&this.digest('kakao',kakao.subject)].filter(Boolean);
 }
 // Decide a returning member's eligibility once, before their ledger first opens.
 async settle(userId){
  await this.db.transaction(async()=>{
   const row=await this.db.prepare('SELECT credits,settled FROM welcome_ad_eligibility WHERE user_id=?').get(userId);
   if(!row||row.settled)return;
   let used=false;
   for(const digest of await this.identities(userId))
    used||=Boolean(await this.db.prepare('SELECT 1 FROM welcome_used_identities WHERE digest=? AND expires_at>now()').get(digest));
   await this.db.prepare('UPDATE welcome_ad_eligibility SET credits=?,settled=1 WHERE user_id=?').run(used?0:row.credits,userId);
  });
 }
 // The ledger's fixed event key prevents a second grant.
 async grant(userId,ledger,walletId){
  const row=await this.db.prepare('SELECT credits FROM welcome_ad_eligibility WHERE user_id=? AND settled=1').get(userId);
  if(row?.credits)await ledger.grantWelcome({userId:walletId,credits:row.credits});
 }
 // Called while the withdrawn account's identities still exist, inside its erase transaction.
 async rememberWithdrawal(userId){
  const row=await this.db.prepare('SELECT credits,settled FROM welcome_ad_eligibility WHERE user_id=?').get(userId);
  const received=Boolean(row?.credits&&row.settled);
  for(const digest of await this.identities(userId)){
   // A returning member who was refused restarts the year; anyone else leaves no record.
   if(!received&&!await this.db.prepare('SELECT 1 FROM welcome_used_identities WHERE digest=?').get(digest))continue;
   await this.db.prepare("INSERT INTO welcome_used_identities(digest,expires_at) VALUES(?,now()+interval '1 year') ON CONFLICT(digest) DO UPDATE SET expires_at=EXCLUDED.expires_at").run(digest);
  }
 }
}
