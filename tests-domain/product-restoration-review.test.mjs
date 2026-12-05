import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {OpenAIImageAdapter,hashBytes} from '../server/openai-image-adapter.mjs';
import {prepareSelectiveEdit} from '../server/selective-image-edit.mjs';
import {ContactLineImageAdapter} from '../server/contact-line-edit.mjs';
import {productEditDescriptors} from '../server/edit-product-evidence.mjs';
import {restorationRequest} from '../server/product-restoration-review.mjs';

const prompt='첨부한 이미지의 제품, 쇼핑백, 보증서가 모두 변경되었습니다. 첨부한 이미지의 디자인 멋대로 바꾸면 절대 안됩니다. 첨부한 이미지를 다시 분석해서 다시 만들고 CTA로 연결될 수 있는 이미지로 다시 만드세요.';
const readout=(referenceImage,detail)=>({referenceImage,referenceDetail:detail,editedDetail:detail,verdict:'match'});
const dial={view:'dial',dateAt:'6',bezel:'lettering'};
const good={product:{...readout(3,'date 6 | engraved letters | center gold'),referenceFace:dial,editedFace:dial},shoppingBag:readout(4,'brown | gold logo | long handles'),
 certificate:readout(5,'white | black wordmark | gray lower text'),callToAction:{visibleText:'SHOP NOW',invitesNextStep:true}};
const scene={requestedChangesApplied:true,sceneContinuous:true,unrelatedContentPreserved:true,copy:[],protectedObjects:[],
 camera:{requested:'keep',observed:'other',matches:true},product:{outlineAndPanels:'match',colorsAndMaterials:'match',
 logoSideAndOrientation:'match',markingsAndPlacement:'match',visibleWornShoes:0,shoeFaces:[]}};
const pixel=async color=>sharp({create:{width:96,height:120,channels:3,background:color}}).png().toBuffer();
const bytes=await pixel('#bfb8b0'),edited=await pixel('#bfb8b1');
const region={source:{bytes},sourceHash:hashBytes(bytes),mask:{scene:true},prompt,reviewProduct:true,references:[{bytes},{bytes},{bytes}]};
const withCTA=await sharp(Buffer.from('<svg width="400" height="120"><rect width="400" height="120" fill="white"/><text x="25" y="80" font-family="sans-serif" font-size="54" fill="black">SHOP NOW</text></svg>')).png().toBuffer();
const final={bytes:edited,sha256:hashBytes(edited),cost:{microUsd:10},preservation:{sourceHash:region.sourceHash}};
const finalWithCTA={...final,bytes:withCTA,sha256:hashBytes(withCTA)};
function reviewer(Type,report,inspect=()=>{}){
 return new Type({apiKey:'fixture',enableEdits:true,fetchImpl:async(url,init)=>{
  assert.equal(url,'https://api.openai.com/v1/chat/completions');
  const request=JSON.parse(init.body);
  inspect(request.response_format.json_schema.schema.properties.product.properties.restoration,request.messages[1].content.length-1);
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(report)}}],usage:{prompt_tokens:50,completion_tokens:20}});
 }});
}
test('the generic review can accept a changed shade with no readout of the requested objects or CTA',async()=>{
 const result=await reviewer(OpenAIImageAdapter,scene).reviewPose(region,final,'before');
 assert.equal(result.poseReview.resultHash,final.sha256);
});
for(const [name,changes] of [
 ['missing comparison',undefined],['wrong date/engraving',{...good,product:{...good.product,editedDetail:'date 3 | geometric pattern | center gold'}}],
 ['wrong clock position despite a claimed match',{...good,product:{...good.product,editedFace:{...dial,dateAt:'3'}}}],
 ['wrong bezel despite a claimed match',{...good,product:{...good.product,editedFace:{...dial,bezel:'geometric'}}}],
 ['invented warranty',{...good,certificate:{...good.certificate,verdict:'different'}}],
 ['missing shopping bag',{...good,shoppingBag:undefined}],['no original proof',{...good,shoppingBag:{...good.shoppingBag,referenceImage:2}}],
 ['out-of-range source',{...good,shoppingBag:{...good.shoppingBag,referenceImage:6}}],
 ['price in place of an invitation',{...good,callToAction:{visibleText:'판매가 1,511,190원',invitesNextStep:true}}],
 ['closing narration',{...good,callToAction:{visibleText:'마지막 선택만 남는다.',invitesNextStep:true}}],
 ['all requested details and CTA',good]
])test('scoped final-image review: '+name,async()=>{
 const adapter=reviewer(ContactLineImageAdapter,{...scene,product:{...scene.product,restoration:changes}},(schema,count)=>{
  assert.deepEqual(schema.required,['product','shoppingBag','certificate','callToAction']);
  assert.equal(count,5);
 });
 const candidate=changes===good?finalWithCTA:final;
 const result=adapter.reviewPose(region,candidate,'after');
 if(changes===good)assert.equal((await result).poseReview.resultHash,candidate.sha256);
 else await assert.rejects(result,error=>error.code==='EDIT_POSE_QUALITY_FAILED' && error.knownCostMicros>10 && !!error.editReview);
});
test('a CTA invented by the visual report fails independent reading of the final pixels',async()=>{
 const adapter=reviewer(ContactLineImageAdapter,{...scene,product:{...scene.product,restoration:good}});
 await assert.rejects(adapter.reviewPose(region,final,'no-cta'),error=>error.code==='EDIT_POSE_QUALITY_FAILED');
});
test('the image request carries the original product and accessory photos and explicit CTA direction',async()=>{
 const source={width:96,height:120,sha256:hashBytes(bytes),dataUrl:'data:image/png;base64,'+bytes.toString('base64')};
 const prepared=await prepareSelectiveEdit(source,{mode:'scene'},true);
 const references=await Promise.all(['#223344','#445566','#667788'].map(async color=>{
  const bytes=await pixel(color);
  return {bytes,width:96,height:120,mime:'image/png',sha256:hashBytes(bytes)};
 }));
 let payload;
 const adapter=new ContactLineImageAdapter({enableEdits:true,apiKey:'fixture',fetchImpl:async(_url,init)=>{
  payload=init.body;
  return Response.json({error:{message:'fixture'}},{status:429});
 }});
 await assert.rejects(adapter.editRegion({...prepared,references,prompt,reviewProduct:true,attemptId:'fixture'}));
 const parts=payload.getAll('image[]');
 assert.equal(parts.length,4);
 for(const [i,ref] of references.entries())assert.equal(hashBytes(Buffer.from(await parts[i+1].arrayBuffer())),ref.sha256);
 assert.match(payload.get('prompt'),/clock position of the date aperture/);
 assert.match(payload.get('prompt'),/Add a legible, explicit call to action/);
});

