import {balanceRunningShots,separateStrideFromDetail} from '../src/carousel-wearable-shots.ts';
import {trimBusinessDetails} from '../src/business-details.ts';
import {carouselEvidencePrompt} from '../server/carousel-evidence.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {newProject,importProject} from '../src/model.ts';
import {starterProject,prepareCampaign} from '../src/consumer-campaign.ts';
import {withCreative,creativeContract,carouselText,withCarouselText} from '../src/creative.ts';
import {carouselPlanningBrief,carouselBriefLimit,carouselActionLimit} from '../src/carousel-brief.ts';
import {buildGenerationRequest} from '../src/generation.ts';
import {generationMatchKey} from '../src/generation-match.ts';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';
import {normalizeCarouselPlanning,carouselPlanningPayload,carouselRequests,withCarouselCopy} from '../server/story-carousel.mjs';
import {assistCopy} from '../server/text-assistant.mjs';
import {promptFor} from '../server/openai-image-adapter.mjs';
import {carouselSkillSelection} from '../server/automatic-image-skills.mjs';
import {imageRecipes,imageSkills} from '../src/image-skills.ts';

test('winter coat campaign carries its hook, changing locations and selected treatments into separate card prompts',()=>{
  const p=withCreative({...starterProject('other'),productName:'노스페이스 남성 하이브리드 롱 다운 코트',storyCarousel:true,format:'4:5'},{
    note:'눈 내리는 도심, 맑은 강변 공원, 눈 쌓인 산길. 코트에 달린 후드를 착용. 마지막에 구매하기 버튼.'
  });
  p.productProfile.material='블랙 롱 다운 코트, 가벼운 착용감, 생활방수. 285,000원 · 당일로켓배송';
  const id='a'.repeat(64);
  p.product={name:'coat.png',data:'data:image/png;base64,example',width:1080,height:1350,sha256:id};
  const board=planned(4),brief=carouselPlanningBrief(p);
  const planner=carouselPlanningPayload({targetLocale:'ko',count:'auto',format:p.format,style:'auto',planVersion:3,brief:JSON.stringify(brief),references:[{id,purpose:'subject',image:'data:image/jpeg;base64,/9j/AAAA'}]});
  board.referenceRoles=[{referenceId:id,role:'subject',summary:'검정 코트 전면과 후드.'}];
  for(const skill of imageSkills.filter(skill=>imageRecipes.some(recipe=>recipe.id===skill.id))){
    assert.ok(planner.messages[0].content.includes(skill.description),skill.id);
  }
  const shared='차가운 청회색, 흰 제목, 같은 검정 코트.';
  board.continuity=shared;
  const scenes=['눈 내리는 도심에서 코트 밑단까지 보이는 전신.','맑은 강변 공원에서 갈대가 바람에 기우는 순간.','산길에서 코트에 달린 후드를 올리는 옆모습.','겨울빛 아래 검정 코트 정면.'];
  const titles=['허벅지까지 따뜻하게, 걸음은 가볍게','칼바람은 허리 아래까지 분다','후드를 올리고 허벅지까지 감싸세요','구매하기'];
  const primary=['adcreative','editorial-spread','macro','minimal-poster'];
  board.cards.forEach((card,i)=>Object.assign(card,{scene:scenes[i],caption:titles[i],body:i===3?'겨울 외출을 위한 한 벌\n285,000원 · 당일로켓배송':'',primarySkill:primary[i],referenceIds:[id]}));
  const slots=carouselRequests(normalizeGenerationRequest(buildGenerationRequest(prepareCampaign(p))),board);
  for(const [i,slot] of slots.entries()){
    const rendered=withCarouselCopy(slot),prompt=promptFor(slot);
    assert.equal(rendered.batchDirection.primary,primary[i]);
    assert.ok(prompt.includes(shared)&&prompt.includes(scenes[i])&&prompt.includes(titles[i]));
    assert.equal(rendered.creativeDirection.visual.composition.includes('first read at phone size'),i===0);
    for(const other of scenes.filter((_,index)=>index!==i))assert.ok(!prompt.includes(other));
    for(const fact of ['285,000원','당일로켓배송'])assert.equal(prompt.includes(fact),i===3);
  }
});

