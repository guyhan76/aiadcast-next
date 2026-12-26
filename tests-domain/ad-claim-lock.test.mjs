import test from 'node:test';
import assert from 'node:assert/strict';
import {newProject} from '../src/model.ts';
import {withCategory} from '../src/product.ts';
import {productCategories,industryDirections} from '../src/industry.ts';
import {creativeCopy,withCreative} from '../src/creative.ts';
import {prepareCampaign} from '../src/consumer-campaign.ts';
import {buildGenerationRequest} from '../src/generation.ts';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {OpenAIImageAdapter} from '../server/openai-image-adapter.mjs';
import {claimLockPrompt,suppliedStatements} from '../server/ad-claim-lock.mjs';

const draft=(category='boxes',patch={})=>{
 const p=withCreative(withCategory(newProject(),category),{copyMode:'ai',...patch});
 p.generation.mode='creative';p.productName='3호 박스';
 p.product={name:'box.png',data:'data:image/png;base64,fixture',width:300,height:200,sha256:'a'.repeat(64)};
 return p;
};
const requestFor=p=>normalizeGenerationRequest(buildGenerationRequest(prepareCampaign(p)));

test('an empty description never becomes a stock advertising line, in any category, purpose or language',()=>{
 for(const [category] of productCategories)for(const directionId of ['brand','offer','trust'])for(const locale of ['ko','en']){
  const p=draft(category,{directionId});p.locale=locale;p.productProfile.material='';
  const copy=creativeCopy(p);
  assert.equal(copy.title,'3호 박스');assert.equal(copy.description,'',`${category} ${directionId} ${locale}`);
 }
});
test('a requested call to action still prints without a description',()=>{
 const p=draft('beauty',{note:'문의하기 문구를 추가해주세요'});p.productProfile.material='';
 assert.equal(creativeCopy(p).description,'문의하기');
});
test('missing descriptions forbid supporting claims while supplied ones are limited to what was written',()=>{
 const empty=draft();empty.productProfile.material='';
 const bare=claimLockPrompt(requestFor(empty));
 assert.match(bare,/NO DESCRIPTION WAS SUPPLIED for this product/);assert.match(bare,/at most ONE short headline/);assert.match(bare,/NO icon row/);
 const full=draft();full.productProfile.material='B골 크라프트 재질, 튼튼한 내구성, 뛰어난 내습성, 당일 배송';
 const described=claimLockPrompt(requestFor(full));
 assert.doesNotMatch(described,/NO DESCRIPTION/);assert.match(described,/must restate one item/);assert.ok(described.includes('뛰어난 내습성'));
});
test('a short label gets no feature rows and its internal field name is never a printed label',()=>{
 const p=draft('electronics');p.productProfile.material='미니PC';const request=requestFor(p),lock=claimLockPrompt(request);
 assert.deepEqual(suppliedStatements(request),['미니PC']);
 assert.match(lock,/ONLY A SHORT LABEL/);assert.match(lock,/NO icon row/);assert.match(lock,/"소재".*internal field names/);
});
test('stock lines from an older draft do not count as a description and are named as unprintable',()=>{
 const p=draft('other');p.productProfile.material='';
 const request=requestFor(p),line=industryDirections('other')[0].description;
 request.copy={...request.copy,description:line};
 assert.deepEqual(suppliedStatements(request),[]);
 assert.ok(claimLockPrompt(request).includes(JSON.stringify([line])));
 request.copy.description='A distinctive everyday presence. Get in touch.';assert.deepEqual(suppliedStatements(request),[]);
});
test('manual copy keeps the customer title and adds no line of its own',()=>{
 const p=draft();p.productProfile.material='';p.campaign.creative.copyMode='manual';p.copy.ko={...p.copy.ko,title:'배송의 시작',description:''};
 const lock=claimLockPrompt(requestFor(p));
 assert.match(lock,/Print the supplied title and description as written/);assert.doesNotMatch(lock,/ONE short headline/);
});
test('the outgoing image request carries the lock',async()=>{
 const p=draft();p.productProfile.material='';let sent='';
 const adapter=new OpenAIImageAdapter({apiKey:'fixture',fetchImpl:async(_url,options)=>{sent=options.body.get('prompt');return {ok:false,status:400,body:{cancel:async()=>{}}};}});
 await assert.rejects(adapter.generate({request:requestFor(p),source:{bytes:Buffer.from('mock'),mime:'image/png'},attemptId:'claim-lock'}));
 assert.match(sent,/NO DESCRIPTION WAS SUPPLIED/);
});
test('short but distinct customer facts stay printable and the uncut description is the only source',()=>{
 const facts=draft();facts.productProfile.material='당일 배송, 무료 반품, 2년 보증';
 assert.match(claimLockPrompt(requestFor(facts)),/complete list of facts/);
 const long=draft();long.productProfile.material='튼튼한 크라프트 박스입니다. '.repeat(12)+'당일 배송(제주 제외)';
 assert.deepEqual(suppliedStatements(requestFor(long)),[long.productProfile.material]);
});
test('a line the customer wrote is kept even when it matches a stock example',()=>{
 const p=draft('other');p.productProfile.material='일상에 더하는 새로운 가치';const request=requestFor(p);
 assert.deepEqual(suppliedStatements(request),['일상에 더하는 새로운 가치']);assert.doesNotMatch(claimLockPrompt(request),/stock examples/);
});
