import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {accountConfiguration} from '../server/account-providers.mjs';

// 잘못된 Play 키 파일은 서버 시작을 막지 않고 Play 결제만 끈다.
test('an unusable Play service account file disables Play billing instead of stopping the server',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'play-key-'));
  const broken=join(dir,'broken.json');await writeFile(broken,'{"type":"service_account",');
  const notService=join(dir,'user.json');await writeFile(notService,'{"type":"authorized_user"}');
  const errors=[];const original=console.error;console.error=m=>errors.push(String(m));
  try{
    for(const file of [join(dir,'missing.json'),broken,notService]){
      const providers=accountConfiguration({AIADCAST_PLAY_BILLING_ENABLED:'true',AIADCAST_PLAY_SERVICE_ACCOUNT_FILE:file});
      assert.equal(providers.play,undefined);
    }
  }finally{console.error=original;}
  assert.match(errors[0],/ENOENT/);assert.match(errors[1],/INVALID_JSON/);assert.match(errors[2],/NOT_SERVICE_ACCOUNT/);
  assert.ok(errors.every(e=>!e.includes('service_account",')));
});

test('the Play service account key can come from an environment variable',async()=>{
  const {generateKeyPairSync}=await import('node:crypto');
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const json=JSON.stringify({type:'service_account',client_email:'play@example.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'})});
  const providers=accountConfiguration({AIADCAST_PLAY_BILLING_ENABLED:'true',AIADCAST_PLAY_SERVICE_ACCOUNT_JSON:json});
  assert.equal(typeof providers.play?.lookup,'function');
});
