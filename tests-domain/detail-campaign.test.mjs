import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {normalizeDetailPageRequest as normalize,runDetailPagePlan,createDetailPagePlanner} from '../server/detail-page-planner.mjs';
import {ProviderFailure} from '../server/openai-image-adapter.mjs';
import {DetailCampaignAdapter,isDetailShot} from '../server/detail-campaign-adapter.mjs';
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
test('one approved source is enough when the other photos are captures or other models',async()=>{
  const same=structuredClone(direction);for(const s of same.shots)s.views=['p1'];
  const mixed=structuredClone(same);mixed.shots[2].views=['p3'];
  for(const [second,views] of [[same,['p1','p1','p1']],[mixed,['p1','p1','p3']]]){
    const seen=[];
    await assert.rejects(runDetailPagePlan(normalize(check()),mock(p=>{seen.push(JSON.parse(p.messages[1].content[0].text));return seen.length===1?same:second;})),e=>{
      assert.equal(e.code,'AD_CHECK_DONE');
      assert.deepEqual(e.check.reference.direction.shots.map(s=>s.views[0]),views);
      return true;
    });
    assert.equal(seen.length,2);
    assert.match(seen[1].correction,/다른 각도 사진/);
  }
  // An unrelated first failure does not waive the question about unused photos.
  let calls=0;const broken=structuredClone(direction);broken.shots[0].views=['p9'];
  await assert.rejects(runDetailPagePlan(normalize(check()),mock(()=>calls++?same:broken)),e=>e.code==='DETAIL_DIRECTION_FAILED');
  assert.equal(calls,2);
});
test('a real product with three photos and three screens survives brand spelling changes without extra direction attempts',async()=>{
  const title='모노테라 베이지 벨트 코트';
  const request=normalize({...check(),productName:title,sourceDescription:'베이지 색상',sellerRequest:'고급스러운 배경과 여성 모델',
    category:'detail3/fashion',photos:[1,2,3,4,5,6].map(i=>({...source(i),text:i>3}))});
  const guide={columns:['IT','KR'],rows:[['40','55/66'],['42','66'],['44','66/77']]};
  for(const [brand,expected] of [['모노테라','모노테라'],['모노 테라','모노테라'],['Mono Terra',''],['타사',''],['모노',''],['','']]){
    const replies=[];
    const plan={...structuredClone(direction),item:'사진에서 추출한 상품명',brand,makeName:false,referenceOnly:false};
    plan.shots[1].views=['p3','p3'];
    await assert.rejects(runDetailPagePlan(request,mock(body=>{
      const {name,schema}=body.response_format.json_schema;
      const urls=body.messages[1].content.filter(x=>x.image_url).map(x=>x.image_url.url);
      replies.push(name);
      if(name==='detail_direction'){
        const {shots}=schema.properties;
        assert.deepEqual([shots.minItems,shots.maxItems],[3,3]);
        assert.deepEqual(shots.items.properties.views.items.enum,['p1','p2','p3']);
        assert.deepEqual(urls,[1,2,3].map(i=>source(i).src));
        return plan;
      }
      assert.deepEqual(urls,[4,5,6].map(i=>source(i).src));
      return {points:[],facts:[],documents:[{photoId:'p5',kind:'size',guide}]};
    })),e=>{
      assert.equal(e.code,'AD_CHECK_DONE');
      const {direction:d,documents}=e.check.reference;
      assert.equal(d.item,title);
      assert.equal(d.brand,expected);
      assert.deepEqual(d.shots[1].views,['p3']);
      assert.deepEqual(documents[0].guide,guide);
      return true;
    });
    assert.deepEqual(replies,['detail_direction','detail_page_reference']);
  }
});
test('v3 rejects invisible reference ids before drawing, partial, repeated and mixed photos before planning',async()=>{
  const bad=structuredClone(direction);
  bad.shots[1].views=['p2'];
  await assert.rejects(runDetailPagePlan(normalize(check()),mock(()=>bad)),e=>e.code==='DETAIL_DIRECTION_FAILED' && e.costMicros===240);
  for(const mutate of [r=>r.photos.pop(),r=>r.photos[0].role='original',r=>r.photos[0].text=true,
    r=>r.photos[2].src=r.photos[0].src,r=>r.campaign.count=11,r=>r.campaign.direction.item=name,r=>r.campaign.direction.look='invalid']){
    const r=structuredClone(finish());mutate(r);assert.throws(()=>normalize(r));
  }
});
test('v3 captions are bound to reviewed photos, corrected without another draw, requests never enter export',async()=>{
  let rounds=0;
  const result=await runDetailPagePlan(normalize(finish()),mock(()=>++rounds===1?{...copy,hook:note}:copy));
  assert.equal(result.costMicros,240);
  const html=renderDetailPage(result.page,{mode:'static'});
  assert.match(html,/TEST MAISON/);assert.match(html,/리본 토트백/);assert.match(html,/folio-atelier/);
  assert.doesNotMatch(html,/첨부 이미지를|가상의 해외|만들어주세요|낮은 대좌/);
  assert.deepEqual(result.page.images.map(p=>p.src),finish().photos.map(p=>p.src));
  assert.deepEqual(result.page.blocks.map(b=>b.type),['hero','features','empathy','buy']);
  for(const bad of [{...copy,action:'일주일만 50% 구매'},{...copy,hook:'무게 300g'},{...copy,action:'첨부 사진을 참고해줘'},{...copy,captions:copy.captions.toReversed()}])
    await assert.rejects(runDetailPagePlan(normalize(finish()),mock(()=>bad)),e=>e.code==='DETAIL_PAGE_REVIEW_FAILED');
});
test('seller directions and visual evidence reach the writer without being printed in the page',async()=>{
  const sellerRequest='버건디 분위기로 연출';
  const r=structuredClone(finish());
  r.sellerRequest=sellerRequest;
  r.sourceDescription='블랙 색상\n'+note+'\n어깨에 멘 모습을 강조해 주세요.';
  const d=r.campaign.direction;
  d.palette='wine';
  const benefits=['한 가방을 두 가지 방식으로','검은 짜임과 금색 대비','어깨에 메고 두 손을 자유롭게'];
  d.shots.forEach((s,i)=>s.benefit=benefits[i]);
  const passes=[];
  const {page}=await runDetailPagePlan(normalize(r),mock(body=>{
    passes.push(JSON.parse(body.messages[1].content[0].text));
    return passes.length===1?{...copy,hook:'버건디 분위기로 연출!'}:copy;
  }));
  assert.equal(passes.length,2);
  assert.deepEqual(passes[0].preferences,{nameRequest:name,descriptionRequests:[note,'어깨에 멘 모습을 강조해 주세요.'],sellerRequest});
  assert.deepEqual(passes[0].sections.map(v=>v.benefit),benefits);
  assert.match(passes[1].correction,/판매자 요청/);
  const html=renderDetailPage(page,{mode:'static'});
  assert.match(html,/class="[^"]*tone-wine/);
  assert.ok(html.indexOf('손에서 어깨로')>=0 && html.indexOf('손에서 어깨로')<html.indexOf('<img'));
  assert.doesNotMatch(html,/강조해|분위기로 연출|첨부 이미지를|두 손을 자유롭게/);
  assert.equal(page.sourceDescription,'블랙 색상');
});
test('avoid repeated shots, empty slogans, duplicate copy and inappropriate references',async()=>{
  for(const bad of [{...copy,hook:'일상의 품격'},{...copy,close:'손에서, 어깨로!'}])
    await assert.rejects(runDetailPagePlan(normalize(finish()),mock(()=>bad)),e=>e.code==='DETAIL_PAGE_REVIEW_FAILED');
  const d=structuredClone(direction);
  d.shots[1].views=['p3'];d.shots[1].benefit='짜임의 입체감';
  const shots=campaignShots(d,'인물 없이 가방만 보이게');
  assert.deepEqual(shots[1].views,['p3','p1']);
  assert.ok(shots.every(s=>s.brief.includes('인물·모델 없이')));
  assert.match(shots[1].brief,/짜임의 입체감/);
  const r=structuredClone(finish());
  r.campaign.direction.shots[2].scene='금빛 장식 접사!';
  assert.throws(()=>normalize(r),/반복/);
  assert.equal(detailIntent('토트백','','첨부 사진을 그대로 사용하지 마세요.').referenceOnly,true);
  assert.equal(detailIntent('토트백','','원본은 넣지 마세요.').referenceOnly,true);
  assert.equal(detailIntent('토트백','','원본 그대로 사용').keepOriginals,true);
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
  const adapter=new DetailCampaignAdapter({apiKey:'fixture',fetchImpl:async(url,{body})=>{
    if(url.endsWith('edits')){
      logs.push({prompt:body.get('prompt'),size:body.getAll('image[]').length});
      const bytes=identical?source.bytes:await png('green');
      return Response.json({data:[{b64_json:bytes.toString('base64')}],usage:{input_tokens_details:{text_tokens:10,image_tokens:20},input_tokens:30,output_tokens:20}});
    }
    logs.push({pixels:JSON.parse(body).messages[1].content.filter(v=>v.image_url).length});
    const verdict=verdicts.shift();
    if(verdict==='balance')return Response.json({error:{code:'credit_balance_exhausted',type:'insufficient_quota'}},{status:429});
    if(verdict==='offline')throw Error();
    const report=typeof verdict==='object'?verdict:{attachments:'matched',usage:'matched',verdict};
    return Response.json({usage:{prompt_tokens:10,completion_tokens:10},choices:[{message:{content:JSON.stringify(report)}}]});
  }});
  const wrapped=guardedImageAdapter(adapter,()=>{},fn=>fn());
  assert.equal(isDetailShot(req),true);
  for(const extra of [{brief:'일반 광고'},{dimensionDisplay:{method:'ai'}},{batchDirection:{}},{mode:'original'},{subjectType:'service'}])
    assert.equal(isDetailShot({...req,...extra}),false);
  return wrapped.generate({request:req,source,references,attemptId:'a'});
}
test('image and both source views reach visual QA, one targeted repair includes both costs',async()=>{
  const logs=[];
  const {cost}=await runPhoto(['parts','pass'],logs);
  assert.equal(logs.length,4);
  assert.deepEqual(logs.map(v=>v.pixels??v.size),[2,3,2,3]);
  assert.match(logs[2].prompt,/Repair after inspection: Reconstruct attachment/);
  assert.equal(cost.microUsd,2*(810+120));assert.equal(cost.draws,2);
});
test('a pass cannot override the wrong strap path or carrying pose, a missing assessment fails closed',async()=>{
  const wrongStrap={verdict:'pass',attachments:'wrong',usage:'matched'};
  const wrongPose={verdict:'pass',attachments:'matched',usage:'wrong'};
  const logs=[];
  await assert.rejects(runPhoto([wrongStrap,wrongPose],logs),e=>e.code==='DETAIL_SHOT_REJECTED');
  assert.match(logs[2].prompt,/Never let it emerge from the base/);
  const missing=[];
  await assert.rejects(runPhoto([{verdict:'pass'}],missing),e=>e.code==='DETAIL_REVIEW_FAILED');
  assert.equal(missing.length,2);
});
test('repeated mismatch or repeated original never delivers a photo, unknown usage never retries',async()=>{
  for(const [reviews,identical,code,cost,n] of [[['parts','parts'],false,'DETAIL_SHOT_REJECTED',1860,4],[[],true,'DETAIL_SHOT_REJECTED',1620,2],
    [['balance'],false,'PROVIDER_BALANCE_EXHAUSTED',810,2],
    [['unexpected'],false,'DETAIL_REVIEW_FAILED',930,2],[['offline'],false,'PROVIDER_UNCERTAIN',undefined,2]]){
    const logs=[];
    await assert.rejects(runPhoto(reviews,logs,identical),e=>{
      assert.ok(e instanceof ProviderFailure);assert.equal(e.code,code);assert.equal(e.knownCostMicros,cost);assert.equal(e.uncertain,cost===undefined);return true;
    });
    assert.equal(logs.length,n);
  }
});

test('a real fashion campaign keeps its transcribed size chart, fictional names cannot inherit it',async()=>{
  const guide={columns:['IT','KR'],rows:[['36','44'],['38','55'],['40','55/66']]};
  const reference={documents:[{photoId:'p2',kind:'size',guide}]};
  const r=structuredClone(finish());
  r.reference=reference;
  assert.equal(normalize(r).documents,undefined);
  Object.assign(r,{productName:'리본 토트백',sourceDescription:'검은색'});
  Object.assign(r.campaign.direction,{makeName:false,brand:'',referenceOnly:false});
  const {page}=await runDetailPagePlan(normalize(r),mock(()=>copy));
  assert.deepEqual(page.blocks.at(-2).sizeGuide,guide);
  assert.deepEqual(page.images.map(p=>p.src),r.photos.map(p=>p.src));
  for(const mode of ['static','live']) assert.match(renderDetailPage(page,{mode}),/<td>55\/66<\/td>/);
});

test('v3 preflight and final plan support 7–10 distinct shots, with captions bound to p10 in numeric order',async()=>{
  for(const count of [0,10.5,11])assert.throws(()=>normalize({...check(),campaign:{count}}),/화보 수/);
  const labels=['본품','스포이드','사용','제형','유리병','덜어내기','화장대','입구','뚜껑','마무리'];
  const roles=['cover','detail','use','alternate','context','use','context','detail','alternate','finish'];
  for(const count of [7,8,9,10]){
    const req={...check(),productName:'데일리 세럼',category:'detail3/beauty',sourceDescription:'투명한 유리병',campaign:{count}};
    const d={...direction,category:'beauty',subject:'세럼',look:'ritual',makeName:false,referenceOnly:false,brand:'',item:req.productName,
      identity:'검은 병과 은색 뚜껑',shots:labels.slice(0,count).map((label,i)=>({
        label,role:i===count-1?'finish':roles[i],views:[i%2?'p3':'p1'],scene:label+' 구도',benefit:label+' 특징',
      }))};
    let checked;
    await assert.rejects(runDetailPagePlan(normalize(req),mock(body=>{
      if(body.response_format.json_schema.name==='detail_page_reference')return {documents:[],points:[],facts:[]};
      const schema=body.response_format.json_schema.schema.properties.shots;
      assert.deepEqual([schema.minItems,schema.maxItems],[count,count]);
      assert.match(body.messages[0].content,/7~10컷/);
      return d;
    })),e=>{assert.equal(e.code,'AD_CHECK_DONE');checked=e.check.reference.direction;return true;});
    assert.equal(campaignShots(checked).length,count);
    const photos=checked.shots.map((_,i)=>source(i+1,'scene'));
    const final={...req,checkOnly:false,photos,campaign:{count,direction:checked}};
    const captions=photos.slice(1).map(({id},i)=>({photoId:id,title:labels[i+1],line:labels[i+1]+'의 모양을 살펴보세요.'}));
    const editorial={hook:'한 방울씩',close:'내일의 세럼',action:'세럼 선택하기',captions};
    const {page}=await runDetailPagePlan(normalize(final),mock(body=>{
      const c=body.response_format.json_schema.schema.properties.captions;
      assert.deepEqual([c.minItems,c.maxItems],[count-1,count-1]);
      assert.deepEqual(c.items.properties.photoId.enum,photos.slice(1).map(p=>p.id));
      assert.equal(body.messages[1].content.filter(v=>v.image_url).length,count);
      return editorial;
    }));
    assert.deepEqual(page.images.map(p=>p.id),photos.map(p=>p.id));
    assert.equal(page.blocks.at(-1).type,'buy');
    assert.equal(page.blocks.at(-2).image,'p'+count);
    assert.equal(page.blocks.at(-2).title[0],labels[count-1]);
    assert.equal((renderDetailPage(page,{mode:'static'}).match(/<img /g)??[]).length,count);
    if(count===10){
      assert.throws(()=>normalize({...final,photos:photos.slice(0,9)}));
      const wrong={...editorial,captions:[captions[0],...captions.slice(0,-1)]};
      await assert.rejects(runDetailPagePlan(normalize(final),mock(()=>wrong)),{code:'DETAIL_PAGE_REVIEW_FAILED'});
    }
  }
});
