import test from 'node:test';
import assert from 'node:assert/strict';
import {menu,productionBrief,resolveSkills} from '../src/detail-page/shoot.ts';
import {campaignPrefix,campaignShots} from '../src/detail-page/campaign.ts';
import {buildCampaignPage,planDirection,planCampaignCopy} from '../server/detail-campaign.mjs';
import {normalizeDetailPageRequest,runDetailPagePlan} from '../server/detail-page-planner.mjs';
import {renderDetailPage} from '../src/detail-page/render.ts';
import {removeBlock} from '../src/detail-page/edit-fields.ts';
const photo=(n,role='scene')=>({role,id:'p'+n,src:'data:image/jpeg;base64,'+Buffer.from([255,216,255,n,42]).toString('base64')});
function data(n=4){
  const title='루나 나이트 세럼';
  const concept={ideas:['제형의 투명함','밤의 물결','투명 유리의 결'],pick:1,headline:'밤을 여는 한 방울',motif:'유리 위로 번지는 은빛'};
  const shots=Array.from({length:n},(_,i)=>({role:['cover','detail','use','alternate'][i]??'context',
    scene:'화보 구도 '+i,label:'제품 특징 '+i,benefit:'확인할 정보 '+i,views:['p1'],treatment:'auto',
    art:{tone:i<2?'ink':'paper',edge:'top',purpose:['opening','evidence','application','ingredients'][i]??'context',
      skills:['through-glass','spot-light','blue-hour']}}));
  const direction={category:'beauty',subject:title,item:title,brand:'루나',look:'ritual',palette:'midnight',lighting:'새벽빛',
    identity:'푸른 병',referenceOnly:false,makeName:false,story:'routine',concept,shots};
  const req={requestId:'dpstudio01',productName:title,category:'detail3/beauty',campaign:{count:n,direction},photos:shots.map((_,i)=>photo(i+1)),
    facts:[{key:'v',label:'용량',value:'30 mL'},{key:'tex',label:'제형',value:'젤'},{key:'f',label:'판테놀',value:'부드러운 사용감'}]};
  const labels=['병의 곡선','한 방울씩','성분의 조합','물결의 결','가벼운 젤','수분의 감촉','저녁의 마무리','피부에 닿을 때','유리의 빛'];
  const copy={hook:'빛을 머금은 한 방울',lead:'저녁에 바르는 투명한 젤',close:'밤을 여는 세럼',action:'나이트 세럼 담기',
    safeEdges:shots.map((_,i)=>i===0?'none':'top'),captions:shots.slice(1).map((_,i)=>({photoId:'p'+(i+2),title:labels[i],line:labels[i]+'에 담은 이야기'}))};
  return {req,direction,copy};
}

test('three concepts, full catalogue, trimmed shot constraints and one corrective direction pass',async()=>{
  const {direction,req}=data();
  const check=normalizeDetailPageRequest({...req,campaign:{studio:true,count:4},checkOnly:true,photos:[photo(1,'original')]});
  let passes=0;
  const planned=await planDirection(check,async q=>{
    const schema=q.response_format.json_schema.schema.properties;
    assert.equal(schema.concept.properties.ideas.minItems,3);
    assert.ok(menu.length>=180);
    assert.deepEqual(schema.shots.items.properties.art.properties.skills.items.enum,menu);
    const result=structuredClone(direction);
    if(!passes++)result.shots[1].art.skills=['untrusted recipe'];
    return JSON.stringify(result);
  });
  assert.equal(passes,2);
  for(const shot of campaignShots(planned)){
    assert.ok(shot.brief.length+campaignPrefix.length<=600);
    assert.match(shot.brief,/밤의 물결/);
    assert.doesNotMatch(shot.brief,/제형의 투명함/);
    const prompt=productionBrief(shot.brief);
    assert.match(prompt,/22%/);assert.doesNotMatch(prompt,/@art/);
  }
  const art={...direction.shots[3].art,skills:['macro','fashion-portrait','fabric-texture']};
  assert.deepEqual(resolveSkills(art,'구두가 보이는 전신',true),['fabric-texture']);
  const coat=structuredClone(direction);
  coat.shots[3].scene='발끝까지 보이는 전신';coat.shots[3].art=art;
  assert.doesNotMatch(productionBrief(campaignShots(coat,'인물 없이')[3].brief),/macro|close-up|fashion portrait/i);
  delete coat.shots[3].art;
  assert.doesNotMatch(campaignShots(coat)[3].brief,/Close-up composition/);
});

