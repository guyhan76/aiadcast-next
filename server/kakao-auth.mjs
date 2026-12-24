import {createHash, createHmac, randomBytes, randomUUID} from 'node:crypto';
import {ApiFailure} from './generation-service.mjs';
import {pricingCatalog} from '../src/pricing.ts';
const digest = s => createHash('sha256').update(s).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const valid = s => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
const fail = (code, status) => { throw new ApiFailure(code, status); };

// Recover the same return receipt only after the original callback, or fresh verification of the same Kakao member.
const nativeReceipt = (proofHash, state, codeHash) => createHmac('sha256', proofHash)
  .update('kakao-return:' + state + ':' + codeHash).digest('base64url');
const receiptMatches = (stored, receipt) => valid(receipt) && stored?.split('.')[0] === digest(receipt);

export class KakaoAuth {
  constructor(store, {provider, now = () => Date.now()} = {}) {
    this.store = store;
    this.callbacks = new Map();
    this.db = store.db;
    this.provider = provider;
    this.now = now;
    this.db.exec(`CREATE TABLE IF NOT EXISTS kakao_identities (
      subject TEXT PRIMARY KEY, user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS kakao_requests (state_hash TEXT PRIMARY KEY, proof_hash TEXT NOT NULL,
      session_hash TEXT NOT NULL, intent TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS kakao_handoffs (state_hash TEXT PRIMARY KEY REFERENCES kakao_requests(state_hash) ON DELETE CASCADE,
      destination TEXT NOT NULL, phase TEXT NOT NULL, subject TEXT, receipt_hash TEXT);
      CREATE TABLE IF NOT EXISTS kakao_completed_returns (
      state_hash TEXT PRIMARY KEY, destination TEXT NOT NULL, expires INTEGER NOT NULL);`);
  }
  startKakao(intent, authorization, destination) {
    if (!this.provider) fail('KAKAO_UNAVAILABLE', 503);
    if (!['login','signup','link'].includes(intent) || (intent === 'link') !== Boolean(authorization))
      fail('KAKAO_INTENT_INVALID', 400);
    if (authorization) this.store.authenticate(authorization);
    if (destination !== undefined && (typeof destination !== 'string' || (destination !== 'web' &&
        !/^com\.selluplabs\.aiadcast\.next(?:\.(?:demo|dev|preview))?$/.test(destination)))) fail('KAKAO_DESTINATION_INVALID',400);
    const state = secret(), proof = secret(), expires = this.now() + 600000;
    this.store.transaction(() => {
      this.db.prepare('DELETE FROM kakao_requests WHERE expires<=?').run(this.now());
      this.db.prepare('DELETE FROM kakao_completed_returns WHERE expires<=?').run(this.now());
      if (this.db.prepare('SELECT COUNT(*) n FROM kakao_requests').get().n >= 1000) fail('RATE_LIMITED',429);
      this.db.prepare('INSERT INTO kakao_requests VALUES(?,?,?,?,?)').run(digest(state), digest(proof),
        authorization ? digest(authorization) : '', intent, expires);
      if (destination) this.db.prepare("INSERT INTO kakao_handoffs VALUES(?,?,'pending',NULL,NULL)").run(digest(state),destination);
    });
    if (destination) return {state,proof,expires,url:new URL('/api/auth/kakao/authorize?state='+state,this.provider.redirectUri).href};
    return {state, proof, expires, javascriptKey:this.provider.javascriptKey, redirectUri:this.provider.redirectUri};
  }
  completedKakaoReturn(hash) {
    const row = this.db.prepare('SELECT destination FROM kakao_completed_returns WHERE state_hash=? AND expires>?').get(hash,this.now());
    return row ? {destination:row.destination,completed:true} : null;
  }
  async kakaoLaunch(state, throughTalk = false, browserReceipt) {
    if (!this.provider || !valid(state)) return null;
    const checking = this.callbacks.get(state);
    if (checking) await checking.result;
    const hash = digest(state);
    const row = this.db.prepare('SELECT h.destination,h.phase,h.receipt_hash,r.intent FROM kakao_requests r JOIN kakao_handoffs h ON h.state_hash=r.state_hash WHERE r.state_hash=? AND r.expires>?').get(hash,this.now());
    if (!row) return this.completedKakaoReturn(hash);
    if (row.phase !== 'pending') {
      if (row.destination !== 'web' && receiptMatches(row.receipt_hash,browserReceipt))
        return {destination:row.destination,receipt:browserReceipt};
      if (!throughTalk && row.phase === 'verified' && row.destination !== 'web' && row.intent === 'login' && row.receipt_hash?.includes('.'))
        return this.provider.authorizationUrl(state);
      return null;
    }
    if (throughTalk) {
      if (row.destination === 'web') fail('KAKAO_DESTINATION_INVALID',400);
      return {state, javascriptKey:this.provider.javascriptKey, callbackUri:this.provider.callbackUri};
    }
    return this.provider.authorizationUrl(state);
  }
  async receiveKakao(state, code, error) {
    if (!this.provider || !valid(state)) return null;
    const codeHash = !error && typeof code === 'string' && code.length > 0 && code.length <= 4096 ? digest(code) : null;
    // Both KakaoTalk and its SDK can return before the provider exchange finishes.
    let checking;
    while ((checking = this.callbacks.get(state))) {
      if (codeHash && codeHash === checking.codeHash) return checking.result;
      await checking.result;
    }
    const result = this.processKakaoCallback(state, code, error, codeHash);
    this.callbacks.set(state,{codeHash,result});
    try { return await result; }
    finally { this.callbacks.delete(state); }
  }
  async processKakaoCallback(state, code, error, codeHash) {
    const hash = digest(state);
    const row = this.db.prepare('SELECT h.destination,h.phase,h.receipt_hash,h.subject,r.intent,r.proof_hash FROM kakao_handoffs h JOIN kakao_requests r ON h.state_hash=r.state_hash WHERE h.state_hash=? AND r.expires>?').get(hash,this.now());
    if (!row) return this.completedKakaoReturn(hash);
    if (row.phase !== 'pending') {
      const originalCodeHash = row.receipt_hash?.split('.')[1];
      if (row.phase === 'verified' && row.destination !== 'web' && originalCodeHash && codeHash) {
        let approved = codeHash === originalCodeHash;
        if (!approved && row.intent === 'login') {
          try { approved = await this.provider.subjectForCode(code,true) === row.subject; }
          catch { /* A changed or invalid account cannot claim the first approval. */ }
        }
        if (approved) return {destination:row.destination,receipt:nativeReceipt(row.proof_hash,state,originalCodeHash)};
      }
      return {destination:row.destination};
    }
    const claim = this.db.prepare("UPDATE kakao_handoffs SET phase='checking' WHERE state_hash=? AND phase='pending' RETURNING state_hash").get(hash);
    if (!claim) return {destination:row.destination};
    let subject = null, phase = error === 'access_denied' ? 'cancelled' : 'failed';
    if (codeHash) {
      try { subject = await this.provider.subjectForCode(code,true); phase = 'verified'; }
      catch { /* A new flow is required after a failed or uncertain exchange. */ }
    }
    const recoverable = phase === 'verified' && row.destination !== 'web';
    const receipt = recoverable ? nativeReceipt(row.proof_hash,state,codeHash) : secret();
    const receiptHash = recoverable ? digest(receipt) + '.' + codeHash : digest(receipt);
    this.db.prepare("UPDATE kakao_handoffs SET phase=?,subject=?,receipt_hash=? WHERE state_hash=? AND phase='checking'").run(phase,subject,receiptHash,hash);
    return {destination:row.destination,receipt};
  }
  pollKakao(body, authorization) {
    if (!this.provider || !valid(body?.state) || !valid(body?.proof)) fail('KAKAO_FLOW_INVALID',401);
    return this.store.transaction(() => {
      const hash = digest(body.state);
      const row = this.db.prepare('SELECT h.phase,h.subject,h.receipt_hash,h.destination,r.intent,r.expires FROM kakao_handoffs h JOIN kakao_requests r ON h.state_hash=r.state_hash WHERE r.state_hash=? AND r.proof_hash=? AND r.session_hash=? AND r.expires>?')
        .get(hash,digest(body.proof),authorization ? digest(authorization) : '',this.now());
      if (!row) fail('KAKAO_FLOW_INVALID',401);
      const owner = authorization ? this.store.authenticate(authorization) : undefined;
      // The initiating device must also receive the callback on that same device.
      if (!receiptMatches(row.receipt_hash,body.receipt)) return {state:'pending'};
      this.db.prepare('DELETE FROM kakao_requests WHERE state_hash=?').run(hash);
      if (row.phase !== 'verified') return {state:row.phase};
      try {
        const session = this.kakaoSession(row,owner,row.subject);
        // A late browser can reopen the app, without retaining a proof, receipt or member ID.
        if (row.destination !== 'web')
          this.db.prepare('INSERT INTO kakao_completed_returns(state_hash,destination,expires) VALUES(?,?,?)').run(hash,row.destination,row.expires);
        return {state:'verified',session};
      }
      catch (error) {
        if (error.code==='KAKAO_ACCOUNT_UNKNOWN') return {state:'unknown'};
        if (error.code==='KAKAO_LINK_CONFLICT') return {state:'conflict'};
        throw error;
      }
    });
  }
  async finishKakao(body, authorization) {
    if (!this.provider) fail('KAKAO_UNAVAILABLE', 503);
    if (!valid(body?.state) || !valid(body?.proof) || typeof body.code !== 'string' ||
        !body.code.length || body.code.length > 4096) fail('KAKAO_FLOW_INVALID', 401);
    const sessionHash = authorization ? digest(authorization) : '';
    const flow = this.store.transaction(() => {
      const row = this.db.prepare('DELETE FROM kakao_requests WHERE state_hash=? AND proof_hash=? AND session_hash=? AND expires>? AND NOT EXISTS (SELECT 1 FROM kakao_handoffs h WHERE h.state_hash=kakao_requests.state_hash) RETURNING intent,expires')
        .get(digest(body.state), digest(body.proof), sessionHash, this.now());
      if (!row) fail('KAKAO_FLOW_INVALID',401);
      if (authorization) this.store.authenticate(authorization);
      return row;
    });
    let subject;
    try { subject = await this.provider.subjectForCode(body.code); }
    catch { fail('KAKAO_VERIFICATION_FAILED',401); }
    return this.store.transaction(() => {
      if (flow.expires <= this.now()) fail('KAKAO_FLOW_INVALID',401);
      const owner = authorization ? this.store.authenticate(authorization) : undefined;
      return this.kakaoSession(flow,owner,subject);
    });
  }
  kakaoSession(flow,owner,subject) {
      const identity = this.db.prepare('SELECT user_id FROM kakao_identities WHERE subject=?').get(subject);
      let userId = identity?.user_id;
      if (owner) {
        const connected = this.db.prepare('SELECT subject FROM kakao_identities WHERE user_id=?').get(owner.id);
        if ((userId && userId !== owner.id) || (connected && connected.subject !== subject))
          fail('KAKAO_LINK_CONFLICT',409);
        userId = owner.id;
      } else if (!userId) {
        if (flow.intent !== 'signup') fail('KAKAO_ACCOUNT_UNKNOWN',409);
        if (this.db.prepare('SELECT COUNT(*) n FROM users').get().n >= this.store.memberLimit) fail('BETA_ALLOCATION_EXCEEDED',409);
        userId = randomUUID();
        this.db.prepare('INSERT INTO users(id,label,budget,credits) VALUES(?,?,0,0)').run(userId,'카카오 회원');
        this.db.prepare('INSERT INTO welcome_ad_eligibility(user_id,credits) VALUES(?,?)').run(userId,pricingCatalog.welcomeCredits);
      }
      if (!identity) this.db.prepare('INSERT INTO kakao_identities(subject,user_id) VALUES(?,?)').run(subject,userId);
      const user = this.db.prepare('SELECT * FROM users WHERE id=? AND disabled=0').get(userId);
      if (!user) fail('AUTH_REQUIRED',401);
      return this.store.createSession(user);
  }
}
