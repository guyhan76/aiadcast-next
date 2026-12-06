import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {GenerationService} from '../server/generation-service.mjs';
import {CloudGenerationService} from '../server/cloud/beta.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';
import {quotedVideoProvider} from '../server/quoted-video.mjs';
import {veoConnection,veoVideo} from '../server/veo-video.mjs';
import {geminiFeedConnection,geminiFeedVideo} from '../server/gemini-omni-video.mjs';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

const model='gemini-omni-1.2-flash';
const endpoint='https://generativelanguage.googleapis.com/v1beta/';
const photo='data:image/jpeg;base64,/9j/2Q==';
const input={purpose:'feed-motion',requestId:'feed-omni-fixture',seconds:8,ratio:'16:9',music:false,voice:false,
  musicStyle:'',voiceStyle:'',narration:'',promptMode:'auto',shots:['Move around the cup','Show the surface','Hold on the cup'],
  references:[photo,photo,photo,photo],brief:{kind:'product',title:'Cup',description:'A ceramic cup',emphasis:''}};
function mockMovie(seconds){
  const box=(type,payload)=>{const header=Buffer.alloc(8);header.writeUInt32BE(8+payload.length);header.write(type,4);return Buffer.concat([header,payload]);};
  const mvhd=Buffer.alloc(20);mvhd.writeUInt32BE(1000,12);mvhd.writeUInt32BE(seconds*1000,16);
  return Buffer.concat([box('ftyp',Buffer.from('isom')),box('moov',box('mvhd',mvhd))]);
}
const movie=mockMovie(8);
const keys=['AIADCAST_VEO_SERVICE_ACCOUNT_JSON','AIADCAST_VIDEO_PROVIDER','TOPVIEW_API_PLATFORM_KEY','GEMINI_API_KEY'];
function restoreEnv(t){
  const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
}