test('only seller evidence goes into the composition and removing a picture restores its facts',()=>{
  const {req,copy}=data();
  const result=buildCampaignPage(normalizeDetailPageRequest(req),copy);
  const content=page=>renderDetailPage(page,{mode:'static'}).split('<div class="page"')[1];
  const html=content(result);
  assert.match(html,/s-orbit/);assert.match(html,/s-actives/);assert.match(html,/s-hero s-none/);
  assert.doesNotMatch(html,/새벽빛|밤의 물결|through-glass|단독 1위|99%/);
  for(const needle of ['30 mL','판테놀','부드러운 사용감'])assert.equal(html.split(needle).length,2);
  const removed=content(removeBlock(result,'detail'));
  assert.match(removed,/30 mL/);assert.doesNotMatch(removed,/s-orbit/);
  const record=normalizeDetailPageRequest(req);record.facts[0].showInSpec=false;
  assert.doesNotMatch(content(buildCampaignPage(record,copy)),/30 mL/);
});

test('a full proof can inform the existing editorial call without being an output or reference photo',async()=>{
  for(const n of [1,2,3,4,6,8,10]){
    const {req,copy}=data(n);
    req.campaign.proof=photo(33).src;
    const normalized=normalizeDetailPageRequest(req);
    let calls=0;
    const result=await planCampaignCopy(normalized,async q=>{
      const parts=q.messages[1].content;
      assert.equal(parts.filter(p=>p.image_url).length,n+1);
      assert.equal(parts.at(-1).image_url.url,req.campaign.proof);
      assert.ok(!parts[0].text.includes(req.campaign.proof));
      calls++;return JSON.stringify(copy);
    });
    assert.equal(calls,1);assert.equal(result.images.length,n);assert.equal(result.campaign.frames.length,n);
    assert.ok(!JSON.stringify(result).includes(req.campaign.proof));
  }
});

test('weak real headlines and generic calls to action do not pass the studio editor',async()=>{
  const {req,copy}=data();const normalized=normalizeDetailPageRequest(req);
  for(const bad of [{action:'선택하세요'},{action:'확인하세요'},{hook:'햇빛엔구찌'},{lead:'효과 90%'},{safeEdges:[]}]){
    let calls=0;
    const result=await planCampaignCopy(normalized,async q=>{
      if(calls++)assert.ok(JSON.parse(q.messages[1].content[0].text).correction);
      return JSON.stringify(calls===1?{...copy,...bad}:copy);
    });
    assert.equal(calls,2);assert.equal(result.blocks.at(-1).actionText,copy.action);
  }
});

test('one existing transcription precedes the shoot, documents cannot be chosen as product views',async()=>{
  const {req,direction}=data();
  const normalized=normalizeDetailPageRequest({...req,campaign:{studio:true,count:4},checkOnly:true,
    photos:[photo(1,'original'),{...photo(2,'original'),text:true}]});
  const calls=[];
  await assert.rejects(runDetailPagePlan(normalized,{apiKey:'offline',fetchImpl:async (url,options)=>{
    const q=JSON.parse(options.body);
    const step=q.response_format.json_schema.name;
    calls.push(step);
    if(step==='detail_direction'){
      assert.equal(q.messages[1].content.filter(p=>p.image_url).length,1);
      assert.deepEqual(q.response_format.json_schema.schema.properties.shots.items.properties.views.items.enum,['p1']);
    }
    const answer=step==='detail_direction'?direction:{points:[],facts:[],documents:[]};
    return Response.json({usage:{prompt_tokens:10,completion_tokens:10},choices:[{message:{content:JSON.stringify(answer)}}]});
  }}),e=>e.code==='AD_CHECK_DONE');
  assert.equal(calls.length,2);assert.equal(calls[1],'detail_direction');
});