const makeProject=()=>{
  let p=starterProject('hospital');
  p={...p,storyCarousel:true,requestedImageCount:8,format:'4:5',productName:'리팅성형외과',
    carouselAction:'마지막에 홈페이지 상담 예약으로 안내해주세요. 할인 약속은 넣지 마세요.',
    productProfile:{...p.productProfile,industryDetail:'병원·의원',material:'첨부 자료의 리프팅 진료를 신뢰감 있게 소개해주세요.'},
    footer:{company:true,contact:true,email:false,website:true},
    copy:{...p.copy,ko:{title:'',description:'',company:'리팅성형외과 서울점',contact:'02-1234-5678',email:'private@example.test',website:'https://clinic.example.test/book'}}};
  return withCreative(p,{note:'의료진과 실제 전후 자료를 강조. 광고 모델은 새롭게. 효과 보장 제외.'});
};
test('long Korean carousel fields survive saving, planning and generation without losing their final instructions',async()=>{
  const detail='가'.repeat(1999)+'🙂'+'나'.repeat(1985)+'\n인물 추가 금지';
  const note='비'.repeat(599)+'🙂'+'길'.repeat(1380)+'\n마지막 장에 예약하기';
  const p=withCarouselText(withCarouselText(makeProject(),'description',detail),'request',note);
  const restored=await importProject(JSON.parse(JSON.stringify(p)));
  assert.equal(carouselText(restored,'description'),detail);
  assert.equal(carouselText(restored,'request'),note);
  const brief=carouselPlanningBrief(restored);
  assert.equal(brief.questions.introduction,detail);
  assert.equal(brief.questions.emphasis,note);
  const request=buildGenerationRequest(prepareCampaign(restored));
  const normalized=normalizeGenerationRequest(request);
  assert.equal(generationMatchKey(request),generationMatchKey(normalized));
  assert.equal(normalized.creativeDirection.additionalInstructions,note);
  const card=withCarouselCopy(carouselRequests(normalized,planned(4))[0]);
  assert.ok(card.creativeDirection.additionalInstructions.includes('인물 추가 금지'));
  assert.deepEqual(withCarouselCopy(card),card);
  assert.equal(carouselText(withCreative(p,{note:'new request'}),'request'),'new request');
  assert.equal(carouselText({...p,productProfile:{...p.productProfile,material:'new facts'}},'description'),'new facts');
  const comparison='100원 / 200원 '+detail.slice(0,3900);
  const compared=await importProject(prepareCampaign(withCarouselText(p,'description',comparison)));
  assert.equal(carouselPlanningBrief(compared).questions.introduction,comparison);
  assert.equal(compared.copy.ko.description,'');
  assert.equal(carouselText(withCarouselText(p,'request','짧은 요청'),'request'),'짧은 요청');
  assert.throws(()=>withCarouselText(p,'request','나'.repeat(2001)));
  assert.throws(()=>withCarouselText(p,'description','나'.repeat(4001)));
});

const planned=count=>({version:3,style:'expert',continuity:'One clinic, purple brand accents, varied composition and clear original source labels.',
  compositionPolicy:'varied',referenceRoles:[],cards:Array.from({length:count},(_,i)=>({
    scene:`Distinct clinic information visual ${i+1}.`,caption:i===count-1?'홈페이지에서 상담 예약하기':`진료 소개 ${i+1}`,
    body:'',purpose:i===0?'hook':i===count-1?'cta':'explain',layout:i%2?'editorial':'immersive',motion:'',
    primarySkill:['adcreative','editorial-spread','minimal-poster','abstract-geometry'][i%4],accentSkills:[],
    composition:i===0?'hero':i===count-1?'closing':i%2?'editorial':'diagram',modelPolicy:'none',referenceIds:[],protectedRegions:[]
  }))});

