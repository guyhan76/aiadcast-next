import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carouselCounts,carouselStyles,isCarouselCount,isCarouselPlanCount,isCarouselStyle,validStoryPlan} from '../src/story-carousel.ts';
import {carouselPlanningPayload,normalizeCarouselPlanning,carouselRequests,validCarouselBatch,withCarouselCopy} from '../server/story-carousel.mjs';
import {assistCopy,normalizeAssistantRequest} from '../server/text-assistant.mjs';
import {generationMatchKey} from '../src/generation-match.ts';
import {promptFor} from '../server/openai-image-adapter.mjs';

const plan=(count=4,style='editorial',last='cta')=>({version:2,style,
  continuity:'Same green bottle, exact label, cream background and dark type. No people.',
  cards:Array.from({length:count},(_,i)=>({scene:`Approved setting ${i+1} with the same labeled bottle.`,
    caption:i===count-1?(last==='cta'?'Explore the product.':'The product, in focus.'):`Question ${i+1}?`,
    body:i===0?'':`Supplied detail ${i+1}.`,purpose:i===0?'hook':i===count-1?last:'explain',
    layout:i===0||i===count-1?'immersive':'editorial',motion:i===0?'':'Light passes behind the intact product.'}))});
const legacy={continuity:'Same cafe and white cup.',cards:Array.from({length:4},(_,i)=>({scene:`Coffee moment ${i+1}.`,caption:`Coffee ${i+1}`}))};
const raw={kind:'carousel-plan',requestId:'reference-plan-123',targetLocale:'en',brief:'Introduce the actual green bottle. No people or efficacy claims.',count:4,style:'editorial'};
const response=proposal=>Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(proposal)}}],usage:{prompt_tokens:120,completion_tokens:100}});

test('v2 planning and paid carousel batches share every integer count from 2 to 10',()=>{
  assert.deepEqual(carouselCounts,[2,3,4,5,6,7,8,9,10]);
  for(let count=2;count<=10;count++){
    const approved=plan(count);
    assert.equal(isCarouselPlanCount(count),true);
    assert.equal(validStoryPlan(approved,count,'auto'),true);
    assert.equal(validStoryPlan(approved,count,'editorial'),true);
    assert.equal(validStoryPlan(approved,count,'story'),false);
    assert.equal(validCarouselBatch(approved,{output:{format:'4:5'}},count),true);
    assert.equal(isCarouselCount(count),true);
  }
  for(const count of [0,1,11,-2,2.5,'4',null,NaN,Infinity,[],{}])assert.equal(isCarouselPlanCount(count),false);
  assert.equal(validStoryPlan(legacy,4),true);
  assert.equal(validStoryPlan(legacy,4,'auto'),false);
  assert.equal(validCarouselBatch(plan(),{output:{format:'9:16'}},4),false);
});

test('richer plans require complete fields, readable copy, known layouts and ordered purposes',()=>{
  for(const style of carouselStyles){
    assert.equal(isCarouselStyle(style),true);
    assert.equal(validStoryPlan(plan(4,style)),style!=='auto');
  }
  for(const style of ['winter','',undefined,null,2,{},[]])assert.equal(isCarouselStyle(style),false);
  const invalid=[
    p=>{p.version=3;},p=>{delete p.style;},p=>{p.style='auto';},p=>{p.extra=true;},
    p=>{p.continuity=' ';},p=>{p.continuity='a'.repeat(321);},
    p=>{delete p.cards[1].body;},p=>{delete p.cards[1].motion;},p=>{p.cards[1].extra='ignored';},
    p=>{p.cards[1].caption='a'.repeat(61);},p=>{p.cards[1].caption=' ';},p=>{p.cards[1].scene='a'.repeat(361);},
    p=>{p.cards[1].body='a'.repeat(141);},p=>{p.cards[1].body=null;},p=>{p.cards[1].motion='a'.repeat(121);},
    p=>{p.cards[1].layout='split';},p=>{p.cards[1].purpose='hook';},p=>{p.cards[1].purpose='cta';},
    p=>{p.cards[0].purpose='scene';},p=>{p.cards[3].purpose='benefit';},
    p=>{p.cards[1].scene=' '+p.cards[0].scene+' ';},p=>{p.cards=[];}
  ];
  for(const mutate of invalid){const broken=plan();mutate(broken);assert.equal(validStoryPlan(broken),false);}
  const closing=plan(2,'story','closing');closing.cards[1].body='';closing.cards[1].motion='';
  assert.equal(validStoryPlan(closing,2,'story'),true);
  assert.equal(validStoryPlan({...legacy,style:'story'}),false);
});