test('a repeated recipe becomes distinct techniques, and safe edges do not flatten the story',()=>{
  const {direction,req,copy}=data(6);
  const tags=campaignShots(direction).map(s=>s.brief.split(']')[0].split(':').at(-1));
  assert.ok(new Set(tags).size>=4);
  const page=buildCampaignPage(normalizeDetailPageRequest(req),{...copy,safeEdges:copy.safeEdges.map(()=>'none')});
  const body=p=>renderDetailPage(p,{mode:'static'}).split('<div class="page"')[1];
  const result=body(page);
  assert.equal((result.match(/<img /g)??[]).length,6);
  assert.match(result,/s-portrait-panel/);
  assert.match(result,/s-proof/);
  assert.match(result,/s-formula/);
  assert.match(result,/s-spread/);
  assert.doesNotMatch(result,/IN USE|IN CONTEXT|HOW TO USE|@art/);
  const plain=body({...page,campaign:{...page.campaign,editorial:false}});
  assert.doesNotMatch(plain,/class="art-note"/);
  const manual=body({...page,blocks:page.blocks.map(b=>b.id==='detail'?{...b,photoLayout:'right'}:b)});
  assert.match(manual,/s-panel s-right/);
  for(const item of ['30 mL','젤','판테놀'])assert.equal(manual.split('>'+item+'<').length,2);
  assert.throws(()=>buildCampaignPage(normalizeDetailPageRequest(req),{...copy,captions:copy.captions.map((c,i)=>i?c:{...c,title:'슈트 손목 연출'})}));
});

test('a single placement can be retouched without altering the source, other uses or the paid receipt',async()=>{
  const {continuedPhoto}=await import('../src/detail-page/edit-fields.ts');
  const {interruptedCampaign,cleanDraftLabels}=await import('../src/detail-page/interrupted-campaign.ts');
  const {direction}=data(3);
  Object.assign(direction,{category:'fashion',item:'투톤 손목시계'});
  direction.shots[2].label='슈트 손목 연출';
  const page=interruptedCampaign('dd'+'c'.repeat(32),direction,[photo(1).src,photo(2).src,photo(3).src]);
  const block=page.blocks[2];
  assert.equal(block.items[0].title,'손목 위의 실루엣');
  block.items[0].title=direction.shots[2].label;
  assert.equal(cleanDraftLabels(page).blocks[2].items[0].title,'손목 위의 실루엣');
  block.items[0].title='내가 작성한 제목';
  assert.equal(cleanDraftLabels(page).blocks[2].items[0].title,'내가 작성한 제목');
  block.items.push({...block.items[0],title:'측면'});
  page.blocks[1].items[0].image='p3';
  const edited='data:image/png;base64,Y29weQ==';
  block.photoEdits={0:{image:'p3',src:edited}};
  assert.equal(continuedPhoto(page,2),edited);
  assert.equal(page.images[2].src,photo(3).src);
  for(const mode of ['static','live']){
    const html=renderDetailPage(page,{mode});
    assert.equal(html.split('src="'+edited+'"').length,2);
    assert.equal(html.split('src="'+photo(3).src+'"').length,3);
  }
  block.items[0].image='p1';
  assert.equal(continuedPhoto(page,2),photo(3).src);
  assert.doesNotMatch(renderDetailPage(page),/Y29weQ==/);
});

test('a real item uses only the matching face and never transfers a back engraving to a dial',async()=>{
  const {req,direction,copy}=data(3);
  const d={...direction,category:'fashion',story:'craft',item:'투톤 시계',subject:'초록 시계',identity:'뒷면의 메두사',
    sourceViews:[{id:'p1',surface:'front',visible:'흰색 문자 로고와 녹색 보조판'},{id:'p2',surface:'back',visible:'메두사 각인'}]};
  d.shots[0].views=['p1','p2'];
  d.shots[1].views=['p2'];
  const input=normalizeDetailPageRequest({...req,category:'detail3/fashion',productName:d.item,campaign:{count:3,direction:d}});
  const shots=campaignShots(input.campaign.direction);
  assert.deepEqual(shots.map(s=>s.views),[['p1'],['p2'],['p1']]);
  assert.match(shots[0].brief,/@source\[front\].*문자 로고/);
  assert.doesNotMatch(shots[0].brief,/메두사/);
  assert.match(shots[1].brief,/@source\[back\].*메두사/);
  assert.throws(()=>buildCampaignPage(input,{...copy,hook:'정면의 메두사'}),/정면/);
  assert.throws(()=>normalizeDetailPageRequest({...req,category:'detail3/fashion',productName:d.item,campaign:{count:3,
    direction:{...d,sourceViews:[d.sourceViews[0],d.sourceViews[0]]}}}),/원본/);
});