test('three questions combine the actual selected field, industry and enabled business information',()=>{
  const p=makeProject(),before=structuredClone(p),brief=carouselPlanningBrief(p);
  assert.deepEqual(brief.advertiser,{kind:'service',field:{id:'health',label:'의료·바이오'},industry:{category:'hospital',label:'병원·의원',detail:'병원·의원'}});
  assert.deepEqual(brief.questions,{introduction:p.productProfile.material,emphasis:p.campaign.creative.note,action:p.carouselAction});
  assert.equal(brief.product,'리팅성형외과');
  assert.deepEqual(brief.business,{company:{display:true,value:'리팅성형외과 서울점'},contact:{display:true,value:'02-1234-5678'},email:{display:false},website:{display:true,value:'https://clinic.example.test/book'}});
  assert.equal(JSON.stringify(brief).includes('private@example.test'),false);
  assert.deepEqual(p,before);
  p.locale='en';
  const english=carouselPlanningBrief(p);
  assert.equal(english.advertiser.field.label,'Healthcare & biotech');
  assert.equal(english.advertiser.industry.label,'Hospitals & clinics');
  assert.deepEqual(english.business.company,{display:false});
});

test('project imports preserve the separate action and legacy description/request without adding default facts',async()=>{
  const p=makeProject(),restored=await importProject(JSON.parse(JSON.stringify(p)));
  assert.equal(restored.carouselAction,p.carouselAction);
  assert.equal(restored.productProfile.material,p.productProfile.material);
  assert.equal(restored.campaign.creative.note,p.campaign.creative.note);
  assert.deepEqual(carouselPlanningBrief(restored),carouselPlanningBrief(p));
  const old={...p};delete old.carouselAction;
  const legacy=await importProject(old);
  assert.equal(legacy.carouselAction,undefined);
  assert.equal(carouselPlanningBrief(legacy).questions.action,'');
  assert.equal(carouselPlanningBrief(legacy).questions.emphasis,old.campaign.creative.note);
  for(const action of [null,42,[],{},'x'.repeat(carouselActionLimit+1)]){
    await assert.rejects(importProject({...p,carouselAction:action}),/캐러셀/);
  }
  assert.equal((await importProject({...p,carouselAction:'x'.repeat(carouselActionLimit)})).carouselAction.length,carouselActionLimit);
  assert.equal((await importProject(newProject())).carouselAction,undefined);
});

test('v3 accepts a complete maximum-length business brief while legacy byte limits remain unchanged',()=>{
  const p=makeProject();
  p.productName='P'.repeat(100);p.productProfile.material='"'.repeat(2000);p.campaign.creative.note='"'.repeat(600);p.carouselAction='"'.repeat(400);
  p.copy.ko={title:'',description:'',company:'"'.repeat(80),contact:'"'.repeat(100),email:'"'.repeat(100),website:'"'.repeat(200)};
  p.footer={company:true,contact:true,email:true,website:true};
  const brief=JSON.stringify(carouselPlanningBrief(p));
  assert.ok(brief.length>3200);assert.ok(brief.length<carouselBriefLimit);
  const request={kind:'carousel-plan',requestId:'questions-full-length',targetLocale:'ko',brief,count:10,style:'auto',planVersion:3,references:[]};
  assert.equal(normalizeCarouselPlanning(request).brief,brief);
  assert.equal(normalizeCarouselPlanning({...request,brief:'x'.repeat(carouselBriefLimit)}).brief.length,carouselBriefLimit);
  assert.throws(()=>normalizeCarouselPlanning({...request,brief:'x'.repeat(carouselBriefLimit+1)}),/INVALID_ASSISTANT_REQUEST/);
  assert.throws(()=>normalizeCarouselPlanning({...request,planVersion:undefined,references:undefined,brief:'x'.repeat(3201)}),/INVALID_ASSISTANT_REQUEST/);
  const legacy={kind:'carousel-plan',requestId:'legacy-byte-exact',targetLocale:'en',brief:'One actual product.'};
  assert.equal(JSON.stringify(normalizeCarouselPlanning(legacy)),JSON.stringify(legacy));
});

