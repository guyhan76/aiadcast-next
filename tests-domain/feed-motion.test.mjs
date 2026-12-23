import test from 'node:test';
import assert from 'node:assert/strict';
import {feedMotionField,feedMotionLayouts,feedMotionSubtitle,parseFeedMotionPlan,validFeedMotionPlan,feedMotionSources} from '../src/feed-motion-plan.ts';
import {feedLayoutFormat,shortformBackground,shortformMediaRect,shortformIssue,createShortformDraft} from '../src/shortform.ts';
import {normalizeVideoPromptRequest,videoPromptMessages} from '../server/video-prompt-assistant.mjs';

const jpeg='data:image/jpeg;base64,/9j/AAAA',id='12345678-1234-4234-8234-123456789abc';
const details='가볍고 촉촉한 수분 세럼\n히알루론산 함유\n끈적임 없는 산뜻한 사용감\n30ml · 29,000원\n실제 상품을 그대로 표현해주세요.';
const idea={shots:['광고 연출\n[PAGE:CD:P] 푸른 용기\n첫 장면','제형의 실제 움직임','동일한 상품의 마지막 장면'],audio:{musicMood:'Silent',narration:'히알루론산 함유',recommendVoice:false}};
test('one-page AI marker selects a single fixed page and exact supplied caption',()=>{
 const plan=parseFeedMotionPlan(idea,details,[jpeg],id);
 assert.equal(plan.layout,'feed-center-dark');assert.equal(plan.kind,'product');assert.equal(plan.subtitle,'히알루론산 함유');
 assert.ok(validFeedMotionPlan(plan));
 assert.ok(plan.shots.every(s=>!s.includes('[PAGE:')));
 assert.throws(()=>parseFeedMotionPlan({...idea,shots:['no layout','detail','closing']},details,[jpeg],id),/FEED_PLAN_INVALID/);
 assert.throws(()=>parseFeedMotionPlan({...idea,shots:['[PAGE:CL:P][PAGE:SD:S]','detail','closing']},details,[jpeg],id),/FEED_PLAN_INVALID/);
 assert.equal(parseFeedMotionPlan({...idea,shots:['[PAGE:SL:S] 서비스','detail','closing']},details,[jpeg],id).kind,'service');
 assert.equal(feedMotionSubtitle(details,'피부가 100% 개선됩니다.'),'가볍고 촉촉한 수분 세럼');
 assert.equal(feedMotionSubtitle('30ml · 29,000원 (2개 구매 시)','29,000원'),'30ml · 29,000원 (2개 구매 시)');
});
test('all four fixed page layouts are bounded and legacy layouts are unchanged',()=>{
 for(const layout of feedMotionLayouts){
  const rect=shortformMediaRect(layout,'4:5');
  assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=720&&rect.y+rect.height<=900);
  assert.throws(()=>shortformMediaRect(layout,'9:16'),/SHORTFORM_INVALID/);
  assert.equal(shortformBackground(layout),layout.endsWith('-dark')?'#11151d':'#faf8f4');
 }
 assert.deepEqual(shortformMediaRect('poster','4:5'),{x:40,y:166,width:640,height:422});
 assert.deepEqual(shortformMediaRect('editorial','9:16'),{x:336,y:0,width:384,height:1280});
 assert.equal(shortformBackground('immersive'),'#111318');
});
test('feed output contains actual motion only and retains 30 second original when possible',()=>{
 const video=(duration,name='clip')=>({id:name,name,kind:'video',file:new File(['x'],name+'.mp4',{type:'video/mp4'}),width:320,height:240,mediaDuration:duration,start:0,duration});
 const still={...video(4,'photo'),kind:'image'};
 assert.equal(feedMotionSources([video(29.966667)])[0].duration,719/24);
 const sources=feedMotionSources([still,...Array.from({length:7},(_,i)=>video(30,'video-'+i))],video(10,'generated'));
 assert.equal(sources.length,8);assert.equal(sources[0].name,'generated');
 assert.ok(sources.every(s=>s.kind==='video'&&s.duration>=1));
 assert.equal(Math.round(sources.reduce((n,s)=>n+s.duration,0)*24),1440);
 const draft={...createShortformDraft('4:5'),title:'세럼',layout:'feed-center-light',motion:'still',sources,cta:[]};
 assert.equal(shortformIssue(draft),undefined);
 assert.ok(shortformIssue({...draft,sources:[still]}));assert.ok(shortformIssue({...draft,motion:'zoom'}));
});
test('existing video assistant contract gains one-page layout planning only for its explicit mode',()=>{
 const brief={kind:'product',style:'product',ratio:'16:9',seconds:8,music:false,voice:false,field:feedMotionField,industry:'',title:'세럼',description:details,highlight:'Last reference is the fixed company logo.',caption:'',contact:'',musicStyle:'',voiceStyle:'',narration:''};
 const raw={kind:'video-prompt',requestId:id,targetLocale:'ko',planVersion:4,checkOpeningState:true,brief,references:[jpeg]};
 const one=videoPromptMessages(normalizeVideoPromptRequest(raw));
 assert.match(one[0].content,/ONE-PAGE MOTION MODE/);assert.match(one[0].content,/\[PAGE:CL:P\]/);
 assert.match(one[0].content,/logo.*never the moving subject/);
 assert.equal(JSON.parse(one[1].content[0].text).brief.description,details);
 assert.throws(()=>normalizeVideoPromptRequest({...raw,brief:{...brief,field:'화장품'}}),/INVALID_ASSISTANT_REQUEST/);
 const old=videoPromptMessages(normalizeVideoPromptRequest({...raw,brief:{...brief,seconds:10,field:'화장품'}}));
 assert.doesNotMatch(old[0].content,/ONE-PAGE MOTION MODE/);
});

