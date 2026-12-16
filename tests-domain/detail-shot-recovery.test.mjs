import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {campaignPrefix,campaignShots} from '../src/detail-page/campaign.ts';
import {exhausted,rejectedShot,shotVariant} from '../src/detail-page/shot-recovery.ts';
import {reviewedPhoto} from '../server/detail-photo-review.mjs';

const direction={
  makeName:true,brand:'Demo',subject:'검은 초와이드 곡면 모니터',identity:'얇은 테두리와 중앙 스탠드',
  lighting:'동일한 어두운 스튜디오, 차가운 블루 키라이트',look:'performance',
  concept:{motif:'검은 스튜디오, 네온 반사',ideas:['넓게 쓰는 화면'],pick:0},
  shots:[
    {role:'cover',label:'넓은 시야',views:['p2'],scene:'정면 전체',art:{purpose:'opening',tone:'ink',edge:'top',skills:['low-angle']}},
    {role:'detail',label:'퀀텀닷 색감',views:['p3'],scene:'꽃 화면의 베젤과 밝은 배경을 함께 촬영',
      art:{purpose:'material',tone:'paper',edge:'top',skills:['macro','closeup','color-burst']}},
  ],
};

test('display recovery changes framing without discarding the colour sample or mutating the original plan',()=>{
  const [cover,detail]=campaignShots(direction);
  assert.match(cover.brief,/어두운 스튜디오/);
  assert.match(detail.brief,/밝은 배경/);
  assert.doesNotMatch(detail.brief,/어두운 스튜디오|검은 스튜디오|color-burst|macro/);
  const variants=[0,1,2].map(n=>shotVariant(direction,detail,n));
  assert.equal(new Set(variants.map(v=>v.brief)).size,3);
  assert.deepEqual(variants.map(v=>v.format),['1:1','16:9','16:9']);
  assert.deepEqual(variants.map(v=>v.views),[['p3','p2'],['p3','p2'],['p2','p3']]);
  assert.deepEqual(detail.views,['p3','p2']);
  assert.equal(exhausted(3),true);
  assert.throws(()=>shotVariant(direction,detail,3),/SHOT_VARIANTS_EXHAUSTED/);
  assert.equal(rejectedShot('SCENE_TIMEOUT'),false);
  assert.equal(rejectedShot('PROVIDER_UNCERTAIN'),false);
  assert.equal(rejectedShot('DETAIL_SHOT_REJECTED'),true);
  const real={...direction,makeName:false,sourceViews:[{id:'p3',surface:'front',visible:'곡면 패널'}]};
  const fixed=shotVariant(real,campaignShots(real)[1],2);
  assert.deepEqual(fixed.views,['p3']);
  assert.match(fixed.brief,/@source\[front\]/);
});

test('display photographer and reviewer share the adjusted brief, with no extra supplier draw',async()=>{
  const make=background=>sharp({create:{width:100,height:100,channels:3,background}}).png().toBuffer();
  const [source,draw]=await Promise.all(['black','white'].map(make));
  const plan=campaignShots(direction)[1];
  const prompts=[];
  for(const n of [0,1,2]){
    const {brief}=shotVariant(direction,plan,n);
    let calls=0;
    const result=await reviewedPhoto({
      async drawDetail({detailPrompt}){
        prompts.push(detailPrompt);
        return {bytes:draw,cost:{microUsd:100}};
      },
      async fetchImpl(_,init){
        const {messages}=JSON.parse(init.body);
        const value=JSON.parse(messages[1].content[0].text).brief;
        assert.ok(prompts.at(-1).includes(JSON.stringify({brief:value})));
        assert.match(value,/two connected bezel edges/);
        assert.doesNotMatch(value,/@retry|colour powder flying/);
        const review={attachments:'not_applicable',usage:'not_requested',verdict:++calls===1?'composition':'pass'};
        return Response.json({usage:{prompt_tokens:10,completion_tokens:10},choices:[{message:{content:JSON.stringify(review)}}]});
      },
    },{source:{bytes:source},request:{brief:campaignPrefix+brief}},Error);
    assert.equal(result.cost.draws,2);
    assert.equal(calls,2);
    assert.match(prompts.at(-1),/Adjust the camera distance/);
  }
  assert.equal(prompts.length,6);
  assert.match(prompts[2],/Pull back enough/);
  assert.match(prompts[4],/broad diffused key/);
});