test('planner instructions connect all inputs to skills and enforce display flags and final-only action',()=>{
  const p=makeProject(),request={kind:'carousel-plan',requestId:'questions-prompt-rules',targetLocale:'ko',brief:JSON.stringify(carouselPlanningBrief(p)),count:8,style:'auto',planVersion:3,references:[]};
  const payload=carouselPlanningPayload(normalizeCarouselPlanning(request)),rules=payload.messages[0].content;
  const input=JSON.parse(payload.messages[1].content[0].text),brief=JSON.parse(input.brief);
  assert.equal(input.count,8);assert.deepEqual(brief,carouselPlanningBrief(p));
  for(const phrase of ['advertiser.kind','advertiser.field','advertiser.industry','all three questions together','per-card skills',
    'questions.introduction','questions.emphasis','questions.action','FINAL card only','display false or empty',
    'do not recover that value from a reference screenshot','Honor an explicit action elsewhere',
    'presence alone does not authorize a CTA'])assert.ok(rules.includes(phrase),phrase);
  assert.equal(payload.response_format.json_schema.schema.properties.cards.minItems,8);
  assert.equal(payload.response_format.json_schema.schema.properties.cards.items.properties.primarySkill.enum.length,180);
  assert.equal(JSON.stringify(payload).includes('private@example.test'),false);
});

test('explicit action reaches final image instructions, skill resolution and retry key with unchanged earlier CTA policy',async()=>{
  const p=makeProject(),brief=JSON.stringify(carouselPlanningBrief(p)),proposal=planned(8);
  let providerCalls=0;
  const result=await assistCopy({request:{kind:'carousel-plan',requestId:'questions-to-image-123',targetLocale:'ko',brief,count:8,style:'auto',planVersion:3,references:[]},apiKey:'mock-key',
    fetchImpl:async(_url,init)=>{
      providerCalls++;const payload=JSON.parse(init.body),input=JSON.parse(payload.messages[1].content[0].text);
      assert.equal(JSON.parse(input.brief).questions.action,p.carouselAction);
      return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(proposal)}}],usage:{prompt_tokens:80,completion_tokens:120}});
    }});
  assert.equal(providerCalls,1);
  const request=buildGenerationRequest(prepareCampaign(p)),normalized=normalizeGenerationRequest(request);
  assert.deepEqual(normalized.creativeDirection.carouselIntent,{version:1,action:p.carouselAction,scope:'final-card-only'});
  assert.equal(generationMatchKey(request),generationMatchKey(normalized));
  const changed=buildGenerationRequest(prepareCampaign({...p,carouselAction:'마지막에 전화 상담을 안내해주세요.'}));
  assert.notEqual(generationMatchKey(request),generationMatchKey(changed));
  const slots=carouselRequests(normalized,result.plan);
  for(const [index,slot] of slots.entries()){
    const effective=withCarouselCopy(slot),last=index===7,selection=carouselSkillSelection(effective),prompt=promptFor(slot);
    assert.equal(effective.creativeDirection.ctaPolicy,last?'customer-requested':'omit');
    assert.equal(effective.creativeDirection.direction.callToAction,last?proposal.cards[index].caption:'');
    assert.equal(effective.creativeDirection.additionalInstructions.includes('CAROUSEL FINAL CARD ONLY'),last);
    if(last)assert.ok(effective.creativeDirection.additionalInstructions.endsWith(p.carouselAction));
    assert.deepEqual(withCarouselCopy(effective),effective);
    assert.equal(selection.primary,proposal.cards[index].primarySkill);
    assert.equal(prompt.includes(p.carouselAction),last);
    assert.equal(prompt.includes('02-1234-5678'),last);assert.equal(prompt.includes('https://clinic.example.test/book'),last);
    assert.equal(prompt.includes('private@example.test'),false);
  }
  const closed=structuredClone(result.plan);closed.cards[7].purpose='closing';
  assert.equal(withCarouselCopy(carouselRequests(normalized,closed)[7]).creativeDirection.ctaPolicy,'omit');
});