import {canUseFeedFallback,defaultRecipe,feedRecipe,recipeFeedPlan} from '../src/feed-motion-fallback.ts';
import {matchMotionRecipe,motionGroups,motionRecipes,recipeShots} from '../src/motion-recipes.ts';
import {ctaLabel,feedCopy,splitPrice} from '../src/feed-motion-copy.ts';
import {seedancePayload} from '../server/seedance-video.mjs';
import {geminiFeedVideo} from '../server/gemini-omni-video.mjs';
import {videoDurationPrices} from '../server/video-duration-prices.mjs';

test('an 8 second motion costs two credits per second and is not sold without a price table',()=>{
 assert.equal(geminiFeedVideo.credits(videoDurationPrices()),16);
 assert.equal(geminiFeedVideo.credits({}),undefined);
});
test('full-page motion is allowed in 9:16 and 4:5 only and fills the page',()=>{
 for(const [format,height] of [['9:16',1280],['4:5',900]]){
  assert.equal(feedLayoutFormat('feed-full',format),true);
  assert.deepEqual(shortformMediaRect('feed-full',format),{x:0,y:0,width:720,height});
 }
 assert.equal(feedLayoutFormat('feed-full','1:1'),false);assert.equal(feedLayoutFormat('feed-side-dark','9:16'),false);
});
test('subjects pick their own motion without a prompt',()=>{
 for(const [title,id] of [['순살 갈비탕','steam-rise'],['LA갈비 세트','grill-sizzle'],['제니피끄 세럼','beauty-droplet'],['커브드 모니터','tech-sweep'],['원터치 팝업텐트','forest-wind'],['맥반석 후라이팬','kitchen-heat'],['초콜릿 파우더','latte-swirl'],['초코 케이크','golden-bake'],['드라이어 H501','air-flow'],['베이비젤 세제','clean-bubble'],['박달홍게 3kg','fresh-chill'],['제주 감귤','fruit-dew'],['벨트 코트','fabric-breeze'],['스타시 뮬','shoe-stride'],['라운드 선글라스','jewel-glint'],['필라테스 오픈','service-space'],['아이스 아메리카노','ice-splash'],['성심당 튀김소보로','golden-bake'],['휴대용 유모차','window-light']])
  assert.equal(matchMotionRecipe(title)?.id,id,title);
 // Everyday words must not be read as a subject by accident.
 for(const text of ['맛있게 드세요 볼펜','1회분 스틱','price list','라이온 인형','한국 전통 부채'])assert.equal(matchMotionRecipe(text),undefined,text);
 assert.equal(feedRecipe({title:'세럼',details:'물방울 금지'}),defaultRecipe);
 assert.equal(feedRecipe({title:'세럼',details:'',style:'cream-texture'}).id,'cream-texture');
 assert.equal(new Set(motionRecipes.map(r=>r.id)).size,motionRecipes.length);
 for(const r of motionRecipes){
  assert.ok(motionGroups.some(([g])=>g===r.group));
  const shots=recipeShots(r);assert.ok(shots.every(s=>s.length<=900));
  assert.match(shots[0],/rigid/);assert.match(shots[1],/Remove any advertising lettering/);
 }
});
test('a recipe plan is a valid vertical 8 second order that carries the supplied facts',()=>{
 const p=recipeFeedPlan({recipe:feedRecipe({title:'데일리 세럼',details}),details,references:[jpeg],requestId:id});
 assert.ok(validFeedMotionPlan(p));assert.equal(p.recipe,'beauty-droplet');
 const body={purpose:'feed-motion',brief:{kind:p.kind,style:'product',title:'데일리 세럼',description:details,emphasis:''},seconds:8,ratio:'9:16',shots:p.shots,promptMode:'auto',music:false,voice:false,musicStyle:'',voiceStyle:'',narration:'',references:p.references};
 assert.ok(geminiFeedVideo.accepts(body));
 const provider=seedancePayload(body,'fixture');
 assert.equal(provider.ratio,'9:16');assert.equal(provider.duration,8);assert.match(provider.content[0].text,/히알루론산/);
 assert.throws(()=>recipeFeedPlan({recipe:defaultRecipe,details,references:[],requestId:id}),/FEED_PLAN_INVALID/);
 for(const code of ['ASSISTANT_DISABLED','BUDGET_NOT_AVAILABLE','PROVIDER_NOT_CONFIGURED','PROVIDER_RATE_LIMITED','FEED_PLAN_INVALID','INVALID_VIDEO_PROMPT'])assert.equal(canUseFeedFallback(code),true);
 for(const code of ['AUTH_REQUIRED','SESSION_CHANGED','PROVIDER_UNCERTAIN','ASSISTANT_ALREADY_RUNNING','API_UNAVAILABLE','VIDEO_PROVIDER_BALANCE'])assert.equal(canUseFeedFallback(code),false);
});
test('screen copy uses only what the owner wrote and never cuts a price condition',()=>{
 const copy=feedCopy({title:' 데일리 세럼 ',details:details+'\n- 무료 배송'});
 assert.deepEqual(copy,{hook:'데일리 세럼',benefits:['가볍고 촉촉한 수분 세럼','히알루론산 함유','끈적임 없는 산뜻한 사용감'],price:'30ml · 29,000원',cta:'지금 구매하기'});
 assert.equal(feedCopy({title:'세럼',details,price:'2개 구매 시 39,800원'}).price,'2개 구매 시 39,800원');
 assert.deepEqual(splitPrice('2개 구매 시 39,800원'),{before:'2개 구매 시',main:'39,800원',after:''});
 assert.deepEqual(splitPrice('첫 방문 30% 할인 (12월까지)'),{before:'첫 방문',main:'30% 할인',after:'(12월까지)'});
 assert.deepEqual(splitPrice('상담 무료'),{before:'',main:'상담 무료',after:''});
 assert.equal(ctaLabel('auto',true),'예약·문의하기');assert.equal(ctaLabel('none',false),'');
 assert.deepEqual(feedCopy({title:'가',details:'이 문장은 스물네 글자를 훌쩍 넘어서 화면에 넣지 않는 설명입니다'}).benefits,[]);
});
