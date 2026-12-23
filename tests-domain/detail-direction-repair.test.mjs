import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDetailPageRequest as normalize,runDetailPagePlan} from '../server/detail-page-planner.mjs';
import {campaignShots,campaignPrefix} from '../src/detail-page/campaign.ts';

const photo=(n,role)=>({role,id:'p'+n,src:'data:image/jpeg;base64,'+Buffer.from([255,216,255,n,42]).toString('base64')});
const sellerRequest='음악을 즐기는 즐거움을 표현해주세요.\n최고의 이미지스킬을 적용해서 만들어줘.';
const request=(count,generateName=false)=>({
  requestId:'direction_audio_01',category:'detail3/tech',sellerRequest,
  productName:generateName?'가상의 브랜드와 상품명을 지어주세요':'은색 헤드폰',
  checkOnly:true,photos:[photo(1,'original')],campaign:{count,studio:true,publication:true},
});
function music(count){
  const titles=['음악에 잠기는 저녁','이어패드의 결','귀를 감싸는 순간','책상 위의 은빛','밴드의 곡선',
    '양쪽의 연결부','창가의 휴식','손에 쥔 크기','옆에서 본 착용감','오늘의 플레이리스트'];
  return {category:'tech',subject:'은색 헤드폰',item:'Chorus',brand:'Auria',look:'daylight',lighting:'저녁 실내',
    makeName:false,referenceOnly:false,identity:'은색 밴드\n검은 패드',finish:'ice',
    sourceViews:[{id:'p1',surface:'front',visible:'은색 밴드\t 검은 패드'}],
    concept:{ideas:['퇴근 후 쉬는 시간','손에 닿는 결','공간과의 조화'],pick:0,motif:'창문에 반사되는 은빛',
      headline:'긴 하루를 마치고 방에 돌아와 좋아하는 음악을 다시 듣는 여유로운 저녁'},
    shots:titles.slice(0,count).map((label,i)=>({
      label,scene:'창가에서\n   '+label,benefit:label+' 살펴보기',views:['p1'],
      topic:['promise','texture','usage'][i]??'scene',role:i?'context':'cover',
      art:{tone:'paper',edge:'top',skills:['through-glass'],purpose:['experience','material','application','opening'][i]??'context'},
    }))};
}
function transport(answer){
  return {apiKey:'fixture',fetchImpl:async(_,init)=>Response.json({usage:{prompt_tokens:10,completion_tokens:10},
    choices:[{message:{content:JSON.stringify(answer(JSON.parse(init.body)))}}]})};
}
test('music brief survives redundant layout conflicts, extra whitespace and an overlong draft title in one provider call',async()=>{
  for(const n of [1,2,3,4,10])for(const suggest of [true,false]){
    const body=request(n,suggest);
    let calls=0,d;
    await assert.rejects(runDetailPagePlan(normalize(body),transport(q=>{
      ++calls;
      const schema=q.response_format.json_schema.schema.properties;
      assert.ok(schema.concept.properties.headline.maxLength<=30);
      assert.ok(schema.shots.items.properties.scene.maxLength<=160);
      assert.equal(schema.shots.items.properties.substitute.properties.benefit.minLength,undefined);
      assert.equal(q.response_format.json_schema.name,'detail_direction');
      return music(n);
    })),e=>{
      assert.equal(e.code,'AD_CHECK_DONE');
      assert.equal(e.costMicros,350);
      d=e.check.reference.direction;
      return true;
    });
    assert.equal(calls,1);
    assert.equal(d.shots.length,n);
    assert.equal(d.concept.headline,d.shots[0].label);
    assert.equal(d.shots[0].art.purpose,'opening');
    assert.equal(d.item,suggest?'Chorus':body.productName);
    assert.equal(d.identity,'은색 밴드 검은 패드');
    if(!suggest)assert.equal(d.sourceViews[0].visible,'은색 밴드 검은 패드');
    if(n>=3)assert.deepEqual(d.shots.slice(1,3).map(s=>s.role),['detail','use']);
    if(n>=4)assert.equal(d.shots[3].art.purpose,'context');
    for(const shot of campaignShots(d)){
      assert.ok(shot.brief.length+campaignPrefix.length<=600);
      assert.deepEqual(shot.views,['p1']);
    }
    const final=normalize({...body,checkOnly:false,photos:d.shots.map((_,i)=>photo(i+1,'scene')),campaign:{count:n,direction:d}});
    assert.deepEqual(final.campaign.direction,d);
  }
});
test('specific validation codes guide the one corrective pass without logging seller data',async t=>{
  const logs=[];
  t.mock.method(console,'warn',line=>logs.push(JSON.parse(line)));
  let calls=0;
  await assert.rejects(runDetailPagePlan(normalize(request(4)),transport(q=>{
    const invalid=music(4);
    if(++calls===1){
      invalid.shots[3].scene='민감한 판매자 정보'.repeat(21);
      return invalid;
    }
    const {correction}=JSON.parse(q.messages[1].content[0].text);
    assert.match(correction,/shot_4_scene_length.*160/);
    assert.doesNotMatch(correction,/민감한/);
    return music(4);
  })),e=>e.code==='AD_CHECK_DONE' && e.costMicros===700);
  assert.deepEqual(logs,[{event:'detail_direction_rejected',pass:1,reason:'shot_4_scene_length'}]);
  assert.equal(calls,2);
});
test('never repair invented photos, commands, invalid skills, duplicate layouts or unknown purposes into a sale',async()=>{
  for(const change of [
    d=>d.shots[3].views=['p2'],
    d=>d.shots[1].art.skills=['made-up'],
    d=>d.shots[2].scene=d.shots[1].scene,
    d=>d.shots[2].art.purpose='made-up',
    d=>d.concept.headline=sellerRequest,
    d=>d.shots[0].label='첨부 이미지로 만들어줘',
    d=>d.sourceViews[0].id='p8',
  ]){
    let calls=0;
    await assert.rejects(runDetailPagePlan(normalize(request(4)),transport(()=>{
      ++calls;const d=music(4);change(d);return d;
    })),e=>{
      assert.equal(e.code,'DETAIL_DIRECTION_FAILED');
      assert.equal(e.costMicros,700);
      assert.ok(['source','repeat','wording','layout'].includes(e.check.directionIssue));
      assert.deepEqual(e.check,{directionIssue:e.check.directionIssue,claims:[],reference:null});
      return true;
    });
    assert.equal(calls,2);
  }
});

