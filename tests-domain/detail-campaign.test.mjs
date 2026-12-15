import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {normalizeDetailPageRequest as normalize,runDetailPagePlan,createDetailPagePlanner} from '../server/detail-page-planner.mjs';
import {OpenAIImageAdapter,ProviderFailure} from '../server/openai-image-adapter.mjs';
import {guardedImageAdapter} from '../server/beta-server.mjs';
import {campaignPrefix,campaignShots} from '../src/detail-page/campaign.ts';
import {detailIntent} from '../src/detail-page/intent.ts';
import {renderDetailPage} from '../src/detail-page/render.ts';

// Synthetic transport fixtures. No live image or model quality claims.
const name='가상의 해외 명품 브랜드 상품명으로 만들어주세요.';
const note='첨부 이미지를 참고해서  만들어 주세요.';
const source=(i,role='original')=>({id:'p'+i,src:'data:image/jpeg;base64,'+Buffer.from([255,216,255,i,role.length]).toString('base64'),role});
const direction={category:'fashion',subject:'블랙 위빙백',makeName:true,referenceOnly:true,brand:'TEST MAISON',item:'리본 토트백',
  identity:'짧은 핸들 하나와 위쪽 양 끝에 연결된 어깨끈',lighting:'석재 배경, 금빛 오후',look:'atelier',
  shots:[{role:'cover',label:'정면',scene:'낮은 대좌',views:['p1','p3']},{role:'detail',label:'매듭',scene:'금빛 장식 접사',views:['p1']},
    {role:'use',label:'숄더',scene:'어깨에 걸친 측면',views:['p3','p1']}]};
const check=()=>({requestId:'dptest_check01',category:'detail3/living',campaign:{count:3,auto:true},productName:name,sourceDescription:note,checkOnly:true,
  photos:[source(1),{...source(2),text:true},source(3)]});
const finish=()=>({...check(),requestId:'dptest_finish01',category:'detail3/fashion',campaign:{count:3,direction},checkOnly:false,photos:[1,2,3].map(i=>source(i,'scene'))});
const copy={hook:'손에서 어깨로',captions:[{photoId:'p2',title:'금빛 매듭',line:'블랙 위로 매듭이 빛납니다.'},
  {photoId:'p3',title:'두 손이 필요할 때',line:'긴 끈을 어깨에 걸어 보세요.'}],close:'당신의 방식으로',action:'토트백 선택하기'};
const mock=response=>({apiKey:'fixture',fetchImpl:async(_,init)=>Response.json({usage:{prompt_tokens:10,completion_tokens:10},
  choices:[{message:{content:JSON.stringify(response(JSON.parse(init.body)))}}]})});
