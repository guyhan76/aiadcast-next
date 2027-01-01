import {pricingCatalog} from '../../src/pricing.ts';

const LOCAL_USER='aiadcast-next-local-developer';

// One row per member who can no longer receive the sign-up gift, whether it was given
// or the member joined before it existed. No foreign key: an earlier server version
// does not know this table and must still be able to delete a withdrawn member.
export async function initializeWelcomeCredits(accountsDb) {
 await accountsDb.transaction(async()=>{
  await accountsDb.exec(`CREATE TABLE IF NOT EXISTS welcome_credit_grants(
   user_id TEXT PRIMARY KEY, credits INTEGER NOT NULL CHECK(credits>=0), decided_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const first=await accountsDb.prepare("INSERT INTO settings(key,value) VALUES('welcome_credits_started',1) ON CONFLICT DO NOTHING").run();
  if(first.changes===1)await accountsDb.exec('INSERT INTO welcome_credit_grants(user_id,credits) SELECT id,0 FROM users ON CONFLICT DO NOTHING');
 });
}

// The caller has already confirmed a customer with a verified identity. The decision and
// the wallet change share one transaction, so retries and restarts cannot pay twice.
export async function grantWelcomeCredits({accountsDb,ledger,accountId,credits=pricingCatalog.welcomeCredits}) {
 if(credits<=0)return false;
 return ledger.transaction(async()=>{
  const decided=await accountsDb.prepare('INSERT INTO welcome_credit_grants(user_id,credits) VALUES(?,?) ON CONFLICT DO NOTHING').run(accountId,credits);
  if(decided.changes!==1)return false;
  await ledger.db.prepare('INSERT INTO wallets(user_id) VALUES (?) ON CONFLICT DO NOTHING').run(LOCAL_USER);
  await ledger.db.prepare('INSERT INTO credit_wallets(user_id) VALUES (?) ON CONFLICT DO NOTHING').run(LOCAL_USER);
  await ledger.db.prepare('UPDATE credit_wallets SET available=available+? WHERE user_id=?').run(credits,LOCAL_USER);
  await ledger.event('welcome:'+accountId,LOCAL_USER,null,'welcome',credits);
  return true;
 });
}
