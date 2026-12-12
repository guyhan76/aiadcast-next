import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCarouselRewrite,reviewCarouselRewrite,carouselRewritePayload,rewriteFacts} from '../server/carousel-rewrite.mjs';
import {assistCopy,normalizeAssistantRequest} from '../server/text-assistant.mjs';
import {carouselActionPreset,carouselActionSelection,carouselChannelMissing} from '../src/carousel-action-presets.ts';

const base={requestId:'rewrite-12345',targetLocale:'ko',cards:[
  {caption:'오전 10시면 사라지는 소금빵',body:'버터 소금빵 1개 3,200원'},
  {caption:'겉은 바삭, 속은 버터가 촉촉',body:'프랑스산 버터를 아낌없이 넣고 매일 아침 8시에 첫 판을 구워요'},
  {caption:'카카오톡으로 단체 주문 문의하기',body:''}],
  brief:{product:'버터 소금빵',introduction:'망원동 빵집 솔빵. 매일 아침 8시 첫 판, 1개 3,200원',emphasis:'프랑스산 버터'},
  business:{company:'솔빵',contact:'02-123-4567'}};

test('rewrite requests are bounded and only accept known actions',()=>{
  assert.equal(normalizeCarouselRewrite({...base,action:'shorten'}).cards.length,3);
  assert.throws(()=>normalizeCarouselRewrite({...base,action:'translate'}),/INVALID/);
  assert.throws(()=>normalizeCarouselRewrite({...base,action:'closing'}),/INVALID/);
  assert.throws(()=>normalizeCarouselRewrite({...base,action:'shorten',locked:[0,1,2]}),/INVALID/);
  assert.throws(()=>normalizeCarouselRewrite({...base,action:'shorten',cards:[base.cards[0]]}),/INVALID/);
  assert.equal(normalizeAssistantRequest({...base,kind:'carousel-rewrite',action:'closing',closingGoal:'visit'}).closingGoal,'visit');
});

test('shorten keeps locked cards and any card whose facts would change',()=>{
  const request=normalizeCarouselRewrite({...base,action:'shorten',locked:[1]});
  const result=reviewCarouselRewrite(request,{cards:[
    {caption:'10시면 사라지는 소금빵',body:'소금빵 1개 2,900원'},
    {caption:'바삭 촉촉',body:'버터 듬뿍'},
    {caption:'카톡으로 단체 주문 문의',body:''}]});
  assert.equal(result.cards[0].changed,false,'price changed, original kept');
  assert.equal(result.cards[0].caption,base.cards[0].caption);
  assert.equal(result.cards[1].changed,false,'locked card untouched');
  assert.equal(result.cards[2].changed,true);
  assert.equal(reviewCarouselRewrite(request,{cards:base.cards}),null,'no change is not a result');
});

test('shorten never accepts longer copy or a dropped time',()=>{
  const request=normalizeCarouselRewrite({...base,action:'shorten'});
  const result=reviewCarouselRewrite(request,{cards:[
    {caption:'오전 10시면 사라지는 소금빵, 꼭 드셔 보세요',body:'버터 소금빵 1개 3,200원'},
    {caption:'겉바속촉',body:'프랑스산 버터로 매일 굽는 첫 판'},
    {caption:'단체 주문 문의',body:''}]});
  assert.equal(result.cards[0].changed,false);
  assert.equal(result.cards[1].changed,false,'8시 removed');
  assert.equal(result.cards[2].changed,true);
});

test('hook options drop invented numbers and duplicates',()=>{
  const request=normalizeCarouselRewrite({...base,action:'hook'});
  const result=reviewCarouselRewrite(request,{options:[
    {caption:'망원동 아침 8시, 버터 냄새의 정체',angle:'궁금하게 만들기'},
    {caption:'오늘만 50% 할인 소금빵',angle:'가격 앞세우기'},
    {caption:'오전 10시면 사라지는 소금빵',angle:'지금 문구'}]});
  assert.deepEqual(result.options.map(o=>o.caption),['망원동 아침 8시, 버터 냄새의 정체']);
  assert.equal(reviewCarouselRewrite(request,{options:[{caption:'1+1 이벤트',angle:'x'}]}),null);
});