test('restore requests without any product photographs stop before the provider call',async()=>{
 const adapter=new ContactLineImageAdapter({enableEdits:true,apiKey:'fixture',fetchImpl:()=>assert.fail('network')});
 await assert.rejects(adapter.editRegion({...region,references:[]}),error=>error.code==='EDIT_TARGET_UNCLEAR' && error.knownCostMicros===0);
});
test('restoration checks are isolated across concurrent edits and respect CTA removal and unrelated instructions',async()=>{
 assert.equal(restorationRequest('원본 제품은 그대로 유지하고 배경만 밝게 해주세요.'),null);
 const restoreOnly='첨부한 원본 이미지로 제품 포장재를 복원해주세요. CTA 문구는 삭제해주세요.';
 const different={...region,prompt:restoreOnly};
 await Promise.all([
  reviewer(ContactLineImageAdapter,{...scene,product:{...scene.product,restoration:good}},schema=>{
   assert.deepEqual(schema.required,['product','shoppingBag','certificate','callToAction']);
  }).reviewPose(region,finalWithCTA,'watch'),
  reviewer(ContactLineImageAdapter,{...scene,product:{...scene.product,restoration:{product:good.product,packaging:good.shoppingBag}}},schema=>{
   assert.deepEqual(schema.required,['product','packaging']);
  }).reviewPose(different,final,'package'),
  reviewer(ContactLineImageAdapter,scene,schema=>assert.equal(schema,undefined)).reviewPose({...region,prompt:'배경을 밝게'},final,'ordinary')
 ]);
});
test('a card retains its own mixed and protected accessory sheets alongside the correct variant',()=>{
 const assets=['watch','side','bag-sheet','certificate','other-watch','style'].map(sha256=>({sha256}));
 const referenceRoles=assets.map(({sha256},i)=>({referenceId:sha256,role:['subject','subject','mixed','subject','subject','style'][i],productGroup:[1,1,null,null,2,null][i]}));
 for(const protectedRegions of [[],[{referenceId:'bag-sheet',kind:'accessory'},{referenceId:'certificate',kind:'accessory'}]]){
  const request={subjectType:'physical-product',batchDirection:{referenceRoles,referenceIds:['watch','bag-sheet','style',...(protectedRegions.length?['certificate']:[])],protectedRegions}};
  const ids=productEditDescriptors(request,assets).map(a=>a.sha256);
  assert.ok(ids.includes('watch')&&ids.includes('bag-sheet'));
  assert.ok(ids.includes('side'));
  if(protectedRegions.length)assert.ok(ids.includes('certificate'));
  assert.ok(!ids.includes('other-watch')&&!ids.includes('style'));
 }
});

test('legacy plans may recover a documented accessory only from an unambiguous campaign',()=>{
 const photos=['watch','bag','paper','poster','second-watch'].map(sha256=>({sha256}));
 const roles=[
  {referenceId:'watch',role:'subject',productGroup:1,summary:'black dial watch'},
  {referenceId:'bag',role:'mixed',summary:'brown shopping bag on the sales sheet'},
  {referenceId:'paper',role:'subject',summary:'보증서 정면'},
  {referenceId:'poster',role:'style',summary:'shopping bag style'},
  {referenceId:'second-watch',role:'subject',productGroup:2,summary:'different watch'}
 ];
 const pick=(count,position)=>productEditDescriptors({subjectType:'physical-product',batchDirection:{position,count:4,referenceIds:['watch'],referenceRoles:roles.slice(0,count)}},photos.slice(0,count)).map(p=>p.sha256);
 assert.deepEqual(pick(4,1),['watch']);
 assert.deepEqual(pick(4,4),['watch','bag','paper']);
 assert.deepEqual(pick(5,4),['watch']);
 const closing={position:4,count:4,referenceIds:['bag'],referenceRoles:roles.slice(0,4)};
 assert.deepEqual(productEditDescriptors({subjectType:'physical-product',batchDirection:closing},photos.slice(0,4)).map(p=>p.sha256),['watch','bag','paper']);
});
