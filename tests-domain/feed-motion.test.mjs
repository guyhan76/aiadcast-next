import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {createShortformDraft,shortformIssue,shortformSceneHighlights,shortformPublishingText} from '../src/shortform.ts';
import {feedMotionKey,feedRenderDraft,currentFeedMotionPlan,validFeedMotionPlan,localFeedMotionPlan} from '../src/feed-motion-plan.ts';
import {normalizeAssistantRequest,assistCopy,assistantMaxHoldMicros} from '../server/text-assistant.mjs';
const image='data:image/jpeg;base64,'+(await sharp({create:{width:16,height:16,channels:3,background:'#b4d8dd'}}).jpeg().toBuffer()).toString('base64');
const points=['수분 보습 케어','산뜻한 사용감','제품 용량 50mL','구매 혜택 안내','공식몰에서 확인'];
const input=()=>({kind:'feed-motion-plan',requestId:'motion-fixture-123',targetLocale:'ko',feedKind:'product',title:'데일리 보습 크림',points,request:'차분한 분위기',hasLogo:true,sources:[{kind:'image',width:320,height:240,previews:[image]},{kind:'video',width:320,height:240,mediaDuration:4,previews:[image,image]}]});
const plan=()=>({layout:'poster',scenes:[{sourceIndex:1,motion:'still',seconds:3,points:[1,3]},{sourceIndex:0,motion:'zoom',seconds:5,points:[0,2,4]}]});
const draft=()=>({...createShortformDraft('4:5'),feedKind:'product',title:'데일리 보습 크림',highlights:points.join('\n'),logo:{id:'logo-1',name:'logo.png',dataUrl:'data:image/png;base64,AA=='},cta:[{label:'안경 써보기',url:'https://example.com/try'},{label:'구매하기',url:'https://example.com/buy'}],sources:input().sources.map((source,i)=>({...source,id:'original-'+i,name:'media-'+i,file:new File(['fixture'],'fixture'),duration:4,start:0}))});
test('every source and user point is represented exactly once and video motion stays intact',()=>{
 const value=plan(),sources=input().sources;
 assert.equal(validFeedMotionPlan(value,sources,5),true);
 for(const changed of [
  {...value,layout:['poster']},
  {...value,scenes:[value.scenes[0],{...value.scenes[1],sourceIndex:1}]},
  {...value,scenes:[{...value.scenes[0],motion:'zoom'},value.scenes[1]]},
  {...value,scenes:[{...value.scenes[0],seconds:4.1},value.scenes[1]]},
  {...value,scenes:[{...value.scenes[0],points:[1]},value.scenes[1]]},
  {...value,scenes:[{...value.scenes[0],points:[1,3,4]},value.scenes[1]]},
 ])assert.equal(validFeedMotionPlan(changed,sources,5),false);
});
test('existing assistant dispatch sends bounded visual inputs, returns structured plan and preserves budget accounting',async()=>{
 const raw={...input(),apiKey:'not accepted',url:'https://private.example/secret',buttonLabels:['legacy-button-fixture']};
 const normalized=normalizeAssistantRequest(raw);
 assert.equal(normalized.apiKey,undefined);assert.equal(normalized.url,undefined);assert.equal(normalized.buttonLabels,undefined);
 assert.equal(assistantMaxHoldMicros(normalized),70000);
 let calls=0;
 const result=await assistCopy({request:normalized,apiKey:'fixture-key',fetchImpl:async(url,options)=>{
   calls++;const body=JSON.parse(options.body);
   assert.equal(body.store,false);assert.equal(body.response_format.json_schema.strict,true);
   assert.equal(body.messages[1].content.filter(c=>c.type==='image_url').length,3);
   assert.equal(JSON.stringify(body).includes('private.example'),false);assert.equal(JSON.stringify(body).includes('legacy-button-fixture'),false);
   return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(plan())}}],usage:{prompt_tokens:1000,completion_tokens:100}});
 }});
 assert.equal(calls,1);assert.deepEqual(result.plan,plan());assert.equal(result.cost.microUsd,1200);
 const invalid={...input(),sources:[{...input().sources[0],previews:['https://private.example/image']}]};
 assert.throws(()=>normalizeAssistantRequest(invalid),/INVALID_ASSISTANT_REQUEST/);
});
test('approved plan preserves sources and copy but excludes legacy CTA buttons and URLs',()=>{
 const original=draft(),saved={...original,feedPlan:{key:feedMotionKey(original),plan:plan(),origin:'ai'}};
 const rendered=feedRenderDraft(saved);
 assert.equal(rendered.format,'4:5');assert.equal(rendered.sources[0].file,original.sources[1].file);
 assert.deepEqual(rendered.sources.map(s=>s.motion),['still','zoom']);
 assert.deepEqual(rendered.sources.map(s=>s.duration),[3,5]);assert.equal(rendered.cta.length,0);
 assert.equal(rendered.logo,original.logo);assert.equal(rendered.highlights,original.highlights);
 assert.equal(shortformSceneHighlights(rendered,0),points[1]+'\n'+points[3]);
 assert.equal(shortformSceneHighlights(rendered,1),[points[0],points[2],points[4]].join('\n'));
 assert.equal(shortformIssue(rendered),undefined);
 assert.equal(shortformPublishingText(saved),[original.title,original.highlights].join('\n\n'));
 assert.equal(shortformIssue({...saved,cta:[{label:'',url:'invalid legacy URL'}]}),undefined);
 assert.equal(currentFeedMotionPlan({...saved,title:'다른 제목'}),undefined);
 const graphic={...original,feedCtaStyle:'graphic'};
 assert.deepEqual(feedRenderDraft({...graphic,feedPlan:{key:feedMotionKey(graphic),plan:plan(),origin:'ai'}}).cta,[]);
 assert.equal(feedMotionKey({...original,cta:[]}),feedMotionKey(original));
 assert.equal(original.cta.length,2);
 assert.equal(validFeedMotionPlan(localFeedMotionPlan(original),original.sources,5),true);
 assert.equal(original.sources[0].id,'original-0');
});
test('five separated points are valid only for feed motion and original shortform remains unchanged',()=>{
 const value=draft();assert.equal(shortformIssue(value),undefined);
 assert.match(shortformIssue({...value,feedKind:undefined}),/최대 세 줄/);
 assert.match(shortformIssue({...value,highlights:[...points,'추가'].join('\n')}),/핵심 포인트/);
});