test('request normalization preserves legacy fingerprints and only opts into v2 when style is present',()=>{
  const old={kind:'carousel-plan',requestId:'legacy-normalized',targetLocale:'en',brief:'One actual cup.'};
  assert.equal(JSON.stringify(normalizeCarouselPlanning(old)),JSON.stringify(old));
  const oldCount={...old,count:6};
  assert.equal(JSON.stringify(normalizeCarouselPlanning(oldCount)),JSON.stringify(oldCount));
  for(const count of [3,5,7,9]){
    const odd={...old,count};
    assert.equal(JSON.stringify(normalizeAssistantRequest(odd)),JSON.stringify(odd));
  }
  for(const style of carouselStyles){
    const normalized=normalizeAssistantRequest({...old,count:3,style});
    assert.equal(normalized.style,style);assert.equal(normalized.count,3);
    assert.deepEqual(normalizeAssistantRequest(normalized),normalized);
  }
  for(const style of ['winter',null,4,{},[]])assert.throws(()=>normalizeAssistantRequest({...old,style}),/INVALID_ASSISTANT_REQUEST/);
  for(const count of [1,11,2.5,'3',null])assert.throws(()=>normalizeAssistantRequest({...old,style:'auto',count}),/INVALID_ASSISTANT_REQUEST/);
  assert.throws(()=>normalizeAssistantRequest({...raw,brief:'x'.repeat(3201)}),/INVALID_ASSISTANT_REQUEST/);
  assert.throws(()=>normalizeAssistantRequest({...raw,photo:'https://example.test/product.jpg'}),/INVALID_ASSISTANT_REQUEST/);
});

test('v2 schemas and prompts apply reference composition without borrowing claims or overriding restrictions',()=>{
  for(const style of carouselStyles)for(const count of [2,3,6,9,10]){
    const payload=carouselPlanningPayload({...raw,style,count});
    const schema=payload.response_format.json_schema.schema;
    assert.equal(payload.response_format.json_schema.name,'story_carousel_v2');
    assert.equal(payload.response_format.json_schema.strict,true);
    assert.equal(schema.additionalProperties,false);
    assert.deepEqual(schema.required,['version','style','continuity','cards']);
    assert.deepEqual(schema.properties.style.enum,style==='auto'?carouselStyles.slice(1):[style]);
    assert.equal(schema.properties.cards.minItems,count);assert.equal(schema.properties.cards.maxItems,count);
    const card=schema.properties.cards.items;
    assert.equal(card.additionalProperties,false);
    assert.deepEqual(card.required,['scene','caption','body','purpose','layout','motion']);
    assert.equal(card.properties.caption.maxLength,60);assert.equal(card.properties.body.maxLength,140);
    assert.ok(payload.max_completion_tokens<=5200);
    const instruction=payload.messages[0].content;
    for(const phrase of ['Honor every customer restriction','Last purpose must be cta','closing when the customer prohibits',
      'Never copy reference brands, slogans, prices','medical before/after results, doctor qualifications',
      'not evidence of actual efficacy, ingredients or manufacturing','not a requirement to freeze the setting',
      'Motion is an optional concise intended action','do not count them as separate output cards',
      'instructional prompt overlays and AI provider names'])assert.ok(instruction.includes(phrase),phrase);
    assert.deepEqual(JSON.parse(payload.messages[1].content[0].text),{language:'en',count,style,brief:raw.brief});
  }
  const old=carouselPlanningPayload({...raw,style:undefined});
  assert.equal(old.response_format.json_schema.name,'story_carousel');
  assert.deepEqual(old.response_format.json_schema.schema.required,['continuity','cards']);
});

