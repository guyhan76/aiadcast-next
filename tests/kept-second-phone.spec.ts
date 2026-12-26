import {test,expect,type Browser,type Page} from '@playwright/test';
import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
import {createCloudBackend} from '../server/cloud/beta.mjs';
import {pgPool} from '../tests-domain/helpers/recommendation-pg-pool.mjs';

// 휴대폰 두 대가 같은 계정으로 실제 서버 코드(PGlite)와 흉내 낸 저장소를 함께 쓴다. AI 호출은 없다.
const origin='https://beta.example.com',sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
async function server(){
 const objects=new Map<string,Buffer>();let exists=false,types=['image/png','image/jpeg','image/webp','application/json'];
 const bucket='/storage/v1/bucket/aiadcast-private-beta',object='/storage/v1/object/aiadcast-private-beta',read='/storage/v1/object/authenticated/aiadcast-private-beta/';
 const storageFetch=async(input:string|URL,o:any={})=>{
  const path=new URL(input).pathname;
  if(path===bucket){if(o.method==='PUT'){types=JSON.parse(o.body).allowed_mime_types;return Response.json({});}return exists?Response.json({public:false,allowed_mime_types:types,file_size_limit:40000000}):new Response('',{status:404});}
  if(path==='/storage/v1/bucket'){exists=true;return Response.json({});}
  if(path.startsWith(read)){const b=objects.get(path.slice(read.length));return b?new Response(new Uint8Array(b)):new Response('',{status:404});}
  if(path.startsWith(object+'/')&&o.method==='POST'){if(!types.includes(o.headers['Content-Type']))return new Response('',{status:415});objects.set(path.slice(object.length+1),Buffer.from(o.body));return Response.json({});}
  throw Error('UNEXPECTED_FIXTURE_ROUTE '+path);
 };
 const app:any=await createCloudBackend({publicUrl:origin,monthlyBudgetMicros:1_000_000,enabled:true,assistantEnabled:false} as any,{SUPABASE_URL:'https://sxpzbfapbizlmsuqlrfu.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test_fixture'} as any,
  {pool:await pgPool(undefined),storageFetch,adapter:{generate:()=>{throw Error('NO_GENERATION');}},accounts:{},staticDirectory:null,skipInstanceLock:true} as any);
 await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.server.address().port;
 const login=async(invite:string)=>{const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Aiadcast-Client':'local-studio'},body:JSON.stringify({invite,code:invite})});expect(r.status).toBe(200);return await r.json() as {token:string;user:{id:string}};};
 /** 같은 회원이 다른 휴대폰에서 로그인한 것. 초대 번호는 한 번만 쓸 수 있어 새 로그인을 바로 넣는다. */
 const again=async(user:string)=>{const token=randomBytes(32).toString('base64url');await app.store.membership.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),user,Date.now()+3_600_000);return token;};
 return {app,base,login,again};
}
/** 휴대폰 한 대. 저장 공간은 서로 나뉘고, 보관 요청만 실제 서버로 보낸다. */
async function phone(browser:Browser,base:string,token:string,user:string){
 const context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:844},hasTouch:true,isMobile:true}),page=await context.newPage();
 await protectedScreen(page,mockSession(user));await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 await page.route('**/api/results**',async r=>{
  const q=r.request(),body=q.postDataBuffer(),answer=await fetch(base+new URL(q.url()).pathname,{method:q.method(),body:body?new Uint8Array(body):undefined,headers:{Origin:origin,Authorization:'Bearer '+token,'X-Aiadcast-Client':'local-studio',...(body?{'Content-Type':q.headers()['content-type']}:{})}});
  await r.fulfill({status:answer.status,contentType:answer.headers.get('content-type')??undefined,body:Buffer.from(await answer.arrayBuffer())});
 });
 return page;
}
/** 완성 화면과 같은 코드로 완성본을 올린다. */
const finish=(page:Page,id:string,file:Buffer,cover:Buffer)=>page.evaluate(async({id,file,cover})=>{
 const {keepOnServer,knownResult}=await import('/src/server-results.ts' as string),{small}=await import('/src/motion-library.ts' as string);
 const blob=async(type:string,b:string)=>(await fetch(`data:${type};base64,${b}`)).blob();
 const picture=await blob('image/jpeg',cover);
 await keepOnServer({id,kind:'motion',name:'소가죽 토트백',mark:'first',file:()=>blob('video/mp4',file),thumb:()=>small(picture)});
 return knownResult(id)??null;
},{id,file:file.toString('base64'),cover:cover.toString('base64')});

test('a finished film can be saved on another phone signed in to the same account',async({browser})=>{
 test.setTimeout(90_000);const s=await server();
 try{
  const mine=await s.app.store.provision({label:'A',budgetMicros:0,credits:0}),other=await s.app.store.provision({label:'B',budgetMicros:0,credits:0});
  const me=await s.login(mine.invite),first=await phone(browser,s.base,me.token,'same-owner'),film=await readFile('tests/fixtures/motion-clip.mp4');
  // 무늬가 아주 많은 광고도 표지 크기 때문에 거절되면 안 된다.
  const busy=await sharp(Buffer.from(Uint8Array.from({length:180*320*3},(_,i)=>(i*7919+(i>>3)*104729)%256)),{raw:{width:180,height:320,channels:3}}).resize(720,1280).jpeg({quality:90}).toBuffer();
  await first.goto('http://127.0.0.1:5180/#home');
  expect(await finish(first,'motion-shared-1',film,busy)).toMatchObject({expiresAt:expect.any(String)});
  // 첫 휴대폰은 이제 없다. 새 휴대폰에는 이 광고가 없지만 같은 계정이라 다시 받을 수 있다.
  await first.context().close();
  const second=await phone(browser,s.base,await s.again(me.user.id),'same-owner');
  await second.goto('http://127.0.0.1:5180/#projects?media=video');
  const rows=second.getByRole('list',{name:'서버에 남은 완성본'}).getByRole('listitem');
  await expect(rows).toHaveCount(1);await expect(rows).toContainText('소가죽 토트백');await expect(rows).toContainText('7일 뒤에 지워져요');await expect(rows.locator('img')).toBeVisible();
  const down=second.waitForEvent('download');await rows.getByRole('button',{name:'휴대폰에 저장'}).click();
  expect(sha(await readFile((await (await down).path())!))).toBe(sha(film));await expect(rows.getByRole('status')).toHaveText('저장을 요청했어요.');
  const stranger=await phone(browser,s.base,(await s.login(other.invite)).token,'other-owner');
  const asked=stranger.waitForResponse('**/api/results');await stranger.goto('http://127.0.0.1:5180/#projects?media=video');expect((await (await asked).json()).results).toEqual([]);
  await expect(stranger.getByRole('region',{name:'생성한 영상'})).toBeVisible();await expect(stranger.getByRole('list',{name:'서버에 남은 완성본'})).toHaveCount(0);
 }finally{await s.app.close();}
});