test('source-only copy preserves every original id, omits screen pixels and supports editable closeups',async()=>{
  const {preferOriginals}=await import('../src/detail-page/campaign.ts');
  assert.ok(preferOriginals('투톤 손목시계','',''));
  assert.ok(!preferOriginals('투톤 손목시계','','모델 착용'));
  const request={requestId:'dpwatch123',productName:'그린 시계',category:'detail3/fashion',campaign:{count:2,originals:true},
    photos:[photo(1,'original'),{...photo(2,'original'),text:true},photo(3,'original')],
    reference:{points:[],facts:[{photoId:'p2',label:'지름',value:'4.5 cm'}]}};
  const output={brand:'',look:'atelier',story:'craft',palette:'emerald',hook:'깊은 그린',lead:'흰색 눈금과 선명한 대비',close:'손목 위의 색',action:'시계 살펴보기',
    views:[{id:'p1',surface:'front',visible:'글자와 막대 눈금',tone:'ink',purpose:'opening',treatment:'auto',title:'',line:'',
      detail:{show:true,x:43,y:52,title:'선명한 눈금',line:'녹색 위로 밝게 빛납니다.'}},
      {id:'p3',surface:'back',visible:'메두사 각인',tone:'paper',purpose:'experience',treatment:'rail',title:'뒷면의 메두사',line:'원 안에 새긴 얼굴이 보입니다.',detail:{show:false}}]};
  const run=async response=>runDetailPagePlan(normalizeDetailPageRequest(request),{apiKey:'test',fetchImpl:async (url,init)=>{
    const p=JSON.parse(init.body);
    assert.equal(p.response_format.json_schema.name,'detail_originals');
    assert.deepEqual(p.messages.at(-1).content.filter(v=>v.image_url).map(v=>v.image_url.url),[request.photos[0].src,request.photos[2].src]);
    return Response.json({usage:{prompt_tokens:100,completion_tokens:50},choices:[{message:{content:JSON.stringify(response)}}]});
  }});
  const {page}=await run(output);
  assert.equal(page.campaign.originals,true);
  assert.deepEqual(page.images.map(p=>p.id),['p1','p3']);
  const html=renderDetailPage(page,{mode:'static'}).split('<div class="page"')[1];
  assert.ok(!html.includes(request.photos[1].src));assert.ok(html.includes('4.5 cm'));
  assert.equal(html.split(request.photos[0].src).length,3);
  assert.match(html,/s-loupe.*--x:43%;--y:52%/);
  assert.doesNotMatch(html.split('data-section="02-lens-p1"')[0],/메두사/);
  await assert.rejects(run({...output,views:output.views.toReversed()}),/DETAIL_PAGE_REVIEW_FAILED/);
  await assert.rejects(run({...output,hook:'메두사의 시선'}),/DETAIL_PAGE_REVIEW_FAILED/);
  assert.throws(()=>normalizeDetailPageRequest({...request,photos:[photo(1),photo(2,'original')]}));
  assert.throws(()=>normalizeDetailPageRequest({...request,sellerRequest:'원본을 쓰지 말고 참고만 해주세요.'}));
});

test('an overall pass cannot authorize a changed logo, different dial or unreadable product',async()=>{
  const {reviewedPhoto}=await import('../server/detail-photo-review.mjs');
  const {default:sharp}=await import('sharp');
  const make=color=>sharp({create:{width:120,height:140,channels:3,background:color}}).png().toBuffer();
  const [source,draw]=await Promise.all(['black','white'].map(make));
  class Failure extends Error{constructor(code,options){super(code);Object.assign(this,options);}}
  const ok={attachments:'matched',usage:'not_requested',verdict:'pass',surface:'matched',markings:'matched',components:'matched'};
  const run=(answers,log)=>reviewedPhoto({
    async drawDetail({detailPrompt}){log.push(detailPrompt);return {bytes:draw,cost:{microUsd:10}};},
    async fetchImpl(_,init){
      const p=JSON.parse(init.body);
      assert.ok(p.response_format.json_schema.schema.required.includes('markings'));
      return Response.json({usage:{prompt_tokens:10,completion_tokens:10},choices:[{message:{content:JSON.stringify(answers.shift())}}]});
    },
  },{source:{bytes:source},request:{brief:campaignPrefix+'@source[front] 그린 다이얼'}},Failure);
  const log=[];
  const repaired=await run([{...ok,markings:'wrong'},ok],log);
  assert.match(log[1],/Repair after inspection: Remove invented/);
  assert.equal(repaired.cost.draws,2);
  await assert.rejects(run([{...ok,surface:'wrong'},{...ok,components:'wrong'}],[]),/DETAIL_SHOT_REJECTED/);
  const unknown=[];
  await assert.rejects(run([{...ok,markings:'unverifiable'}],unknown),/DETAIL_SHOT_REJECTED/);
  assert.equal(unknown.length,1);
  await assert.rejects(run([{...ok,markings:undefined}],[]),/DETAIL_REVIEW_FAILED/);
});
