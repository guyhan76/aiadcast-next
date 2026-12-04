import {OpenAIImageAdapter,ProviderFailure,carouselProviderInputs,completeAdRequest} from './openai-image-adapter.mjs';
import {motionCard,motionGuide,motionInstructions,motionProductPhotos,reviewMotionCard} from './motion-card.mjs';

// The image adapter builds the canonical prompt, selects evidence and composites the
// artwork. Attach the movement study only to the outgoing initial image request.
function actionTransport(fetchImpl,action,guide) {
 return (url,init)=>{
  if(!['https://api.openai.com/v1/images/edits','https://api.openai.com/v1/images/generations'].includes(url))return fetchImpl(url,init);
  const headers=new Headers(init.headers);
  let body=init.body, guideIndex=0;
  if(typeof body==='string'){
   const fields=JSON.parse(body);
   if(!guide){
    fields.prompt+='\n'+motionInstructions(action,0);
    return fetchImpl(url,{...init,body:JSON.stringify(fields)});
   }
   body=new FormData();
   for(const [name,value] of Object.entries(fields))body.set(name,String(value));
   headers.delete('Content-Type');
   url='https://api.openai.com/v1/images/edits';
  }
  if(guide){
   const single=body.get('image');
   if(single){body.delete('image');body.append('image[]',single,single.name);}
   const count=body.getAll('image[]').length;
   if(count<10){
    guideIndex=count+1;
    body.append(count?'image[]':'image',new Blob([guide.bytes],{type:guide.mime}),'movement-study.jpg');
   }
  }
  body.set('prompt',body.get('prompt')+'\n'+motionInstructions(action,guideIndex));
  return fetchImpl(url,{...init,headers,body});
 };
}

async function readReview(response,limit){
 const chunks=[];let length=0;
 for await(const chunk of response.body){
  length+=chunk.length;
  if(length>limit)throw new ProviderFailure('PROVIDER_INVALID_RESPONSE');
  chunks.push(chunk);
 }
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch{throw new ProviderFailure('PROVIDER_INVALID_RESPONSE');}
}

export class MotionImageAdapter extends OpenAIImageAdapter {
 async generateResponse(options){
  const {request,source,references=[],attemptId}=options;
  const action=completeAdRequest(request)&&motionCard(request);
  if(!action)return super.generateResponse(options);
  const inputs=carouselProviderInputs(request,source,references);
  const guide=await motionGuide(action,inputs);
  // Keep concurrent jobs isolated. Never replace the fetch method on the shared adapter.
  const generator=new OpenAIImageAdapter({apiKey:this.apiKey,timeoutMs:this.timeoutMs,fetchImpl:actionTransport(this.fetchImpl,action,guide)});
  const result=await generator.generateResponse(options);
  return reviewMotionCard({result,action,request,productPhotos:motionProductPhotos(inputs),
   visionOptions:{attemptId,apiKey:this.apiKey,fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,readResponse:readReview}});
 }
}
