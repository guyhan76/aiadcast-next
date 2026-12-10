import {literalCopyRequest,editLiteralCopy,literalReviewResponse,withCopyCloseups} from './literal-copy-edit.mjs';
import {reviewPoseResult} from './edit-vision.mjs';
import {requestsOfferReflow,offerReflowGuidance,offerReflowResponse,reflowRepairDifferences} from './offer-reflow-review.mjs';
import {readWords} from './image-words.mjs';
import {restorationRequest,restorationEditGuidance,withRestorationReview} from './product-restoration-review.mjs';
import {OpenAIImageAdapter,ProviderFailure,carouselProviderInputs,completeAdRequest} from './openai-image-adapter.mjs';
import {withCarouselCopy} from './story-carousel.mjs';
import {carouselSkillSelection} from './automatic-image-skills.mjs';
import {imageRecipes} from '../src/image-skills.ts';
import {motionCard,motionGuide,motionInstructions,motionProductPhotos,reviewMotionCard} from './motion-card.mjs';

const recipeById=new Map(imageRecipes.map(recipe=>[recipe.id,recipe]));
const imageEndpoints=new Set(['https://api.openai.com/v1/images/edits','https://api.openai.com/v1/images/generations']);

// Check the final outbound prompt, after source filtering and action guidance.
export function carouselSkillTransport(fetchImpl,request){
 if(request.batchDirection?.storyVersion!==3)return fetchImpl;
 const selection=carouselSkillSelection(withCarouselCopy(request));
 const instructions=[selection.primary,...selection.accents].map(id=>'['+id+'] '+recipeById.get(id).instruction);
 return (url,init)=>{
  if(!imageEndpoints.has(url))return fetchImpl(url,init);
  const multipart=init.body instanceof FormData;
  const fields=multipart?init.body:JSON.parse(init.body);
  const prompt=multipart?fields.get('prompt'):fields.prompt;
  if(typeof prompt!=='string'||!prompt.trim())throw Error('INVALID_CAROUSEL_SKILL_PROMPT');
  const missing=instructions.filter(line=>!prompt.includes(line));
  if(!missing.length)return fetchImpl(url,init);
  const amended=prompt+'\nApply these selected visual treatments to the approved card. Keep instructions private and honor the approved copy, subject and exclusions.\n'+missing.join('\n');
  if(multipart)fields.set('prompt',amended);
  else fields.prompt=amended;
  return fetchImpl(url,{...init,body:multipart?fields:JSON.stringify(fields)});
 };
}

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
 async editRegion(options){
  const change=options.mask?.scene&&!options.mask.regionHints?.length&&literalCopyRequest(options.prompt);
  if(change&&this.selectiveEditReady){
   return editLiteralCopy(this,options,change,readReview,input=>super.editRegion(input));
  }
  if(options.mask?.scene&&options.repairDifferences?.length&&requestsOfferReflow(options.prompt)){
   options={...options,repairDifferences:reflowRepairDifferences(options.repairDifferences)};
  }
  const request=options.reviewProduct!==false && options.mask?.scene && restorationRequest(options.prompt);
  if(!request)return super.editRegion(options);
  if(!options.references?.length)throw new ProviderFailure('EDIT_TARGET_UNCLEAR',{uncertain:false,knownCostMicros:0});
  const directions=[options.prompt,restorationEditGuidance];
  if(request.cta)directions.push('Add a legible, explicit call to action in the language of the ad, appropriate to the requested goal. Typeset the invitation in the ad itself; a price alone cannot serve as the invitation.');
  return super.editRegion({...options,prompt:directions.join('\n')});
 }
 async reviewPose(region,final,attemptId){
  const request=region.reviewProduct!==false && region.mask?.scene && restorationRequest(region.prompt);
  const review=async()=>{
   const change=region.mask?.scene&&!region.mask.regionHints?.length&&literalCopyRequest(region.prompt);
   if(change){
    const guidance='Read the entire line containing the old phrase in image 1 and transcribe the corresponding full line from image 2 independently. Include that pair exactly once in copy. Inspect the actual glyphs, including Hangul vowels and final consonants. Report unreadable characters as missing. Check all other copy and product details normally.';
    return reviewPoseResult({scene:true,productReferences:region.reviewProduct?region.references:undefined,
     prompt:region.prompt+'\n'+guidance,attemptId,apiKey:this.apiKey,fetchImpl:await withCopyCloseups(this.fetchImpl,region.source,final),timeoutMs:this.timeoutMs,
     readResponse:async(response,limit)=>literalReviewResponse(await readReview(response,limit),change)},region.source,final);
   }
   if(!region.mask?.scene||!requestsOfferReflow(region.prompt))return super.reviewPose(region,final,attemptId);
   return reviewPoseResult({scene:true,productReferences:region.reviewProduct?region.references:undefined,
    prompt:region.prompt+'\n'+offerReflowGuidance,attemptId,apiKey:this.apiKey,fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,
    readResponse:async(response,limit)=>offerReflowResponse(await readReview(response,limit))},region.source,final);
  };
  if(!request)return review();
  if(!region.reviewProduct || !region.references?.length)throw new ProviderFailure('EDIT_TARGET_UNCLEAR',{uncertain:false});
  const words=request.cta?await readWords(final.bytes).catch(()=>[]):[];
  return withRestorationReview(request,region.references.length,words.map(word=>word.text).join(' '),
   review);
 }
 async generateResponse(options){
  const {request,source,references=[],attemptId}=options;
  const action=completeAdRequest(request)&&motionCard(request);
  const transport=carouselSkillTransport(this.fetchImpl,request);
  if(!action){
   if(transport===this.fetchImpl)return super.generateResponse(options);
   return new OpenAIImageAdapter({apiKey:this.apiKey,timeoutMs:this.timeoutMs,fetchImpl:transport}).generateResponse(options);
  }
  const inputs=carouselProviderInputs(request,source,references);
  const guide=await motionGuide(action,inputs);
  // Keep concurrent jobs isolated. Never replace the fetch method on the shared adapter.
  const generator=new OpenAIImageAdapter({apiKey:this.apiKey,timeoutMs:this.timeoutMs,fetchImpl:actionTransport(transport,action,guide)});
  const result=await generator.generateResponse(options);
  return reviewMotionCard({result,action,request,productPhotos:motionProductPhotos(inputs),
   visionOptions:{attemptId,apiKey:this.apiKey,fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,readResponse:readReview}});
 }
}