test('closing rewrite cannot invent a phone number or address',()=>{
  const request=normalizeCarouselRewrite({...base,action:'closing',closingGoal:'inquiry',closingAction:'전화로 편하게 문의하기'});
  assert.deepEqual(reviewCarouselRewrite(request,{caption:'전화로 편하게 문의하기',body:'02-123-4567'}),{caption:'전화로 편하게 문의하기',body:'02-123-4567'});
  assert.equal(reviewCarouselRewrite(request,{caption:'전화로 문의하기',body:'010-9999-0000'}),null);
  assert.equal(reviewCarouselRewrite(request,{caption:'방문하기',body:'www.solbread.kr'}),null);
  assert.ok(rewriteFacts('3,200 원').has('3,200원'));
});

test('payload carries strict schema and customer data only as user content',()=>{
  const payload=carouselRewritePayload(normalizeCarouselRewrite({...base,action:'hook'}));
  assert.equal(payload.response_format.json_schema.strict,true);
  assert.equal(payload.messages[0].role,'developer');
  assert.ok(payload.messages[1].content.includes('솔빵'));
  assert.ok(!payload.messages[0].content.includes('솔빵'));
});

test('assistant returns reviewed rewrite with a cost and rejects unusable output',async()=>{
  const reply=content=>async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}],usage:{prompt_tokens:900,completion_tokens:120}}),{status:200});
  const ok=await assistCopy({request:{...base,kind:'carousel-rewrite',action:'hook'},apiKey:'k',fetchImpl:reply({options:[{caption:'망원동 아침 8시, 버터 냄새의 정체',angle:'궁금하게'},{caption:'3,200원에 만나는 프랑스 버터',angle:'가격'},{caption:'자주 품절되는 동네 소금빵',angle:'입소문'}]})});
  assert.equal(ok.result.options.length,3);
  assert.ok(ok.cost.microUsd>0);
  await assert.rejects(assistCopy({request:{...base,kind:'carousel-rewrite',action:'hook'},apiKey:'k',fetchImpl:reply({options:[{caption:'오늘만 50% 할인',angle:'x'},{caption:'99% 만족',angle:'y'},{caption:'1+1',angle:'z'}]})}),e=>e.code==='PROVIDER_INVALID_RESPONSE'&&e.uncertain===false);
});

test('closing action presets fill text and detect missing contact routes',()=>{
  assert.equal(carouselActionPreset('inquiry','ko','kakao'),'카카오톡으로 편하게 문의하기');
  assert.deepEqual(carouselActionSelection('카카오톡으로 편하게 문의하기','ko'),{kind:'inquiry',channel:'kakao'});
  assert.deepEqual(carouselActionSelection('카카오톡으로 편하게 문의하기 (평일만)','ko'),{});
  const project={locale:'ko',copy:{ko:{title:'',description:'',company:'',contact:'',website:'https://pf.kakao.com/_abc'}},footer:{company:true,contact:true,email:true,website:false}};
  assert.equal(carouselChannelMissing(project,'phone'),'contact');
  assert.equal(carouselChannelMissing(project,'kakao'),'kakao','hidden website is not a route');
  assert.equal(carouselChannelMissing({...project,footer:undefined},'kakao'),null);
  assert.equal(carouselChannelMissing(project,'dm'),null);
});

test('a phone number stays whole and new contact routes are rejected',()=>{
  const shorten=normalizeCarouselRewrite({...base,action:'shorten',cards:[{caption:'솔빵 소금빵',body:'주문 문의 02-123-4567'},{caption:'겉바속촉',body:'프랑스산 버터'}]});
  const reordered=reviewCarouselRewrite(shorten,{cards:[{caption:'소금빵',body:'문의 02-4567-123'},{caption:'겉바속촉',body:'버터'}]});
  assert.equal(reordered.cards[0].changed,false);
  assert.equal(reordered.cards[1].changed,true);
  const channel=reviewCarouselRewrite(shorten,{cards:[{caption:'소금빵',body:'카톡 문의 02-123-4567'},{caption:'겉바속촉',body:'버터'}]});
  assert.equal(channel.cards[0].changed,false,'카카오톡 was never supplied');
  const hook=normalizeCarouselRewrite({...base,action:'hook'});
  assert.equal(reviewCarouselRewrite(hook,{options:[{caption:'네이버 예약하고 소금빵 받기',angle:'x'}]}),null);
  const book=normalizeCarouselRewrite({...base,action:'closing',closingGoal:'book',closingAction:'원하는 날짜로 예약하기'});
  assert.ok(reviewCarouselRewrite(book,{caption:'원하는 날짜로 예약하기',body:''}));
  assert.equal(reviewCarouselRewrite(book,{caption:'네이버로 예약하기',body:''}),null);
});