test('ordinary advertisements and legacy absent-action requests retain their previous creative contract',()=>{
  const p=makeProject();delete p.carouselAction;
  const legacy=creativeContract(p);
  assert.equal(legacy.carouselIntent,undefined);
  assert.equal(legacy.additionalInstructions,p.campaign.creative.note);
  assert.deepEqual(creativeContract({...p,carouselAction:'   '}),legacy);
  const regular={...p,storyCarousel:false};
  assert.deepEqual(creativeContract({...regular,carouselAction:'Unused carousel draft action'}),creativeContract(regular));
});

test('new plans distinguish automatic, promotional and trust objectives without changing the supplied closing action',()=>{
  const project=makeProject();
  for(const [directionId,objective] of [['brand','auto'],['offer','offer'],['trust','trust']]){
    const brief=carouselPlanningBrief(withCreative(project,{directionId}));
    assert.equal(brief.objective,objective);
    assert.equal(brief.questions.action,project.carouselAction);
  }
});

test('auto-count running shoe campaign allocates offer, benefits and contacts only to their approved cards in the actual provider prompt',()=>{
  const p=starterProject('other');
  const id='a'.repeat(64);
  p.storyCarousel=true;
  p.format='4:5';
  p.product={name:'shoe.png',data:'data:image/png;base64,example',width:1080,height:1350,sha256:id};
  p.productName='나이키 보메로18 GORETEX';
  p.productProfile.material='NIKE 브랜드\n풍부한 쿠셔닝\nGORETEX 산뜻한 통기성\n생활방수로 편안한 주행\n안정적인 반발력\n가격 154,000원\n당일로켓배송';
  p.campaign.creative.note='도심, 한강, 아웃도어에서 남성이 달리는 장면과 운동화 장점, 가격, 당일로켓배송을 강조해주세요. 손으로 신발을 들지 마세요.';
  Object.assign(p.copy.ko,{company:'셀업랩스',contact:'02-1234-5678',email:'info@example.test',website:'https://running.example.test'});
  const input=normalizeCarouselPlanning({requestId:'running-shoe-auto-123',targetLocale:'ko',brief:JSON.stringify(carouselPlanningBrief(p)),format:'4:5',count:'auto',planVersion:3,style:'auto',references:[{id,purpose:'subject',image:'data:image/jpeg;base64,/9j/AAAA'}]});
  const planner=carouselPlanningPayload(input);
  assert.match(planner.messages[0].content,/Problem and solution:.*specific inconvenience.*demonstrate the remedy/);
  assert.equal(planner.response_format.json_schema.schema.properties.cards.items.properties.primarySkill.enum.length,180);
  const plan=planned(4);
  plan.style='story';
  plan.continuity='민트색 러닝화와 형광 노란색 포인트를 유지한다.';
  plan.referenceRoles=[{referenceId:id,role:'subject',summary:'러닝화와 가격 154,000원이 함께 보이는 광고 시안.'}];
  const cards=[
    ['hook','퇴근하고 한강까지 뛰어볼까?','','도심 건널목에서 출발하는 남성 러너.'],
    ['explain','비는 그쳤는데, 길은 아직 젖었다.','','한강 산책로의 물웅덩이 앞에서 보폭을 줄이는 남성.'],
    ['benefit','빗물이 튀는 길에는 생활방수','풍부한 쿠셔닝으로 발밑은 부드럽게.','야외 산책로에서 빗방울이 맺힌 갑피와 밑창을 가까이 보여준다.'],
    ['cta','나이키 보메로18 GORETEX 살펴보기','154,000원 · 당일로켓배송','여백을 둔 스튜디오에서 제품 한 켤레를 보여준다.']
  ];
  plan.cards=plan.cards.map((card,i)=>({...card,purpose:cards[i][0],caption:cards[i][1],body:cards[i][2],scene:cards[i][3],referenceIds:[id]}));
  const request=normalizeGenerationRequest(buildGenerationRequest(prepareCampaign(p)));
  const original=structuredClone(request);
  const slots=carouselRequests(request,plan);
  const contacts=Object.values(p.copy.ko).filter(Boolean);
  for(const [i,slot] of slots.entries()){
    const prompt=promptFor(slot);
    assert.ok(prompt.includes(cards[i][3]));
    assert.ok(prompt.includes(cards[i][1]));
    assert.ok(prompt.includes('손으로 신발을 들지 마세요.'));
    assert.ok(prompt.includes(p.productName));
    for(const [, , ,otherScene] of cards.filter((_,index)=>index!==i))assert.ok(!prompt.includes(otherScene),otherScene);
    for(const fact of ['154,000원','당일로켓배송',...contacts])assert.equal(prompt.includes(fact),i===3,fact+' on card '+(i+1));
    assert.equal(prompt.includes('풍부한 쿠셔닝'),i===2);
    assert.equal(prompt.includes('안정적인 반발력'),false);
    assert.equal(withCarouselCopy(slot).creativeDirection.ctaPolicy,i===3?'customer-requested':'omit');
  }
  assert.deepEqual(request,original);
  assert.equal(withCarouselCopy(request),request);
  for(const fact of ['154,000원','당일로켓배송','안정적인 반발력',...contacts])assert.ok(promptFor(request).includes(fact),fact);
});