test('only complete production instructions in additional notes are exempt from the copy warning',()=>{
  const body=request(4);
  const checked=normalize(body);
  assert.equal(checked.sellerRequest,sellerRequest);
  assert.deepEqual(checked.claims,[]);
  for(const extra of [
    {productName:'최고의 헤드폰'},
    {sourceDescription:'최고의 이미지스킬을 적용해서 만들어줘.'},
    {sellerRequest:sellerRequest+' 최고의 음질을 강조해줘.'},
    {sellerRequest:'“최고의 이미지스킬을 적용해서 만들어줘.”를 그대로 써줘.'},
    {sellerRequest:'최고의 이미지 스킬을 적용해서 업계 최고의 헤드폰이라고 적어줘.'},
  ])assert.ok(normalize({...body,...extra}).claims.some(c=>c.phrase==='최고의'));
});

test('a model number followed by a separate brand starting in G is not a weight claim',async()=>{
  for(const [item,valid] of [['Pulse 4',true],['Pulse 4g',false]]){
    await assert.rejects(runDetailPagePlan(normalize(request(4,true)),transport(()=>({...music(4),brand:'Groove',item}))),
      e=>valid?e.code==='AD_CHECK_DONE' && e.check.reference.direction.item===item:
        e.code==='DETAIL_DIRECTION_FAILED' && e.check.directionIssue==='name');
  }
});
