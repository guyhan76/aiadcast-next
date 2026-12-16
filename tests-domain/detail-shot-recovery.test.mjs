import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {campaignPrefix,campaignShots} from '../src/detail-page/campaign.ts';
import {exhausted,rejectedShot,shotVariant,replacement,shotQueue,keptPositions,validPositions} from '../src/detail-page/shot-recovery.ts';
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
  assert.equal(exhausted(3),false);
  assert.equal(exhausted(4),true);
  assert.throws(()=>shotVariant(direction,detail,4),/SHOT_VARIANTS_EXHAUSTED/);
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
  for(const n of [0,1,2,3]){
    const draws=n===0||n===3?2:1;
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
        const review={attachments:'not_applicable',usage:'not_requested',verdict:++calls<draws?'composition':'pass'};
        return Response.json({usage:{prompt_tokens:10,completion_tokens:10},choices:[{message:{content:JSON.stringify(review)}}]});
      },
    },{source:{bytes:source},request:{brief:campaignPrefix+brief}},Error);
    assert.equal(result.cost.draws,draws);
    assert.equal(calls,draws);
    if(draws===2)assert.match(prompts.at(-1),/Adjust the camera distance/);
  }
  assert.equal(prompts.length,6);
  assert.match(prompts[2],/Pull back enough/);
  assert.match(prompts[3],/broad diffused key/);
  assert.match(prompts[4],/different editorial setup/);
});

test('a rejected fourth frame does not block later ones or move their positions',()=>{
  const slots=Array.from({length:10},(_,i)=>i<3?{src:'pass'+i}:i===3?{failures:1}:{});
  assert.deepEqual(shotQueue(slots),[4,5,6,7,8,9,3]);
  slots[3].body={requestId:'continue-same'};
  assert.deepEqual(shotQueue(slots),[3,4,5,6,7,8,9]);
  slots[3]={failures:4};
  slots[5]={src:'later'};
  assert.deepEqual(shotQueue(slots),[4,6,7,8,9]);
  const positions=keptPositions(slots);
  assert.deepEqual(positions,[0,1,2,5]);
  assert.ok(validPositions(positions,4,10));
  for(const bad of [[0,1,2,2],[1,2,3,4],[0,1,2,10],[0,2,1,3]])assert.equal(validPositions(bad,4,10),false);
});

test('bezel alternative replaces the failed composition and keeps the real surface locked',async()=>{
  const shot={...direction.shots[1],label:'얇은 테두리',scene:'모서리 극접사',alternative:'오른쪽 상단 두 변과 창가를 함께 보여준다'};
  const d={...direction,makeName:false,shots:[direction.shots[0],shot],sourceViews:[{id:'p3',surface:'front',visible:'얇은 베젤'}]};
  const prompts=new Set();
  for(const n of [1,2,3]){
    const next=replacement(shot,d,n);
    const plan=shotVariant(d,campaignShots({...d,shots:[d.shots[0],next]})[1],n);
    assert.equal(plan.format,'16:9');
    assert.deepEqual(plan.views,['p3']);
    assert.match(plan.brief,/@source\[front\]/);
    assert.doesNotMatch(plan.brief,/모서리 극접사/);
    if(n===1)assert.ok(plan.brief.includes(shot.alternative));
    prompts.add(next.scene);
  }
  assert.equal(prompts.size,3);
  assert.equal(shot.scene,'모서리 극접사');
});

test('one AI pass supplies a distinct replacement, without publishing or inheriting unsafe backup claims',async()=>{
  const {planDirection}=await import('../server/detail-campaign.mjs');
  const {normalizeDetailPageRequest}=await import('../server/detail-page-planner.mjs');
  const request=normalizeDetailPageRequest({requestId:'dcscreen001',productName:'가상의 브랜드와 상품명을 지어주세요',
    category:'detail3/tech',campaign:{count:2,studio:true},checkOnly:true,
    photos:[{id:'p1',role:'original',src:'data:image/jpeg;base64,/9j/AA=='}]});
  const substitute={label:'자리 잡은 곡선',scene:'낮은 시점에서 창가를 향한 패널의 곡선을 담는다',benefit:'화면이 휘어지는 방향을 볼 수 있어요'};
  const make=async backup=>planDirection(request,async payload=>{
    assert.ok(payload.response_format.json_schema.schema.properties.shots.items.required.includes('substitute'));
    return JSON.stringify({...direction,category:'tech',referenceOnly:true,item:'Arc49 QD',concept:{...direction.concept,ideas:['폭','깊이','빛'],headline:'한눈에 들어오는 폭'},
      shots:direction.shots.map((s,i)=>({...s,benefit:'화면의 특징 '+i,views:['p1'],alternative:'새 시점 '+i,substitute:backup}))});
  });
  const plan=await make(substitute);
  assert.equal(plan.shots[0].substitute,undefined);
  assert.equal(plan.shots[1].alternative,'새 시점 1');
  const reserve=replacement(plan.shots[1],plan,3);
  assert.equal(reserve.label,substitute.label);
  assert.equal(reserve.benefit,substitute.benefit);
  assert.deepEqual(reserve.views,['p1']);
  for(const bad of [{...substitute,label:'세계 1위'},{...substitute,scene:direction.shots[0].scene},{...substitute,label:'<tag>'}]){
    assert.equal((await make(bad)).shots[1].substitute,undefined);
  }
});