test('an offer-led plan renders approved price and delivery only on the opening card and the purchase button only on the closing',()=>{
  const project=starterProject('other');
  project.productName='블랙 롱 다운 코트';
  project.productProfile.material='후드가 달린 블랙 롱 다운 코트. 285,000원, 당일로켓배송.';
  project.product={name:'coat.png',data:'data:image/png;base64,example',width:1080,height:1350,sha256:'a'.repeat(64)};
  project.storyCarousel=true;
  const approved=planned(4);
  const price='285,000원',delivery='당일로켓배송',action='구매하기';
  approved.cards[0].caption=price;
  approved.cards[0].body=delivery;
  approved.cards[3].caption=action;
  approved.cards[3].body='겨울 산책을 위한 롱 다운 코트';
  const request=normalizeGenerationRequest(buildGenerationRequest(prepareCampaign({...project,carouselAction:action})));
  const slots=carouselRequests(request,approved);
  for(const [index,slot] of slots.entries()){
    const rendered=withCarouselCopy(slot);
    const prompt=promptFor(rendered);
    for(const term of [price,delivery])assert.equal(prompt.includes(term),index===0,term);
    assert.equal(rendered.creativeDirection.direction.callToAction,index===3?action:'');
    assert.equal(prompt.includes(action),index===3);
  }
});

test('checked blank company fields stay absent from single ads and carousel planning',()=>{
  for(const storyCarousel of [false,true]){
    const source={...makeProject(),storyCarousel};
    source.footer={company:true,contact:true,email:true,website:true};
    Object.assign(source.copy.ko,{company:' 셀업랩스 ',contact:'  ',email:'',website:'\t'});
    source.productProfile.material='모든 이사 무료 상담\n상담전화 1588-0000';
    const project=trimBusinessDetails(prepareCampaign(source));
    const brief=carouselPlanningBrief(project);
    assert.deepEqual(brief.business,{company:{display:true,value:'셀업랩스'},contact:{display:false},email:{display:false},website:{display:false}});
    const request=buildGenerationRequest(project);
    assert.deepEqual([request.copy.company,request.copy.contact,request.copy.email,request.copy.website],['셀업랩스','','','']);
    assert.match(carouselEvidencePrompt(request),/Unfilled advertiser fields: contact, email, website/);
    assert.match(request.productProfile.material,/상담전화 1588-0000/);
    project.copy.ko.company='  ';
    assert.deepEqual(carouselPlanningBrief(project).business.company,{display:false});
  }
});