test('v3 first pass interprets terse seller requests and considers all product angles without documents',async()=>{
  assert.equal(createDetailPagePlanner('fixture').campaignVersion,3);
  for(const s of [name,'가상의 해외 명품 브랜드로','AI 추천','너가 정해'])assert.equal(detailIntent(s).suggestName,true);
  assert.equal(detailIntent('블랙 토트백','사진 기반으로 알아서').referenceOnly,true);
  let body;
  await assert.rejects(runDetailPagePlan(normalize(check()),mock(p=>{body=p;return direction;})),e=>{
    assert.equal(e.code,'AD_CHECK_DONE');
    assert.deepEqual(e.check.reference.direction,direction);
    assert.deepEqual(e.check.reference.facts,[]);
    return true;
  });
  assert.equal(body.response_format.json_schema.strict,true);
  assert.deepEqual(body.messages[1].content.filter(v=>v.image_url).map(v=>v.image_url.url),[source(1).src,source(3).src]);
  assert.match(body.messages[1].content[0].text,/가상의 해외/);
  assert.match(campaignShots(direction)[2].brief,/위쪽 양 끝/);
  assert.deepEqual(campaignShots(direction)[2].views,['p3','p1']);
});
test('v3 rejects invisible reference ids before drawing, partial, repeated and mixed photos before planning',async()=>{
  const bad=structuredClone(direction);
  bad.shots[1].views=['p2'];
  await assert.rejects(runDetailPagePlan(normalize(check()),mock(()=>bad)),e=>e.code==='REFERENCE_UNREADABLE' && e.costMicros===700);
  for(const mutate of [r=>r.photos.pop(),r=>r.photos[0].role='original',r=>r.photos[0].text=true,
    r=>r.photos[2].src=r.photos[0].src,r=>r.campaign.count=7,r=>r.campaign.direction.item=name,r=>r.campaign.direction.look='invalid']){
    const r=structuredClone(finish());mutate(r);assert.throws(()=>normalize(r));
  }
});
test('v3 captions are bound to reviewed photos, corrected without another draw, requests never enter export',async()=>{
  let rounds=0;
  const result=await runDetailPagePlan(normalize(finish()),mock(()=>++rounds===1?{...copy,hook:note}:copy));
  assert.equal(result.costMicros,700);
  const html=renderDetailPage(result.page,{mode:'static'});
  assert.match(html,/TEST MAISON/);assert.match(html,/리본 토트백/);assert.match(html,/folio-atelier/);
  assert.doesNotMatch(html,/첨부 이미지를|가상의 해외|만들어주세요|낮은 대좌/);
  assert.deepEqual(result.page.images.map(p=>p.src),finish().photos.map(p=>p.src));
  assert.deepEqual(result.page.blocks.map(b=>b.type),['hero','features','empathy','buy']);
  for(const bad of [{...copy,action:'일주일만 50% 구매'},{...copy,hook:'무게 300g'},{...copy,action:'첨부 사진을 참고해줘'},{...copy,captions:copy.captions.toReversed()}])
    await assert.rejects(runDetailPagePlan(normalize(finish()),mock(()=>bad)),e=>e.code==='DETAIL_PAGE_REVIEW_FAILED');
});
test('real name and facts survive, beauty claims without evidence are rejected',async()=>{
  const r=structuredClone(finish());
  Object.assign(r,{category:'detail3/beauty',productName:'세럼 A',sourceDescription:'투명한 제형',offer:{price:32000},facts:[{key:'size',label:'용량',value:'30ml'}]});
  Object.assign(r.campaign.direction,{look:'ritual',category:'beauty',brand:'',makeName:false,referenceOnly:false});
  const {page}=await runDetailPagePlan(normalize(r),mock(()=>copy));
  assert.equal(page.product.name,'세럼 A');assert.match(renderDetailPage(page),/32,000원/);assert.equal(page.product.facts[0].value,'30ml');
  await assert.rejects(runDetailPagePlan(normalize(r),mock(()=>({...copy,hook:'주름 개선'}))),/DETAIL_PAGE_REVIEW_FAILED/);
});
const png=background=>sharp({create:{width:1024,height:1024,channels:3,background}}).png().toBuffer();
async function runPhoto(verdicts,logs,identical=false){
  const source={bytes:await png('black'),mime:'image/png'};
  const references=[{bytes:await png('blue'),mime:'image/png'}];
  const req={mode:'creative',source:{sha256:'s'},subjectType:'physical-product',output:{format:'1:1'},brief:campaignPrefix+campaignShots(direction)[2].brief};
  const adapter=new OpenAIImageAdapter({apiKey:'fixture',fetchImpl:async(url,{body})=>{
    if(url.endsWith('edits')){
      logs.push({prompt:body.get('prompt'),size:body.getAll('image[]').length});
      const bytes=identical?source.bytes:await png('green');
      return Response.json({data:[{b64_json:bytes.toString('base64')}],usage:{input_tokens_details:{text_tokens:10,image_tokens:20},input_tokens:30,output_tokens:20}});
    }
    logs.push({pixels:JSON.parse(body).messages[1].content.filter(v=>v.image_url).length});
    const verdict=verdicts.shift();
    if(verdict==='offline')throw Error();
    return Response.json({usage:{prompt_tokens:10,completion_tokens:10},choices:[{message:{content:JSON.stringify({verdict})}}]});
  }});
  const wrapped=guardedImageAdapter(adapter,()=>{},fn=>fn());
  assert.equal(wrapped.isDetailShot(req),true);
  for(const extra of [{brief:'일반 광고'},{dimensionDisplay:{method:'ai'}},{batchDirection:{}},{mode:'original'},{subjectType:'service'}])
    assert.equal(wrapped.isDetailShot({...req,...extra}),false);
  return wrapped.generate({request:req,source,references,attemptId:'a'});
}
test('image and both source views reach visual QA, one targeted repair includes both costs',async()=>{
  const logs=[];
  const {cost}=await runPhoto(['parts','pass'],logs);
  assert.equal(logs.length,4);
  assert.deepEqual(logs.map(v=>v.pixels??v.size),[2,3,2,3]);
  assert.match(logs[2].prompt,/Repair after inspection: Reconstruct attachment/);
  assert.equal(cost.microUsd,2*(810+350));assert.equal(cost.draws,2);
});
test('repeated mismatch or repeated original never delivers a photo, unknown usage never retries',async()=>{
  for(const [reviews,identical,code,cost,n] of [[['parts','parts'],false,'DETAIL_SHOT_REJECTED',2320,4],[[],true,'DETAIL_SHOT_REJECTED',1620,2],
    [['unexpected'],false,'DETAIL_REVIEW_FAILED',1160,2],[['offline'],false,'PROVIDER_UNCERTAIN',undefined,2]]){
    const logs=[];
    await assert.rejects(runPhoto(reviews,logs,identical),e=>{
      assert.ok(e instanceof ProviderFailure);assert.equal(e.code,code);assert.equal(e.knownCostMicros,cost);assert.equal(e.uncertain,cost===undefined);return true;
    });
    assert.equal(logs.length,n);
  }
});
