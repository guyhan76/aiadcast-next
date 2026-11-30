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
 assert.ok(validFeedMotionPlan(plan));assert.equal(feedMotionRatio(plan.layout),'4:3');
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
 const brief={kind:'product',style:'product',ratio:'4:3',seconds:10,music:false,voice:false,field:feedMotionField,industry:'',title:'세럼',description:details,highlight:'Last reference is the fixed company logo.',caption:'',contact:'',musicStyle:'',voiceStyle:'',narration:''};
 const raw={kind:'video-prompt',requestId:id,targetLocale:'ko',planVersion:4,checkOpeningState:true,brief,references:[jpeg]};
 const one=videoPromptMessages(normalizeVideoPromptRequest(raw));
 assert.match(one[0].content,/ONE-PAGE MOTION MODE/);assert.match(one[0].content,/\[PAGE:CL:P\]/);
 assert.match(one[0].content,/logo.*never the moving subject/);
 assert.equal(JSON.parse(one[1].content[0].text).brief.description,details);
 const old=videoPromptMessages(normalizeVideoPromptRequest({...raw,brief:{...brief,field:'화장품'}}));
 assert.doesNotMatch(old[0].content,/ONE-PAGE MOTION MODE/);
});