test('a still never asks for a running close-up and a second stride phase',()=>{
  const plan=planned(4);
  Object.assign(plan.cards[0],{scene:'가을 강변 — 20대 초반 남성이 출발 직전 서 있다. 옆면 로고를 낮은 각도에서 촬영한다.',modelPolicy:'new',motion:'러너가 앞으로 발을 내딛는다.'});
  Object.assign(plan.cards[2],{scene:'봄 공원 — 러너가 달리며 뒤꿈치 쿠셔닝을 보여준다. 클로즈업된 한쪽 발이 바닥을 찬다.',modelPolicy:'new',motion:'다른 발이 착지한다.',accentSkills:['motion-blur']});
  const brief={product:'러닝화',advertiser:{kind:'product',industry:{detail:'신발'}},questions:{introduction:'남성 러닝화',emphasis:'야외에서 달리는 20대 남성',action:''}};
  const board=separateStrideFromDetail(plan,brief,'ko');
  for(const i of [0,2]){
    assert.equal(board.cards[i].motion,'');assert.doesNotMatch(board.cards[i].scene,/클로즈업|낮은 각도|뒤꿈치 쿠셔닝/);
    assert.equal(board.cards[i].caption,plan.cards[i].caption);
  }
  assert.match(board.cards[0].scene,/출발 전/);assert.match(board.cards[2].scene,/봄 공원.*옆에서 전신/);
  assert.equal(board.cards[2].accentSkills.includes('motion-blur'),false);
});

test('vary runner shots before approval while preserving copy, environment and explicit casting',()=>{
  const id='a'.repeat(64),plan=planned(4);
  plan.referenceRoles=[{referenceId:id,role:'subject',summary:'실제 러닝화 옆면'}];
  const locations=['봄비 내리는 도심','눈 내리는 강변','가을 공원','한겨울 한강'];
  for(const [i,card] of plan.cards.entries()){
    Object.assign(card,{scene:locations[i]+' — 러너가 달리는 전신',purpose:['hook','scene','benefit','cta'][i],
      modelPolicy:'new',referenceIds:[id],protectedRegions:[],motion:'발을 들어 달린다'});
  }
  const brief={advertiser:{kind:'product',industry:{detail:'스포츠 신발'}},product:'나이키 보메로 18 GORE-TEX',
    questions:{introduction:'생활방수 러닝화. 판매가 144,370원',emphasis:'각각의 이미지마다 날씨와 계절을 다르게 표현해주세요. 러닝하는 20대 초반 남자를 표현해주세요.',action:''}};
  const output=balanceRunningShots(plan,brief,'ko');
  assert.deepEqual(output.cards.map(c=>c.modelPolicy),['new','new','none','none']);
  assert.equal(output.cards[2].composition,'detail');assert.equal(output.cards[3].composition,'closing');
  const scenic={...plan,cards:plan.cards.map(card=>({...card,purpose:'scene'}))};
  assert.equal(balanceRunningShots(scenic,brief,'ko').cards[2].modelPolicy,'none');
  assert.deepEqual(output.cards.map(c=>[c.caption,c.body]),plan.cards.map(c=>[c.caption,c.body]));
  assert.deepEqual(output.cards.map(c=>c.scene.split(' — ')[0]),locations);
  assert.equal(output.cards[3].motion,'');assert.equal(plan.cards[3].modelPolicy,'new');
  assert.deepEqual(balanceRunningShots(output,brief,'ko'),output);
  for(const emphasis of ['4장 모두 전신 러너가 달리게 해주세요','마지막 카드에 달리는 남자를 넣어주세요','Show a runner on every card']){
    assert.equal(balanceRunningShots(plan,{...brief,questions:{...brief.questions,emphasis}},'ko'),plan);
  }
  assert.equal(balanceRunningShots({...plan,compositionPolicy:'fixed'},brief,'ko').cards,plan.cards);
  const article=starterProject('other');
  article.productName=brief.product;article.productProfile.material=brief.questions.introduction;
  article.product={name:'shoe.png',data:'data:image/png;base64,example',sha256:id,width:100,height:100};
  const request=normalizeGenerationRequest(buildGenerationRequest(prepareCampaign(article)));
  const slots=carouselRequests(request,output);
  assert.match(promptFor(slots[0]),/shoulder\/pelvis counter-rotation/);
  assert.match(promptFor(slots[0]),/Never turn an ankle/);
  assert.match(promptFor(slots[0]),/keep garments plain/);
  assert.match(promptFor(slots[3]),/unworn product or material detail/);
  assert.doesNotMatch(promptFor(slots[3]),/comfortable mid-stride/);
});
