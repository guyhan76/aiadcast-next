import test from 'node:test';
import assert from 'node:assert/strict';
import {feedMotionField,feedMotionLayouts,feedMotionSubtitle,parseFeedMotionPlan,validFeedMotionPlan,feedMotionRatio,feedMotionSources} from '../src/feed-motion-plan.ts';
import {shortformBackground,shortformMediaRect,shortformIssue,createShortformDraft} from '../src/shortform.ts';
import {normalizeVideoPromptRequest,videoPromptMessages} from '../server/video-prompt-assistant.mjs';

const jpeg='data:image/jpeg;base64,/9j/AAAA',id='12345678-1234-4234-8234-123456789abc';
const details='가볍고 촉촉한 수분 세럼\n히알루론산 함유\n끈적임 없는 산뜻한 사용감\n30ml · 29,000원\n실제 상품을 그대로 표현해주세요.';
const idea={shots:['광고 연출\n[PAGE:CD:P] 푸른 용기\n첫 장면','제형의 실제 움직임','동일한 상품의 마지막 장면'],audio:{musicMood:'Silent',narration:'히알루론산 함유',recommendVoice:false}};
test('one-page AI marker selects a single fixed page and exact supplied caption',()=>{
 const plan=parseFeedMotionPlan(idea,details,[jpeg],id);
 assert.equal(plan.layout,'feed-center-dark');assert.equal(plan.kind,'product');assert.equal(plan.subtitle,'히알루론산 함유');
 assert.ok(validFeedMotionPlan(plan));assert.equal(feedMotionRatio(plan.layout),'16:9');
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

import {fallbackFeedPlan,canUseFeedFallback} from '../src/feed-motion-fallback.ts';
import {seedancePayload} from '../server/seedance-video.mjs';
import {imageRecipes} from '../src/image-skills.ts';

test('disabled AI planner still prepares an 8s Gemini cosmetic video with existing image recipes',()=>{
 const title='피부에 수분을 채우는 데일리 세럼';
 const details='가볍고 촉촉한 수분 세럼\n히알루론산 함유\n끈적임 없는 산뜻한 사용감\n30ml 29,000원\n첨부한 이미지의 촉촉함을 강조해주세요.';
 const p=fallbackFeedPlan({title,details,samples:[{width:900,height:1200,luminance:.7}],references:[jpeg],requestId:id});
 assert.ok(validFeedMotionPlan(p));assert.equal(p.planningMode,'local');assert.equal(p.layout,'feed-side-light');
 assert.equal(p.subtitle,'가볍고 촉촉한 수분 세럼');assert.deepEqual(p.references,[jpeg]);
 assert.equal(new Set(imageRecipes.map(r=>r.id)).size,180);
 for(const [shot,ids] of [[0,['studio-product','water-droplets']],[1,['macro','flowing-liquid','wet-glossy']],[2,['showcase','slow-motion']]])for(const skill of ids)assert.ok(p.shots[shot].includes(imageRecipes.find(r=>r.id===skill).instruction));
 const body={purpose:'feed-motion',brief:{kind:p.kind,style:'product',title,description:details,emphasis:''},seconds:8,ratio:feedMotionRatio(p.layout),shots:p.shots,promptMode:'auto',music:false,voice:false,musicStyle:'',voiceStyle:'',narration:'',references:p.references};
 const provider=seedancePayload(body,'fixture');
 assert.equal(provider.duration,8);assert.equal(provider.ratio,'9:16');assert.equal(provider.generate_audio,false);
 assert.match(provider.content[0].text,/29,000원/);assert.match(provider.content[0].text,/히알루론산/);assert.match(provider.content[0].text,/moisture/);
 assert.equal(provider.content.length,2);
});
test('fallback uses aspect ratio and palette, keeps general ads distinct, and respects water exclusion',()=>{
 const mk=(title,details,samples)=>fallbackFeedPlan({title,details,samples,references:[jpeg],requestId:id});
 const pc=mk('미니PC','컴퓨터 제품의 외관 유지',[{width:1200,height:800,luminance:.2}]);
 assert.equal(pc.layout,'feed-center-dark');assert.doesNotMatch(pc.shots.join(' '),/Water spray or dew|Flowing liquid motion/);
 const service=mk('상담 서비스','고객 상담 절차 소개',[{width:1200,height:800,luminance:.7}]);
 assert.equal(service.kind,'service');
 const noWater=mk('수분 세럼','물방울 금지',[{width:800,height:1200,luminance:.7}]);
 assert.doesNotMatch(noWater.shots.join(' '),/Water spray or dew|Flowing liquid motion|Wet glossy surface/);
 assert.throws(()=>fallbackFeedPlan({title:'세럼',details:'촉촉함',samples:[],references:[],requestId:id}),/FEED_PLAN_INVALID/);
 for(const code of ['ASSISTANT_DISABLED','BUDGET_NOT_AVAILABLE','PROVIDER_NOT_CONFIGURED','PROVIDER_RATE_LIMITED','FEED_PLAN_INVALID','INVALID_VIDEO_PROMPT'])assert.equal(canUseFeedFallback(code),true);
 for(const code of ['AUTH_REQUIRED','SESSION_CHANGED','PROVIDER_UNCERTAIN','ASSISTANT_ALREADY_RUNNING','API_UNAVAILABLE','VIDEO_PROVIDER_BALANCE'])assert.equal(canUseFeedFallback(code),false);
});
