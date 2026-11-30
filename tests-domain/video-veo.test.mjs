import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {GenerationService} from '../server/generation-service.mjs';
import {CloudGenerationService} from '../server/cloud/beta.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';
import {quotedVideoProvider} from '../server/quoted-video.mjs';
import {veoConnection} from '../server/veo-video.mjs';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

const project='aiadcast-veo-fixture';
const modelPath=`projects/${project}/locations/us-central1/publishers/google/models/veo-3.1-generate-001`;
const operationName=modelPath+'/operations/job-0001';
const endpoint='https://us-central1-aiplatform.googleapis.com/v1/';
const credentials=JSON.stringify({type:'service_account',project_id:project,client_email:`test@${project}.iam.gserviceaccount.com`,
  private_key:generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey});
const photo='data:image/jpeg;base64,/9j/2Q==';
const movie=Buffer.from([0,0,0,12,102,116,121,112,105,115,111,109]);
const input={purpose:'feed-motion',requestId:'feed-veo-fixture',seconds:8,ratio:'16:9',music:false,voice:false,
  musicStyle:'',voiceStyle:'',narration:'',promptMode:'auto',shots:['Move around the cup','Show the surface','Hold on the cup'],
  references:[photo,photo,photo,photo],brief:{kind:'product',title:'Cup',description:'A ceramic cup',emphasis:''}};

for(const engine of ['sqlite','pg'])test(`one-page motion uses Veo only and retains the same job in ${engine}`,async t=>{
  const keys=['AIADCAST_VEO_SERVICE_ACCOUNT_JSON','AIADCAST_VIDEO_PROVIDER','TOPVIEW_API_PLATFORM_KEY'];
  const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
  Object.assign(process.env,{AIADCAST_VIDEO_PROVIDER:'topview',TOPVIEW_API_PLATFORM_KEY:'mock-only'});
  delete process.env.AIADCAST_VEO_SERVICE_ACCOUNT_JSON;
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
  let ready=false,auth=0,rejectSubmission=false;
  t.mock.method(globalThis,'fetch',async(raw,options)=>{
    const url=String(raw);
    if(url==='https://oauth2.googleapis.com/token'){
      auth++;
      assert.equal(options.body.get('grant_type'),'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const claims=JSON.parse(Buffer.from(options.body.get('assertion').split('.')[1],'base64url'));
      assert.equal(claims.scope,'https://www.googleapis.com/auth/cloud-platform');
      return Response.json({access_token:'mock-token',expires_in:3600});
    }
    assert.equal(options.headers.Authorization,'Bearer mock-token');
    if(url===endpoint+'publishers/google/models/veo-3.1-generate-001'){
      assert.equal(options.method,'GET');
      return Response.json({name:'publishers/google/models/veo-3.1-generate-001'});
    }
    if(url===`https://cloudresourcemanager.googleapis.com/v1/projects/${project}:testIamPermissions`){
      assert.deepEqual(JSON.parse(options.body).permissions,['aiplatform.endpoints.predict']);
      return Response.json({permissions:['aiplatform.endpoints.predict']});
    }
    if(url===endpoint+modelPath+':predictLongRunning'){
      submissions.push(JSON.parse(options.body));
      return rejectSubmission?new Response(null,{status:403}):Response.json({name:operationName});
    }
    assert.equal(url,endpoint+modelPath+':fetchPredictOperation');
    assert.deepEqual(JSON.parse(options.body),{operationName});
    return Response.json(ready?{done:true,response:{videos:[{mimeType:'video/mp4',bytesBase64Encoded:movie.toString('base64')}]}}:{done:false});
  });

  assert.equal((await veoConnection()).state,'missing_credentials');
  assert.equal((await service.status()).feedMotionVideo.available,false);
  await assert.rejects(service.startVideo(input),/VIDEO_TRIAL_UNAVAILABLE/);
  assert.equal(auth,0);
  process.env.AIADCAST_VEO_SERVICE_ACCOUNT_JSON=credentials;
  assert.equal((await veoConnection()).state,'connected');
  assert.equal(submissions.length,0);
  const status=await service.status();
  assert.equal(status.videoProvider,'topview');
  assert.equal(status.feedMotionVideo.available,true);
  for(const invalid of [{seconds:10},{ratio:'4:3'},{pilot:'gemini'},{music:true}]){
    await assert.rejects(service.startVideo({...input,...invalid}),/INVALID_VIDEO/);
  }
  await service.startVideo(input);
  await service.startVideo(input);
  assert.equal(submissions.length,1);
  assert.equal(auth,1);
  assert.deepEqual(submissions[0].parameters,{aspectRatio:'16:9',durationSeconds:8,resolution:'720p',generateAudio:false,sampleCount:1});
  assert.equal(submissions[0].instances[0].referenceImages.length,3);
  assert.equal(submissions[0].instances[0].referenceImages[0].image.mimeType,'image/jpeg');
  assert.match(submissions[0].instances[0].prompt,/0–2s|0–2 sec|0–2 seconds/);
  assert.equal((await service.ledger.job(input.requestId)).model_revision,quotedVideoProvider('veo').revision);
  await assert.rejects(service.startVideo({...input,purpose:undefined}),/IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(await service.videoResult(input.requestId),{state:'running'});
  ready=true;
  assert.deepEqual(await service.videoResult(input.requestId),{state:'ready'});
  assert.deepEqual(await service.videoResult(input.requestId,true),movie);

  rejectSubmission=true;
  const vertical={...input,requestId:'feed-veo-denied',ratio:'9:16'};
  await service.startVideo(vertical);
  assert.equal(submissions[1].parameters.aspectRatio,'9:16');
  assert.deepEqual(await service.videoResult(vertical.requestId),{state:'failed',code:'VIDEO_PROVIDER_PERMISSION'});
  const budget=await service.ledger.budget(service.period());
  assert.equal(budget.spent_micros,1_600_000);
  assert.equal(budget.held_micros,0);
});
