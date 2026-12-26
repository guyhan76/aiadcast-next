import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {ContactLineImageAdapter} from '../server/contact-line-edit.mjs';
import {GenerationService} from '../server/generation-service.mjs';
import {batchPrice} from '../src/batch-price.ts';
import {motionCard,motionGuide} from '../server/motion-card.mjs';
import {carouselPlanningPayload} from '../server/story-carousel.mjs';

const base={mode:'creative',subjectType:'service',productName:'Studio',productProfile:{category:'services'},brief:'Studio',source:null,references:[],copy:{title:'Studio'},specifications:[],creativeDirection:{visual:{id:'auto'}},output:{format:'1:1',locale:'ko',showDimensions:false,compositionKey:'snapshot'}};
const scene=(currentScene,rest={})=>({...base,batchDirection:{role:'story',modelPolicy:'new',direction:'Approved storyboard data: '+JSON.stringify({currentScene,sequence:['러너가 달리는 장면']}),...rest}});
test('scope action to the depicted person and to the current card',()=>{
 assert.equal(motionCard(scene('쇼케이스에 놓인 러닝화')),null);
 assert.equal(motionCard(scene('운동장',{actionType:'action'})).kind,'action');
 assert.equal(motionCard(scene('달리는 선수',{modelPolicy:'none',actionType:'run'})),null);
 assert.equal(motionCard({...base,brief:'running shoes for runners'}),null);
 assert.equal(motionCard({...base,brief:'달리는 남자를 표현해주세요.',output:{...base.output,exactText:{version:2}}}).kind,'run');
 assert.equal(motionCard({...base,brief:'작업자가 상자를 들고 계단을 오른다.'}).kind,'carry');
 assert.equal(motionCard({...base,brief:'모델이 춤추는 장면'}).kind,'action');
 assert.equal(motionCard({...base,brief:'러너가 달리는 모습',output:{...base.output,showDimensions:true}}),null);
});

test('the planning schema negotiates action labels with current clients',()=>{
 const request={planVersion:3,style:'auto',count:4,brief:'달리는 사람',targetLocale:'ko',references:[]};
 const card=r=>carouselPlanningPayload(r).response_format.json_schema.schema.properties.cards.items;
 assert.equal(card(request).required.includes('actionType'),false);
 assert.ok(card({...request,classifyMotion:true}).properties.actionType.enum.includes('still'));
});
test('bundled motion references decode and uploaded action references have priority',async()=>{
 const inputs={request:base,source:null,references:[]};
 for(const kind of ['run','carry']){
  const guide=await motionGuide({kind},inputs);
  assert.equal((await sharp(guide.bytes).metadata()).format,'jpeg');
 }
 assert.equal(await motionGuide({kind:'run'},{...inputs,request:{...base,creativeDirection:{additionalInstructions:'착용 참고 사진 사용'}},source:{sha256:'a'}}),null);
 assert.equal(await motionGuide({kind:'action'},inputs),null);
});

const body={actionVisible:true,limbsConnected:true,handsAndFeetCoherent:true,supportAndContactPlausible:true,visibleWornShoes:2,
 wornFeet:[{wearer:1,foot:'left',face:'outer',boxIndex:0},{wearer:1,foot:'right',face:'inner',boxIndex:1}],
 products:[{x:0,y:500,w:550,h:430},{x:680,y:280,w:210,h:200}]};
const item={outlineAndPanels:'match',colorsAndMaterials:'match',logoSideAndOrientation:'match',markingsAndPlacement:'match',visibleWornShoes:2,
 shoeFaces:[{expected:'outer',observed:'outer'},{expected:'inner',observed:'inner'}]};
