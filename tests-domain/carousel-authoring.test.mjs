import test from 'node:test';
import assert from 'node:assert/strict';
import {keepAuthoredLines,promptCardCount} from '../src/carousel-authoring.ts';
import {newProject,importProject} from '../src/model.ts';
import {withCreative} from '../src/creative.ts';
import {carouselPlanningBrief} from '../src/carousel-brief.ts';

test('auto drafts have no manual text; custom text survives project restoration',async()=>{
 const original=newProject();assert.equal(carouselPlanningBrief(original).authorPrompt,undefined);
 const custom=withCreative({...original,storyCarousel:true},{carouselPrompt:'TV를 주인공으로 연출'});
 assert.equal(carouselPlanningBrief(await importProject(custom)).authorPrompt,'TV를 주인공으로 연출');
 assert.equal(carouselPlanningBrief(withCreative(custom,{carouselPrompt:undefined})).authorPrompt,undefined);
});
test('user-written card numbers, quote and approved copy stay consistent',()=>{
 const prompt='1장 — 관심 끌기\n제목: 우리 집에 영화관을\n2장 — 화질\n장면: 바다의 물방울\n3장 — 문의\n본문: 1대 1,650,000원';
 assert.equal(promptCardCount(prompt,''),3);
 const cards=[1,2,3].map(n=>({caption:'초안 '+n,scene:'장면 '+n,body:'',actionType:'still'}));
 const plan=keepAuthoredLines({cards},prompt);
 assert.equal(plan.cards[0].caption,'우리 집에 영화관을');
 assert.equal(plan.cards[1].scene,'바다의 물방울');
 assert.equal(plan.cards[1].actionType,undefined);
 assert.equal(plan.cards[2].body,'1대 1,650,000원');
 assert.equal(cards[1].scene,'장면 2');
 assert.equal(promptCardCount('4장으로 만들어주세요',''),4);
 assert.throws(()=>promptCardCount('2장으로 만들어주세요\n3장 — 문의',''),/INVALID_IMAGE_COUNT/);
 assert.throws(()=>promptCardCount('1장 — 소개\n제목: '+'제'.repeat(61),''),/CAROUSEL_PROMPT_LINE_TOO_LONG/);
});
