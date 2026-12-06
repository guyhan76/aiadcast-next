import {createPrivateKey,sign} from 'node:crypto';
import {validVideoShots} from '../src/video-prompt.ts';
import {feedMotionSeconds,legacyFeedMotionSeconds} from '../src/video-duration.ts';

const model='veo-3.1-generate-001';
const location='us-central1';
const publisherModel=`publishers/google/models/${model}`;
const endpoint=`https://${location}-aiplatform.googleapis.com/v1/`;
const tokenEndpoint='https://oauth2.googleapis.com/token';
const scope='https://www.googleapis.com/auth/cloud-platform';
const maxVideoBytes=48*1024*1024;
const estimatedMicrosPerSecond=200_000;
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
let cachedSecret,cachedCredentials;

function credentials(){
  const raw=process.env.AIADCAST_VEO_SERVICE_ACCOUNT_JSON;
  if(raw===cachedSecret)return cachedCredentials;
  cachedSecret=raw;
  cachedCredentials=undefined;
  if(!raw)return;
  try{
    const {type,project_id:project,client_email:email,private_key}=JSON.parse(raw);
    if(type!=='service_account'||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)||typeof email!=='string'||!email.endsWith('.iam.gserviceaccount.com'))return;
    const key=createPrivateKey(private_key);
    if(key.asymmetricKeyType==='rsa')cachedCredentials={project,email,key};
  }catch{/* Configuration errors must not log credential contents. */}
  return cachedCredentials;
}

async function accessToken(account){
  if(account.token&&Date.now()<account.expiresAt)return account.token;
  if(account.refresh)return account.refresh;
  account.refresh=(async()=>{
    const iat=Math.floor(Date.now()/1000);
    const unsigned=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:account.email,scope,aud:tokenEndpoint,iat,exp:iat+3600});
    const assertion=unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),account.key).toString('base64url');
    const response=await fetch(tokenEndpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
    if(!response.ok){await response.body?.cancel();throw Object.assign(Error('VEO_AUTH_FAILED'),{providerStatus:401});}
    const {access_token:token,expires_in:seconds}=await response.json();
    if(typeof token!=='string'||!token||!Number.isFinite(seconds)||seconds<=0)throw Object.assign(Error('VEO_AUTH_FAILED'),{providerStatus:401});
    account.token=token;
    account.expiresAt=Date.now()+Math.max(0,seconds-60)*1000;
    return token;
  })();
  try{return await account.refresh;}finally{account.refresh=undefined;}
}

function modelPath(account){return `projects/${account.project}/locations/${location}/${publisherModel}`;}

async function googleRequest(account,url,body,maximumBytes=64*1024){
  const response=await fetch(url,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(18000),
    headers:{Authorization:'Bearer '+await accessToken(account),...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  if(response.status===401)account.expiresAt=0;
  if(!response.ok){
    await response.body?.cancel();
    throw Object.assign(Error('VEO_REQUEST_FAILED'),{providerStatus:response.status});
  }
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.length;
    if(size>maximumBytes)throw Error('VEO_RESPONSE_TOO_LARGE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Metadata and IAM checks send no prompt or assets and cannot start a generation.
export async function veoConnection(){
  const account=credentials();
  if(!account)return {state:process.env.AIADCAST_VEO_SERVICE_ACCOUNT_JSON?'invalid_credentials':'missing_credentials',model};
  try{await accessToken(account);}catch(error){return {state:'auth_failed',model,httpStatus:error.providerStatus??null};}
  const [metadata,permission]=await Promise.allSettled([
    googleRequest(account,endpoint+publisherModel),
    googleRequest(account,`https://cloudresourcemanager.googleapis.com/v1/projects/${account.project}:testIamPermissions`,{permissions:['aiplatform.endpoints.predict']})
  ]);
  return {state:metadata.status==='fulfilled'&&permission.status==='fulfilled'&&permission.value.permissions?.includes('aiplatform.endpoints.predict')?'connected':'unverified',model,
    modelRead:metadata.status==='fulfilled',modelHttpStatus:metadata.status==='rejected'?metadata.reason.providerStatus??null:200,
    predictPermission:permission.status==='fulfilled'?Boolean(permission.value.permissions?.includes('aiplatform.endpoints.predict')):null,
    permissionHttpStatus:permission.status==='rejected'?permission.reason.providerStatus??null:200};
}

export const veoVideo={
  model,revision:`veo/${model}/feed-motion-v1`,singleSubmit:true,
  key:credentials,
  credits:prices=>prices[legacyFeedMotionSeconds],
  accepts:body=>body.seconds===feedMotionSeconds&&['16:9','9:16'].includes(body.ratio)&&body.promptMode==='auto'&&
    validVideoShots(body.shots)&&body.manualPrompt===undefined&&body.music===false&&body.voice===false&&
    Array.isArray(body.references)&&body.references.length>=1&&body.references.length<=8,
  upload:async()=>[],
  async estimate(account,input){
    // Token exchange precedes the paid-job reservation and cannot start a video.
    try{await accessToken(account);}catch{throw Object.assign(Error('VEO_AUTH_FAILED'),{videoPreflightCode:'VIDEO_PROVIDER_AUTH'});}
    return input.parameters.durationSeconds*estimatedMicrosPerSecond;
  },
  input(plan){
    const [direction,...references]=plan.content;
    const referenceImages=references.slice(0,3).map(({image_url:{url}})=>{
      const [,mimeType,bytesBase64Encoded]=/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(url);
      return {image:{mimeType,bytesBase64Encoded},referenceType:'asset'};
    });
    const prompt=direction.text+'\nFilm only the moving scene for a single fixed-page ad. Keep important subjects and actions near the center for the final layout. The app adds the title, caption and company logo separately. Do not render on-screen text or overlay a logo.';
    return {instances:[{prompt,referenceImages}],parameters:{aspectRatio:plan.ratio,durationSeconds:plan.duration,
      resolution:'720p',generateAudio:false,sampleCount:1}};
  },
  async submit(account,input){
    const response=await googleRequest(account,endpoint+modelPath(account)+':predictLongRunning',input);
    if(!operationId(account,response.name))throw Error('VEO_MISSING_OPERATION');
    return response.name;
  },
  async poll(account,operationName,download){
    if(!operationId(account,operationName))throw Error('VEO_INVALID_OPERATION');
    const result=await googleRequest(account,endpoint+modelPath(account)+':fetchPredictOperation',{operationName},Math.ceil(maxVideoBytes*4/3)+65536);
    if(result.error)return {state:'failed'};
    if(result.done!==true)return {state:'running'};
    const video=result.response?.videos?.[0];
    const encoded=video?.bytesBase64Encoded;
    if(video?.mimeType!=='video/mp4'||typeof encoded!=='string'||encoded.length>Math.ceil(maxVideoBytes/3)*4||
      Buffer.from(encoded.slice(0,16),'base64').toString('ascii',4,8)!=='ftyp')return {state:'failed'};
    return download?{state:'ready',file:Buffer.from(encoded,'base64')}:{state:'ready'};
  }
};

function operationId(account,name){
  const prefix=modelPath(account)+'/operations/';
  return typeof name==='string'&&name.startsWith(prefix)&&/^[A-Za-z0-9_-]{1,200}$/.test(name.slice(prefix.length));
}