for(const engine of ['sqlite','pg'])test('one-page motion uses Gemini only and retains the same job in '+engine,async t=>{
  restoreEnv(t);
  Object.assign(process.env,{AIADCAST_VIDEO_PROVIDER:'topview',TOPVIEW_API_PLATFORM_KEY:'mock-only'});
  delete process.env.AIADCAST_VEO_SERVICE_ACCOUNT_JSON;delete process.env.GEMINI_API_KEY;
  let service;
  if(engine==='pg'){
    const pool=await pgPool();t.after(()=>pool.end());
    const db=await new PostgresDatabase(pool,'aiadcast_user_'+'7'.repeat(32)).initialize();
    service=await new CloudGenerationService().initialize({db,budgetMicros:5_000_000});
  }else{
    service=new GenerationService({budgetMicros:5_000_000});
    t.after(()=>service.close());
  }
  service.adminTestUnlimited=true;
  const submissions=[];
  let ready=false,metadataReads=0,rejectSubmission=false,clip=movie,metadataStatus=200;
  t.mock.method(globalThis,'fetch',async(raw,options)=>{
    const url=String(raw);
    assert.equal(options.headers['x-goog-api-key'],'gemini-mock-only');
    if(url===endpoint+'models/'+model){
      metadataReads++;assert.equal(options.method,'GET');
      return metadataStatus===200?Response.json({name:'models/'+model}):new Response(null,{status:metadataStatus});
    }
    if(url===endpoint+'interactions'){
      assert.equal(options.method,'POST');submissions.push(JSON.parse(options.body));
      return rejectSubmission?new Response(null,{status:402}):Response.json({id:'mock-interaction-'+submissions.length});
    }
    assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/interactions\/mock-interaction-\d+$/);
    assert.equal(options.method,'GET');
    return Response.json(ready?{status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',data:clip.toString('base64')}]}],usage:{total_input_tokens:1000,total_output_tokens:46336}}:{status:'in_progress'});
  });

  assert.equal((await geminiFeedConnection()).state,'missing_credentials');
  assert.equal((await service.status()).feedMotionVideo.available,false);
  await assert.rejects(service.startVideo(input),/VIDEO_TRIAL_UNAVAILABLE/);
  assert.equal(metadataReads,0);
  process.env.GEMINI_API_KEY='gemini-mock-only';
  assert.equal((await geminiFeedConnection()).state,'model_available');
  assert.equal(submissions.length,0);
  const status=await service.status();
  assert.equal(status.videoProvider,'topview');
  assert.equal(status.feedMotionVideo.available,true);
  assert.equal(quotedVideoProvider('veo').model,model);
  assert.equal(quotedVideoProvider('veo','unknown-revision'),null);
  for(const invalid of [{seconds:10},{ratio:'4:3'},{pilot:'gemini'},{music:true},{voice:true}]){
    await assert.rejects(service.startVideo({...input,...invalid}),/INVALID_VIDEO/);
  }
  metadataStatus=401;
  await assert.rejects(service.startVideo({...input,requestId:'feed-omni-invalid-key'}),/VIDEO_PROVIDER_AUTH/);
  assert.equal(submissions.length,0);
  metadataStatus=200;
  await service.startVideo(input);
  await service.startVideo(input);
  assert.equal(submissions.length,1);
  assert.deepEqual(submissions[0].response_format,{type:'video',aspect_ratio:'16:9',duration:'8s',resolution:'720p'});
  assert.equal(submissions[0].model,model);
  assert.equal(submissions[0].background,true);
  assert.equal(submissions[0].store,true);
  assert.equal(submissions[0].input.filter(part=>part.type==='image').length,3);
  assert.equal(submissions[0].input[0].mime_type,'image/jpeg');
  assert.match(submissions[0].input.at(-1).text,/Do not add on-screen text/);
  assert.equal((await service.ledger.job(input.requestId)).model_revision,geminiFeedVideo.revision);
  await assert.rejects(service.startVideo({...input,purpose:undefined}),/IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(await service.videoResult(input.requestId),{state:'running'});
  ready=true;
  assert.deepEqual(await service.videoResult(input.requestId),{state:'ready'});
  assert.deepEqual(await service.videoResult(input.requestId,true),movie);

  rejectSubmission=true;
  const vertical={...input,requestId:'feed-omni-denied',ratio:'9:16'};
  await service.startVideo(vertical);
  assert.equal(submissions[1].response_format.aspect_ratio,'9:16');
  assert.deepEqual(await service.videoResult(vertical.requestId),{state:'failed',code:'VIDEO_PROVIDER_BALANCE'});
  await service.startVideo(vertical);
  assert.equal(submissions.length,2);
  rejectSubmission=false;
  clip=mockMovie(6);
  const wrong={...input,requestId:'feed-omni-wrong-duration'};
  await service.startVideo(wrong);
  assert.deepEqual(await service.videoResult(wrong.requestId),{state:'failed'});
  const budget=await service.ledger.budget(service.period());
  // Even the unusable completed output can be charged by the provider.
  assert.equal(budget.spent_micros,2*(46336*12+1500));
  assert.equal(budget.held_micros,0);
});

test('legacy Vertex operations are read-only and cannot enable new feed motion',async t=>{
  restoreEnv(t);
  delete process.env.GEMINI_API_KEY;delete process.env.AIADCAST_VEO_SERVICE_ACCOUNT_JSON;
  const project='aiadcast-veo-fixture',path='projects/'+project+'/locations/us-central1/publishers/google/models/veo-3.1-generate-001';
  const operationName=path+'/operations/job-0001';
  const vertex='https://us-central1-aiplatform.googleapis.com/v1/';
  const credentials=JSON.stringify({type:'service_account',project_id:project,client_email:'test@'+project+'.iam.gserviceaccount.com',
    private_key:generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey});
  assert.equal((await veoConnection()).state,'missing_credentials');
  process.env.AIADCAST_VEO_SERVICE_ACCOUNT_JSON=credentials;
  const legacy=quotedVideoProvider('veo',veoVideo.revision);
  assert.ok(legacy);assert.equal(quotedVideoProvider('veo').key(),undefined);
  await assert.rejects(legacy.submit(legacy.key(),{}),/LEGACY_VEO_DISABLED/);
  let polls=0;
  t.mock.method(globalThis,'fetch',async(raw,options)=>{
    const url=String(raw);
    if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'mock-token',expires_in:3600});
    assert.equal(options.headers.Authorization,'Bearer mock-token');
    if(url===vertex+'publishers/google/models/veo-3.1-generate-001')return Response.json({name:'publishers/google/models/veo-3.1-generate-001'});
    if(url==='https://cloudresourcemanager.googleapis.com/v1/projects/'+project+':testIamPermissions')return Response.json({permissions:['aiplatform.endpoints.predict']});
    assert.equal(url,vertex+path+':fetchPredictOperation');
    assert.deepEqual(JSON.parse(options.body),{operationName});polls++;
    return Response.json({done:true,response:{videos:[{mimeType:'video/mp4',bytesBase64Encoded:movie.toString('base64')}]}});
  });
  assert.equal((await veoConnection()).state,'connected');
  assert.deepEqual(await quotedVideoProvider('veo').poll('gemini-mock-only',operationName,true),{state:'ready',file:movie});
  assert.equal(polls,1);
  await assert.rejects(quotedVideoProvider('veo').poll('gemini-mock-only','unknown-id'),/INVALID_FEED_PROVIDER_ID/);
});