const usage={input_tokens:2,input_tokens_details:{text_tokens:1,image_tokens:1},output_tokens:1};
const artwork=await sharp({create:{width:1024,height:1024,channels:3,background:'#233'}}).png().toBuffer();
const photo=await sharp({create:{width:80,height:50,channels:3,background:'#afb'}}).png().toBuffer();
async function run({product=true,first=body,second={product:item},brief='모델이 달리는 순간',calls}){
 const descriptor={sha256:'a'.repeat(64),purpose:'subject',width:80,height:50};
 const provider=new ContactLineImageAdapter({apiKey:'fixture',fetchImpl:async(url,{body:payload})=>{
  if(url.includes('/images/')){
   calls.push('image');
   if(motionCard({...base,brief})){
    assert.ok(payload instanceof FormData);assert.match(payload.get('prompt'),/HUMAN ACTION/);
    const parts=product?payload.getAll('image[]'):payload.getAll('image');
    assert.equal(parts.length,product?2:1);
    if(product)assert.deepEqual(Buffer.from(await parts[0].arrayBuffer()),photo);
    assert.equal(parts.at(-1).name,'movement-study.jpg');
   }
   return Response.json({data:[{b64_json:artwork.toString('base64')}],usage});
  }
  const q=JSON.parse(payload),name=q.response_format.json_schema.name,imgs=q.messages[1].content.slice(1);
  calls.push(name);
  if(name==='printed_prices')return Response.json({usage:{prompt_tokens:100,completion_tokens:10},choices:[{finish_reason:'stop',message:{content:'{"items":[]}'}}]});
  const isPose=name==='review_generated_action';
  assert.equal(imgs.length,isPose?1:4);
  if(!isPose){
   const size=async x=>sharp(Buffer.from(x.image_url.url.split(',')[1],'base64')).metadata();
   assert.equal((await size(imgs[0])).width,1024);
   assert.notEqual((await size(imgs[1])).height,(await size(imgs[2])).height);
   assert.equal((await size(imgs[3])).width,80);
  }
  return Response.json({usage:{prompt_tokens:100,completion_tokens:10},choices:[{finish_reason:'stop',message:{content:JSON.stringify(isPose?first:second)}}]});
 }});
 return provider.generate({attemptId:'fixture',request:{...base,brief,...(product?{subjectType:'physical-product',source:descriptor,productName:'운동화'}:{})},
  source:product?{...descriptor,bytes:photo,mime:'image/png'}:null,references:[]});
}
test('production adapter accepts both confirmed shoe faces and bills both reviews',async()=>{
 const calls=[];const result=await run({calls});
 assert.deepEqual(calls,['image','review_generated_action','review_generated_action_product','printed_prices']);
 assert.equal(result.cost.microUsd,43+300*2+300);
});
test('the distant shoe alone can hold an image, without retrying the supplier',async()=>{
 const calls=[];const second={product:{...item,shoeFaces:[item.shoeFaces[0],{expected:'inner',observed:'outer'}]}};
 await assert.rejects(run({calls,second}),e=>e.code==='MOTION_PRODUCT_HELD'&&e.knownCostMicros===643);
 assert.equal(calls.filter(c=>c==='image').length,1);
});
test('two shoes cannot belong to the same leg and independent camera-side checks must agree',async()=>{
 await assert.rejects(run({calls:[],first:{...body,wornFeet:[body.wornFeet[0],{...body.wornFeet[1],foot:'left'}]}}),{code:'MOTION_PRODUCT_HELD'});
 await assert.rejects(run({calls:[],first:{...body,wornFeet:[body.wornFeet[0],{...body.wornFeet[1],face:'outer'}]}}),{code:'MOTION_PRODUCT_HELD'});
});
test('broken pose stops before the detail review; failed inspection never passes',async()=>{
 const calls=[];await assert.rejects(run({calls,first:{...body,handsAndFeetCoherent:false}}),e=>e.code==='MOTION_POSE_HELD'&&e.knownCostMicros===343);
 assert.deepEqual(calls,['image','review_generated_action']);
 await assert.rejects(run({calls:[],first:{}}),{code:'MOTION_REVIEW_UNAVAILABLE'});
});
test('a moving service gets only the pose review; static cosmetics keep their original path',async()=>{
 const calls=[];
 await run({calls,product:false,first:{...body,visibleWornShoes:0,products:[],wornFeet:[]}});
 assert.deepEqual(calls,['image','review_generated_action','printed_prices']);calls.length=0;
 await run({calls,product:false,brief:'서 있는 모델이 세럼을 소개한다.'});assert.deepEqual(calls,['image','printed_prices']);
});

test('a real batch receipt releases only the failed action card and a retry cannot spend again',async t=>{
 const id='ads-'+'9'.repeat(64);
 const bytes=await sharp({create:{width:1024,height:1280,channels:3,background:'gray'}}).png().toBuffer();
 let draws=0,inspections=0;
 const adapter=new ContactLineImageAdapter({apiKey:'fixture',fetchImpl:async url=>{
  if(url.includes('/images/')){
   draws++;
   return Response.json({data:[{b64_json:bytes.toString('base64')}],usage});
  }
  inspections++;
  return Response.json({usage:{prompt_tokens:100,completion_tokens:10},choices:[{finish_reason:'stop',message:{content:JSON.stringify({...body,limbsConnected:false})}}]});
 }});
 const service=new GenerationService({enabled:true,testCredits:0,providerConfigured:true,budgetMicros:8000000,adapter});
 t.after(()=>service.close());
 service.recordTestPurchase({purchaseId:'motion-batch',credits:20,unit:'credit-v2'});
 const request={...base,version:1,operation:'image-ad-creative',output:{...base.output,format:'4:5'}};
 const storyPlan={continuity:'같은 계절',cards:[{caption:'첫 장',scene:'눈이 내리는 도심'},{caption:'둘째 장',scene:'남자가 달리는 순간'},{caption:'마지막 장',scene:'조용한 공원'}]};
 const submission={requestId:id,projectId:id,request,batch:{id,count:3,quote:batchPrice(service.wallet(),3),storyPlan}};
 await service.create(submission);await service.waitForIdle();
 const receipt=service.batchSummary(id);
 assert.deepEqual(receipt.jobs.map(j=>j.state),['ready','failed','ready']);
 assert.equal(receipt.jobs[1].errorCode,'MOTION_POSE_HELD');
 assert.equal(receipt.jobs[1].creditCaptured,false);
 assert.deepEqual(receipt.wallet.credits,{available:10,reserved:0});
 assert.equal((await service.create(submission)).reused,true);
 assert.equal(draws,3);assert.equal(inspections,1);
});