test('provider replies must match requested version, count and selected style',async()=>{
  for(const count of [2,3,6,9,10]){
    const approved=plan(count,'seasonal'),input={...raw,count,style:'auto',photo:'data:image/jpeg;base64,/9j/AAAA'};
    const result=await assistCopy({request:input,apiKey:'test',fetchImpl:async(_url,init)=>{
      const payload=JSON.parse(init.body);
      assert.equal(payload.messages[1].content[1].image_url.url,input.photo);
      return response(approved);
    }});
    assert.deepEqual(result.plan,approved);
  }
  const run=(request,proposal)=>assistCopy({request,apiKey:'test',fetchImpl:async()=>response(proposal)});
  const invalid=error=>error.code==='PROVIDER_INVALID_RESPONSE';
  await assert.rejects(run(raw,legacy),invalid);
  await assert.rejects(run(raw,plan(4,'seasonal')),invalid);
  await assert.rejects(run(raw,plan(6)),invalid);
  await assert.rejects(run({...raw,style:undefined},plan()),invalid);
  assert.deepEqual((await run({...raw,style:undefined},legacy)).plan,legacy);
});

test('approved v2 headline, body, layout and closing reach the actual image prompt without changing customer fingerprints',()=>{
  const source={sha256:'a'.repeat(64),purpose:'subject'},references=[{sha256:'b'.repeat(64),purpose:'style'}];
  const request={mode:'creative',subjectType:'physical-product',productProfile:{category:'beauty'},productName:'Actual bottle',
    source,references,output:{format:'4:5',locale:'en',compositionKey:'approved'},copy:{title:'Original',description:'Original'},
    creativeDirection:{visual:{id:'auto'},copyMode:'ai',ctaPolicy:'omit',direction:{id:'brand'},additionalInstructions:'No people, no medical claims.'}};
  const approved=plan(),slots=carouselRequests(request,approved);
  for(const [i,slot] of slots.entries()){
    const card=approved.cards[i],rendered=withCarouselCopy(slot),prompt=promptFor(slot);
    assert.equal(generationMatchKey(slot),generationMatchKey(request));
    assert.deepEqual(slot.source,source);assert.deepEqual(slot.references,references);
    assert.equal(slot.batchDirection.layout,card.layout);assert.equal(slot.batchDirection.motion,card.motion);
    assert.equal(rendered.copy.title,card.caption);assert.equal(rendered.copy.description,card.body);
    assert.equal(rendered.creativeDirection.copyMode,'manual');
    assert.equal(rendered.creativeDirection.ctaPolicy,i===slots.length-1?'customer-requested':'omit');
    assert.equal(rendered.creativeDirection.direction.callToAction,i===slots.length-1?card.caption:'');
    assert.ok(prompt.includes(JSON.stringify(card.caption)));
    assert.ok(prompt.includes(JSON.stringify(card.body)));
    assert.ok(prompt.includes('No people, no medical claims.'));
    assert.ok(!prompt.includes(JSON.stringify(approved.cards[(i+1)%slots.length].caption)));
    assert.ok(slot.batchDirection.direction.includes('Motion describes the intended action or pose only; deliver a still image.'));
    if(card.layout==='editorial')assert.ok(slot.batchDirection.direction.includes('a spacious text column beside one large visual region'));
  }
  const closing=carouselRequests(request,plan(4,'expert','closing')).at(-1);
  assert.equal(withCarouselCopy(closing).creativeDirection.ctaPolicy,'omit');
  assert.equal(withCarouselCopy(closing).creativeDirection.direction.callToAction,'');
  assert.deepEqual(request.copy,{title:'Original',description:'Original'});
});
