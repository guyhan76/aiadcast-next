import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import test from 'node:test';
import {answerStandby} from '../server/cloud/standby-page.mjs';

test('while a release takes over, people see a waiting page and the app keeps its JSON',async t=>{
 const server=createServer(answerStandby);await new Promise(done=>server.listen(0,'127.0.0.1',done));t.after(()=>server.close());
 const get=(path,headers={},method='GET')=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers});
 const browser={accept:'text/html,application/xhtml+xml,*/*;q=0.8','accept-language':'ko-KR,ko;q=0.9'};
 const opened=await get('/?lang=ko',browser),html=await opened.text();
 assert.equal(opened.status,503);assert.match(opened.headers.get('content-type'),/^text\/html/);assert.equal(opened.headers.get('cache-control'),'no-store');
 assert.match(html,/<html lang="ko">/);assert.match(html,/잠시만 기다려 주세요/);assert.doesNotMatch(html,/CLOUD_ACTIVATING/);
 // The policy allows exactly the page's own script and style.
 const policy=opened.headers.get('content-security-policy');
 for(const tag of ['script','style']){const text=html.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))[1];assert.ok(policy.includes(`${tag}-src 'sha256-${createHash('sha256').update(text).digest('base64')}'`));}
 assert.match(await (await get('/',{...browser,'accept-language':'en-US,en;q=0.9'})).text(),/<html lang="en">/);
 for(const [path,headers,method] of [['/web-release.json',{accept:'*/*'}],['/api/status',{accept:'application/json'}],['/api/generate',browser,'POST']]){
  const answer=await get(path,headers,method);assert.equal(answer.status,503);assert.deepEqual(await answer.json(),{error:{code:'CLOUD_ACTIVATING'}});
 }
 const health=await get('/api/health',browser);assert.equal(health.status,200);assert.deepEqual(await health.json(),{mode:'invite-beta',ready:false,state:'activating',commercialReady:false});
});
