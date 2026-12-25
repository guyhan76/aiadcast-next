import {clinicalSeriesSources,validClinicalSeries,automaticClinicalSeries,validAutomaticClinicalSeries,procedureLabels} from '../src/clinical-carousel.ts';
import {keepAuthoredLines,reviewOpeningCopy} from '../src/carousel-authoring.ts';
import {adFields} from '../src/ad-fields.ts';
import {reviewVenueAddress,reviewIndustryClosing,matchRoomPhotos} from '../src/carousel-brief.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cardReferenceIds} from '../server/carousel-card-policy.mjs';
import {createHash} from 'node:crypto';
import {carouselRecipeIds,validStoryPlan,validStoryReferences,validStoryCrop,carouselPlanWarnings} from '../src/story-carousel.ts';
import {normalizeCarouselPlanning,carouselPlanningPayload,validCarouselBatch,carouselRequests,withCarouselCopy} from '../server/story-carousel.mjs';
import {assistCopy,assistantMaxHoldMicros,TEXT_MAX_HOLD_MICROS} from '../server/text-assistant.mjs';

const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64),foreign='f'.repeat(64);
const inputs=[{id:a,purpose:'subject',image:'data:image/jpeg;base64,/9j/AAAA'},
  {id:b,purpose:'subject',image:'data:image/jpeg;base64,/9j/AAAB'},
  {id:c,purpose:'style',image:'data:image/jpeg;base64,/9j/AAAC'}];
const raw={kind:'carousel-plan',requestId:'directed-plan-123',targetLocale:'ko',brief:'리팅 병원 소개. 제공된 전후 사진과 시점은 유지하고 광고 모델과 배치를 새롭게 구성.',count:8,style:'auto',planVersion:3,references:inputs};
const plan=(count=8)=>({version:3,style:'expert',continuity:'Same actual clinic and restrained purple brand palette. Original clinical photographs remain unchanged.',
  compositionPolicy:'varied',referenceRoles:[{referenceId:a,role:'identity',summary:'Actual doctor portrait supplied by the customer.'},
    {referenceId:b,role:'before-after',summary:'Original paired photographs with a 1-month label.'},
    {referenceId:c,role:'style',summary:'Lighting and typography reference only.'}],
  cards:Array.from({length:count},(_,i)=>({scene:`Distinct approved clinic advertising composition ${i+1}.`,caption:`Approved headline ${i+1}`,body:'',
    purpose:i===0?'hook':i===count-1?'cta':'evidence',layout:i%2?'editorial':'immersive',motion:'',
    primarySkill:['adcreative','editorial-spread','abstract-geometry','macro'][i%4],accentSkills:['studio-key-fill'],
    composition:i===0?'hero':i===count-1?'closing':['comparison','diagram','editorial','detail','gallery'][i%5],
    modelPolicy:'none',referenceIds:i===0?[a,c]:i===count-1?[c]:[b,c],
    protectedRegions:i===0?[{referenceId:a,kind:'identity',crop:{x:50,y:210,width:450,height:460}}]:i===count-1?[]:
      [{referenceId:b,kind:'before-after',crop:{x:50,y:650,width:900,height:220}}]}))});
const generation={mode:'creative',subjectType:'service',source:{sha256:a,purpose:'subject'},references:[{sha256:b,purpose:'subject'},{sha256:c,purpose:'style'}],
  output:{format:'4:5'},copy:{title:'Original copy',description:'Original description'},creativeDirection:{copyMode:'ai',direction:{id:'brand'},ctaPolicy:'omit'}};
const response=proposal=>Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(proposal)}}],usage:{prompt_tokens:120,completion_tokens:100}});

test('shared logo is negotiated, bound to an upload and applied independently of each image reference list',()=>{
  const approved=plan(4);
  approved.campaignLogo={referenceId:c,crop:{x:40,y:20,width:220,height:80}};
  const properties=request=>carouselPlanningPayload(normalizeCarouselPlanning(request)).response_format.json_schema.schema.properties;
  assert.equal(properties(raw).campaignLogo,undefined);
  assert.ok(properties({...raw,campaignArtwork:true}).campaignLogo);
  assert.ok(validCarouselBatch(approved,generation,4));
  for(const {batchDirection} of carouselRequests(generation,approved)){
    assert.deepEqual(batchDirection.campaignLogo,approved.campaignLogo);
    assert.equal(batchDirection.referenceIds.includes(c),false);
    assert.ok(batchDirection.reserveOfferSpace);
  }
  assert.equal(validCarouselBatch({...approved,campaignLogo:{...approved.campaignLogo,referenceId:foreign}},generation,4),false);
  assert.equal(validCarouselBatch({...approved,campaignLogo:null},generation,4),true);
});

test('v3 accepts every supported card count and binds all input references before generation',()=>{
  assert.equal(carouselRecipeIds.length,180);assert.equal(new Set(carouselRecipeIds).size,180);
  for(let count=2;count<=10;count++){
    const approved=plan(count);
    assert.ok(validStoryPlan(approved,count,'auto'));
    assert.ok(validStoryReferences(approved,inputs));
    assert.ok(validCarouselBatch(approved,generation,count));
    assert.equal(validCarouselBatch(approved,{...generation,references:generation.references.slice(1)},count),false);
  }
  assert.equal(validStoryReferences(plan(),inputs.slice(1)),false);
  assert.equal(validStoryReferences(plan(),[...inputs,{id:foreign,purpose:'subject'}]),false);
  assert.equal(validCarouselBatch(plan(),{...generation,references:[{sha256:b,purpose:'style'},generation.references[1]]},8),false);
});

test('v3 service campaigns without photographs keep empty source bindings for every supported count',()=>{
  for(let count=2;count<=10;count++){
    const approved=plan(count);approved.referenceRoles=[];
    approved.cards.forEach(card=>{card.referenceIds=[];card.protectedRegions=[];});
    assert.ok(validStoryPlan(approved,count));assert.ok(validStoryReferences(approved,[]));
    assert.ok(validCarouselBatch(approved,{...generation,source:null,references:[]},count));
    const payload=carouselPlanningPayload({...raw,count,references:[]});
    assert.equal(payload.response_format.json_schema.schema.properties.referenceRoles.maxItems,0);
    assert.equal(payload.response_format.json_schema.schema.properties.cards.items.properties.referenceIds.maxItems,0);
    assert.equal(payload.response_format.json_schema.schema.properties.cards.minItems,count);
    assert.equal(payload.response_format.json_schema.schema.properties.cards.maxItems,count);
  }
});

test('v3 rejects invented skills, foreign evidence, duplicate IDs, unsafe or split-pair crops and style evidence',()=>{
  const invalid=[
    p=>{p.cards[2].primarySkill='made-up-skill';},p=>{p.cards[2].accentSkills=['macro','macro'];},
    p=>{p.cards[2].accentSkills=[p.cards[2].primarySkill];},p=>{p.cards[2].accentSkills=['macro','studio-key-fill','minimal-poster'];},
    p=>{p.cards[2].referenceIds=[foreign];},p=>{p.cards[2].referenceIds=[b,b];},
    p=>{p.cards[2].protectedRegions[0].referenceId=c;},p=>{p.cards[2].protectedRegions[0].referenceId=a;},
    p=>{p.referenceRoles[1].role='model';},p=>{p.referenceRoles[1].role='style';},
    p=>{p.referenceRoles[1].referenceId=a;},p=>{p.referenceRoles[1].summary='';},
    p=>{p.cards[2].protectedRegions[0].crop.width=951;},p=>{p.cards[2].protectedRegions[0].crop.y=-1;},
    p=>{p.cards[2].protectedRegions[0].crop.height=19;},p=>{p.cards[2].protectedRegions[0].crop.x=1.5;},
    p=>{p.cards[2].protectedRegions[0].crop.extra=5;},p=>{p.cards[2].protectedRegions.push(structuredClone(p.cards[2].protectedRegions[0]));},
    p=>{p.cards[2].protectedRegions.push({...structuredClone(p.cards[2].protectedRegions[0]),crop:{x:50,y:650,width:400,height:220}});},
    p=>{delete p.cards[2].modelPolicy;},p=>{p.cards[2].composition='random';},p=>{p.compositionPolicy='anything';}
  ];
  for(const mutate of invalid){const broken=plan();mutate(broken);assert.equal(validStoryPlan(broken),false,mutate.toString());}
  for(const crop of [null,[],{x:0,y:0,width:0,height:1000},{x:0,y:0,width:Infinity,height:1000}])assert.equal(validStoryCrop(crop),false);
  assert.equal(validStoryCrop({x:0,y:0,width:1000,height:1000}),true);
});

test('all-photo normalization is bounded, idempotent and rejects unrecognized or duplicated references',()=>{
  assert.deepEqual(normalizeCarouselPlanning(normalizeCarouselPlanning(raw)),normalizeCarouselPlanning(raw));
  assert.equal(assistantMaxHoldMicros(raw),180000);assert.equal(assistantMaxHoldMicros({kind:'carousel-plan'}),TEXT_MAX_HOLD_MICROS);
  const invalid=[{...raw,planVersion:4},{...raw,photo:inputs[0].image},{...raw,style:undefined},
    {...raw,references:[inputs[0],inputs[0]]},{...raw,references:[{...inputs[0],id:'not-a-hash'}]},
    {...raw,references:[{...inputs[0],purpose:'identity'}]},{...raw,references:[{...inputs[0],image:'https://example.test/photo.jpg'}]},
    {...raw,references:[{...inputs[0],image:'data:image/jpeg;base64,/9j/'+'A'.repeat(260000)}]},
    {...raw,references:[{...inputs[0],extra:'untrusted'}]},{...raw,references:Array(11).fill(inputs[0])}];
  for(const request of invalid)assert.throws(()=>normalizeCarouselPlanning(request),/INVALID_ASSISTANT_REQUEST/);
});

test('v3 planner sees all images and the complete catalog with strict production and evidence fields',()=>{
  const payload=carouselPlanningPayload(normalizeCarouselPlanning(raw));
  assert.equal(payload.response_format.json_schema.name,'story_carousel_v3');
  const schema=payload.response_format.json_schema.schema;
  assert.deepEqual(schema.properties.version.enum,[3]);
  assert.equal(schema.properties.referenceRoles.minItems,inputs.length);
  assert.equal(schema.properties.referenceRoles.maxItems,inputs.length);
  assert.deepEqual(schema.properties.cards.items.properties.primarySkill.enum,carouselRecipeIds);
  assert.deepEqual(payload.messages[1].content.filter(part=>part.type==='image_url').map(part=>part.image_url.url),inputs.map(ref=>ref.image));
  assert.ok(payload.messages[1].content.filter(part=>part.type==='image_url').every(part=>part.image_url.detail==='high'));
  for(const phrase of ['Examine EVERY supplied image','exactly one referenceRoles entry','180 available recipes','COMPLETE before-and-after comparison AS ONE RECTANGLE',
    'original Before/After captions','Never crop a new model as a patient result','distinct fictional ADULT marketing model','fixed only when the customer explicitly asks'])
    assert.ok(payload.messages[0].content.includes(phrase),phrase);
  assert.ok(payload.max_completion_tokens<=6800);
  const noPhotos=carouselPlanningPayload({...raw,references:[]});
  assert.equal(noPhotos.messages[1].content.length,1);
  assert.equal(noPhotos.response_format.json_schema.schema.properties.cards.items.properties.protectedRegions.maxItems,0);
});

test('provider v3 output must match its version, complete reference set and original-purpose binding',async()=>{
  const run=proposal=>assistCopy({request:raw,apiKey:'mock-key',fetchImpl:async()=>response(proposal)});
  assert.deepEqual((await run(plan())).plan,plan());
  const invalid=[];
  const foreignPlan=plan();foreignPlan.referenceRoles[1].referenceId=foreign;
  foreignPlan.cards.slice(1,-1).forEach(card=>{card.referenceIds=[foreign,c];card.protectedRegions[0].referenceId=foreign;});invalid.push(foreignPlan);
  const styleClaim=plan();styleClaim.referenceRoles[2].role='identity';invalid.push(styleClaim);
  const missing=plan();missing.referenceRoles.pop();invalid.push(missing);
  const v2=plan();v2.version=2;delete v2.referenceRoles;delete v2.compositionPolicy;
  v2.cards=v2.cards.map(({scene,caption,body,purpose,layout,motion})=>({scene,caption,body,purpose,layout,motion}));invalid.push(v2);
  for(const proposal of invalid)await assert.rejects(run(proposal),error=>error.code==='PROVIDER_INVALID_RESPONSE');
});

test('only v3 planning receives a longer provider timeout and explicit caller limits take precedence',async()=>{
  const timeouts=[],originalTimeout=AbortSignal.timeout;
  AbortSignal.timeout=ms=>{timeouts.push(ms);return new AbortController().signal;};
  try{
    let calls=0;
    const invoke=(request,proposal,timeoutMs)=>assistCopy({request,apiKey:'mock-key',timeoutMs,
      fetchImpl:async()=>{calls++;return response(proposal);}});
    await invoke(raw,plan());
    await invoke(raw,plan(),1234);
    const legacy={...raw,planVersion:undefined,references:undefined,style:undefined,count:2};
    await invoke(legacy,{continuity:'Same cup.',cards:[{scene:'First scene.',caption:'First.'},{scene:'Last scene.',caption:'Last.'}]});
    assert.deepEqual(timeouts,[90000,1234,45000]);assert.equal(calls,3);
  }finally{AbortSignal.timeout=originalTimeout;}
});

test('concrete per-card direction, evidence and exact approved copy reach generation slots without modifying originals',()=>{
  const approved=plan(),before=structuredClone(generation),slots=carouselRequests(generation,approved);
  for(const [index,slot] of slots.entries()){
    const card=approved.cards[index],direction=slot.batchDirection;
    assert.equal(direction.storyVersion,3);assert.equal(direction.primary,card.primarySkill);assert.deepEqual(direction.accents,card.accentSkills);
    assert.equal(direction.composition,card.composition);assert.equal(direction.modelPolicy,card.modelPolicy);
    assert.deepEqual(direction.referenceIds,card.referenceIds);assert.deepEqual(direction.protectedRegions,card.protectedRegions);
    assert.deepEqual(direction.referenceRoles,approved.referenceRoles);
    assert.equal(withCarouselCopy(slot).copy.title,card.caption);assert.equal(withCarouselCopy(slot).copy.description,card.body);
    assert.equal(withCarouselCopy(slot).creativeDirection.ctaPolicy,index===7?'customer-requested':'omit');
    assert.ok(direction.direction.includes('ORIGINAL SOURCE PHOTOGRAPHS'));
  }
  assert.deepEqual(generation,before);
  const closing=plan();closing.cards[7].purpose='closing';
  assert.equal(withCarouselCopy(carouselRequests(generation,closing)[7]).creativeDirection.ctaPolicy,'omit');
});

test('a running campaign keeps its approved headline, setting and offer on the intended cards',()=>{
  const approved=plan(4);
  approved.continuity='비 오는 도시, 젖은 노면의 반사광, 라임색 포인트';
  const captions=['비가 와도 도시를 달린다','신발 속까지 젖을까 봐','빗물이 튀어도 발걸음은 그대로','구매하기'];
  const purposes=['hook','explain','benefit','cta'];
  const bodies=['','','GORE-TEX 생활방수','144,370원\n당일로켓배송'];
  approved.cards.forEach((card,index)=>Object.assign(card,{caption:captions[index],purpose:purposes[index],body:bodies[index]}));
  const slots=carouselRequests({...generation,subjectType:'physical-product'},approved);
  for(const [index,slot] of slots.entries()){
    const card=withCarouselCopy(slot),final=index===3;
    assert.equal(card.copy.title,captions[index]);
    assert.equal(card.copy.description,bodies[index]);
    assert.ok(card.batchDirection.direction.includes(approved.continuity));
    assert.equal(card.creativeDirection.direction.callToAction,final?'구매하기':'');
    assert.equal(card.batchDirection.direction.includes('exactly once as the closing invitation'),final);
    assert.equal(card.batchDirection.direction.includes('exactly once as the headline'),!final);
    assert.equal(card.creativeDirection.visual.composition.includes('price and delivery separate lines'),final);
    assert.deepEqual(withCarouselCopy(card),card);
  }
});

test('readable review warnings flag repetitive structure or unused evidence without overriding a requested fixed layout',()=>{
  assert.deepEqual(carouselPlanWarnings(plan()),[]);
  const repeated=plan();repeated.cards.forEach(card=>{card.primarySkill='adcreative';card.composition='hero';card.protectedRegions=[];});
  assert.deepEqual(carouselPlanWarnings(repeated),['repeated-composition','unused-before-after']);
  repeated.compositionPolicy='fixed';assert.deepEqual(carouselPlanWarnings(repeated),['unused-before-after']);
});

test('legacy per-card request bytes keep their pre-v3 retry fingerprints',()=>{
  const request={mode:'creative',source:{sha256:a,purpose:'subject'},references:[],output:{format:'4:5'}};
  const v1={continuity:'Same cup.',cards:[{scene:'Coffee first.',caption:'One.'},{scene:'Coffee last.',caption:'Two.'}]};
  const v2={version:2,style:'editorial',continuity:'Same cup.',cards:[
    {scene:'Coffee first.',caption:'One.',body:'',purpose:'hook',layout:'immersive',motion:''},
    {scene:'Coffee last.',caption:'Two.',body:'Explore coffee.',purpose:'cta',layout:'editorial',motion:'Light changes.'}]};
  // Captured from HEAD's pre-v3 carouselRequests output, not recomputed by the implementation under test.
  const expected=['8516626176f8e50a33b766351ab67d6698505c96bbefb3903c133852f7331486',
    '5e7e94a9273fb43756016c7dd664e25350ef90d9cddc1cda66e5168449041e26'];
  [v1,v2].forEach((approved,index)=>assert.equal(createHash('sha256').update(JSON.stringify(carouselRequests(request,approved))).digest('hex'),expected[index]));
});

test('four-card product planning and generation preserve the approved order and copy',()=>{
  const request={...raw,count:4,brief:'휴대용 보온병. 강조할 내용은 잠금 뚜껑. 마지막 행동은 구매하기.'};
  const instructions=carouselPlanningPayload(request).messages[0].content;
  for(const angle of ['Wear or use in context','Function demonstration','Option comparison','Purchase hesitation','Offer first','Problem and solution']){
    assert.ok(instructions.includes(angle),angle);
  }
  assert.doesNotMatch(instructions,/Card 2: spark curiosity/);
  const approved=plan(4);
  const captions=['가방에 넣기 전, 잠그셨나요?','가방 속에서 뚜껑이 열릴까 걱정된다면','잠금 뚜껑을 닫아 보세요','보온병 구매하기'];
  const purposes=['hook','explain','benefit','cta'];
  approved.cards.forEach((card,index)=>Object.assign(card,{caption:captions[index],purpose:purposes[index]}));
  assert.ok(validStoryPlan(approved,4));
  const cards=carouselRequests(generation,approved);
  assert.deepEqual(cards.map(card=>card.batchDirection.purpose),purposes);
  const rendered=cards.map(withCarouselCopy);
  assert.deepEqual(rendered.map(card=>card.copy.title),captions);
  assert.deepEqual(rendered.map(card=>card.creativeDirection.ctaPolicy),['omit','omit','omit','customer-requested']);
});

test('four-card comparisons can keep independent evidence cards and an informational closing in any supported ratio',()=>{
  const approved=plan(4);
  approved.cards[1].purpose='evidence';
  approved.cards[2].purpose='evidence';
  approved.cards[3].purpose='closing';
  approved.cards[3].caption='두 소재의 차이';
  assert.ok(validStoryPlan(approved,4));
  for(const format of ['1:1','4:5','9:16']){
    const cards=carouselRequests({...generation,output:{...generation.output,format}},approved).map(withCarouselCopy);
    assert.deepEqual(cards.map(card=>card.batchDirection.purpose),['hook','evidence','evidence','closing']);
    assert.equal(cards[3].copy.title,'두 소재의 차이');
    assert.ok(cards.every(card=>card.creativeDirection.ctaPolicy==='omit'&&card.batchDirection.direction.includes(format+' carousel card')));
  }
});

test('automatic image count is decided by the plan and all three output ratios retain reference and copy checks',async()=>{
  const {carouselQuantity}=await import('../src/carousel-quantity.ts');
  for(const note of ['자연스럽게 소개해주세요','사진 3장 첨부','4~6장','최대 다섯 장 이내'])assert.equal(carouselQuantity(note),'auto');
  for(const [note,n] of [['캐러셀을 5장으로 만들어줘',5],['일곱 장 부탁해요',7],['Use six slides',6],['사진 3장 첨부, 8장으로 제작',8]])assert.equal(carouselQuantity(note),n);
  assert.throws(()=>carouselQuantity('11장으로 만들어주세요'));
  for(const format of ['1:1','4:5','9:16']){
    const req=normalizeCarouselPlanning({...raw,count:'auto',format});
    const payload=carouselPlanningPayload(req),cards=payload.response_format.json_schema.schema.properties.cards;
    assert.equal(cards.minItems,2);assert.equal(cards.maxItems,10);
    assert.ok(payload.messages[0].content.includes(format));
    assert.equal(cards.items.properties.primarySkill.enum.length,180);
    assert.equal(validStoryPlan(plan(7),'auto','auto'),true);
    assert.equal(validStoryPlan(plan(7),5,'auto'),false);
    assert.equal(validCarouselBatch(plan(7),{...generation,output:{format}},7),true);
  }
  assert.throws(()=>normalizeCarouselPlanning({...raw,count:'auto',format:'16:9'}));
  assert.equal(validCarouselBatch(plan(7),{...generation,output:{format:'2:3'}},7),false);
});

test('review flags recurring purchase terms and repeated body copy across cards without flagging recurring product names',()=>{
  const campaign=plan(4);
  campaign.cards.forEach(card=>{card.caption='나이키 보메로18';});
  campaign.cards[3].body='154,000원 · 당일로켓배송';
  assert.deepEqual(carouselPlanWarnings(campaign),[]);
  campaign.cards[1].caption='가격 154000원';
  assert.ok(carouselPlanWarnings(campaign).includes('repeated-copy'));
  campaign.cards[1].caption='당일 로켓 배송';
  assert.ok(carouselPlanWarnings(campaign).includes('repeated-copy'));
  campaign.cards[1].caption='한강을 달리는 저녁';
  campaign.cards[1].body=campaign.cards[2].body='풍부한 쿠셔닝으로 발밑은 부드럽게.';
  assert.ok(carouselPlanWarnings(campaign).includes('repeated-copy'));
});

test('a worn item uses the matching physical views without borrowing another variant or a poster',()=>{
 const photos=[a,b,c,foreign].map(sha256=>({sha256,purpose:'subject'}));
 const request={subjectType:'physical-product',source:photos[0],references:photos.slice(1)};
 const roles=[a,b,c,foreign].map((referenceId,i)=>({referenceId,role:i===3?'style':'subject',productGroup:[1,1,2,null][i]}));
 const card={modelPolicy:'new',referenceIds:[b],protectedRegions:[]};
 assert.deepEqual(cardReferenceIds(request,card,roles),[b,a]);
 assert.deepEqual(cardReferenceIds(request,{...card,referenceIds:[]},roles),[]);
 assert.deepEqual(cardReferenceIds(request,{...card,referenceIds:[c]},roles),[c]);
 assert.deepEqual(cardReferenceIds(request,card,roles.map(({productGroup,...role})=>role)),[b]);
 const schema=carouselPlanningPayload(normalizeCarouselPlanning({...raw,groupProductViews:true})).response_format.json_schema.schema;
 assert.ok(schema.properties.referenceRoles.items.required.includes('productGroup'));
 const board=plan();board.referenceRoles[0]={referenceId:a,role:'subject',summary:'Side view',productGroup:1};
 board.cards[0].protectedRegions=[];
 assert.equal(validStoryPlan(board,8),true);
 board.referenceRoles[0].role='style';
 assert.equal(validStoryPlan(board,8),false);
});

test('a matched venue address reaches the editable final card and approved generation copy once',async()=>{
  const request={...raw,count:4,brief:JSON.stringify({version:1,product:'한옥호텔 담',questions:{introduction:'',emphasis:'',action:''}})};
  const hotel=plan(4);
  hotel.style='editorial';
  hotel.continuity='같은 한옥 담장과 목재의 따뜻한 색감';
  hotel.referenceRoles=[{referenceId:a,role:'mixed',summary:'한옥호텔 담 입구와 방문 정보'},
    {referenceId:b,role:'subject',summary:'호텔 객실 사진'},{referenceId:c,role:'style',summary:'서체 예시'}];
  ['담장과 입구','중정 전경','객실의 침대','호텔 입구'].forEach((scene,i)=>{
    Object.assign(hotel.cards[i],{scene,referenceIds:[i===2?b:a],protectedRegions:[]});
  });
  hotel.cards.at(-1).caption='한옥호텔 담, 머물 날짜 확인하기';
  hotel.cards.at(-1).body='체크인 15:00 · 체크아웃 11:00';
  const address='서울특별시 종로구 율곡로6길 19';
  const candidate={referenceId:a,streetLine:'대한민국 서울특별시 종로구 '+address};
  const run=async(req,source,board=hotel)=>{
    const proposal=structuredClone(board);
    const ref=proposal.referenceRoles.find(ref=>ref.referenceId===source?.referenceId);
    if(ref)ref.summary+='\n방문 주소: '+source.streetLine;
    const {plan:draft}=await assistCopy({request:req,apiKey:'mock-key',fetchImpl:async()=>response(proposal)});
    return reviewVenueAddress(draft,req.references,JSON.parse(req.brief));
  };
  const guide=req=>carouselPlanningPayload(req).messages[0].content;
  assert.ok(guide(request).includes("'방문 주소: '"));
  const approved=await run(request,candidate);
  assert.ok(!approved.referenceRoles[0].summary.includes(address));
  assert.equal(approved.cards.at(-1).body,address+'\n체크인 15:00 · 체크아웃 11:00');
  const rendered=carouselRequests(generation,approved).map(withCarouselCopy);
  assert.equal(rendered.at(-1).copy.description,approved.cards.at(-1).body);
  assert.ok(rendered.slice(0,-1).every(card=>!card.copy.description.includes(address)));
  assert.deepEqual(await run(request,candidate,approved),approved);
  for(const rejected of [null,{...candidate,referenceId:c},{...candidate,referenceId:foreign},{...candidate,streetLine:'010-1234-5678'}])
    assert.deepEqual(await run(request,rejected),hotel);
  for(const extra of [{authorPrompt:'직접 작성'},{approvedCopy:{title:'승인 문구'}},{questions:{emphasis:'주소는 넣지 마세요'}}]){
    const manual={...request,brief:JSON.stringify({...JSON.parse(request.brief),...extra})};
    assert.ok(!guide(manual).includes('주소:'));
    assert.deepEqual(await run(manual,candidate),hotel);
  }
  assert.deepEqual(await run({...request,brief:JSON.stringify({version:1,questions:{introduction:'주소: 서울 종로구 다른길 10'}})},candidate),hotel);
  const tv={...request,brief:JSON.stringify({version:1,product:'온라인 판매 TV'})};
  assert.deepEqual(await run(tv,null),hotel);
  const edited=structuredClone(approved);
  edited.cards.at(-1).body='체크인 15:00';
  assert.equal(withCarouselCopy(carouselRequests(generation,edited).at(-1)).copy.description,'체크인 15:00');
});

test('hotel comparison uses both photographed rooms and the room closing uses a room instead of an entrance',()=>{
  const board=plan(4),fourth='d'.repeat(64);
  board.referenceRoles=[{referenceId:a,role:'subject',summary:'호텔 외관과 DAAM 간판, 위치 정보'},
    {referenceId:b,role:'subject',summary:'한옥 마루와 정원 통로'},{referenceId:c,role:'subject',summary:'객실 내부와 숙소 소개 문단'},
    {referenceId:fourth,role:'subject',summary:'침구가 정리된 객실 사진과 조식 설명'}];
  const scenes=['골목 입구','중정 통로','침구가 정돈된 객실 내부','아침빛이 들어오는 고요한 객실'];
  const ids=[a,b,fourth,a];
  board.cards.forEach((card,i)=>Object.assign(card,{scene:scenes[i],referenceIds:[ids[i]],protectedRegions:[]}));
  board.cards[2].caption='객실마다 다른 매력';
  const brief={product:'한옥호텔 담',advertiser:{industry:{detail:''}}};
  const result=matchRoomPhotos(board,brief,'ko');
  assert.deepEqual(result.cards.map(card=>card.referenceIds),[[a],[b],[fourth,c],[c]]);
  assert.match(result.cards[2].scene,/나란히/);assert.equal(result.cards[2].composition,'comparison');
  assert.deepEqual(matchRoomPhotos(board,{...brief,authorPrompt:'원본 유지'},'ko'),board);
  assert.deepEqual(matchRoomPhotos(board,{...brief,product:'TV'},'ko'),board);
});

test('each selectable field gets a distinct automatic story and preserves user-authored and approved copy',()=>{
  const directions=new Set();
  for(const field of adFields){
    const brief={version:1,product:'Sample',advertiser:{kind:field.kind,field:{id:field.id},industry:{category:field.items[0].category,detail:field.items[0].ko}}};
    const guide=extra=>carouselPlanningPayload({...raw,brief:JSON.stringify({...brief,...extra})}).messages[0].content;
    const line=guide({}).split('\n').find(line=>line.startsWith('Industry direction for this automatic storyboard:'));
    assert.ok(line,field.id);
    assert.ok(!directions.has(line),field.id);
    directions.add(line);
    for(const extra of [{authorPrompt:'custom'},{approvedCopy:{title:'approved'}}])assert.ok(!guide(extra).includes(line));
  }
});

test('the automatic brief scopes visual evidence and street transcription to the actual campaign',()=>{
  const cases=[
    ['product','electronics','electronics','LG 86인치 TV','',/varying on-screen content/,false],
    ['service','travel','lodging','한옥호텔 담','호텔·숙박',/actual rooms/,true],
    ['service','recruitment','corporate','호텔 직원 채용','직원 채용',/inviting an application/,false],
    ['service','dining','restaurant','출장 케이터링','케이터링',/headcount inquiry/,false],
    ['service','dining','cafe','동네 카페','',/featured dish or drink/,true],
    ['service','digital','services','클라우드 구독','',/actual interface/,false],
    ['product','fashion','shoes','보메로 18','',/medial and lateral/,false],
    ['product','packaging','boxes','택배 상자','',/packed use/,false],
    ['service','health','hospital','치과 진료','',/consultation process/,true]
  ];
  for(const [kind,id,category,product,detail,match,address] of cases){
    const brief={version:1,product,advertiser:{kind,field:{id},industry:{category,detail}}};
    const payload=carouselPlanningPayload({...raw,brief:JSON.stringify(brief)});
    assert.match(payload.messages[0].content,match);
    const schema=payload.response_format.json_schema.schema;
    const pattern=schema.properties.referenceRoles.items.properties.summary.pattern;
    assert.equal(!!pattern,address,product);
    if(address){
      const check=new RegExp(pattern);
      assert.ok(check.test('서울 입구 사진\n방문 주소: 서울특별시 종로구 율곡로6길 19'));
      assert.ok(check.test('Courtyard\nVisit address:'));
      assert.ok(!check.test('Courtyard'));
    }
  }
});


test('title-only venue source is carried into the final action; private and no-CTA plans keep their intent',async()=>{
  const brief={version:1,objective:'auto',product:'한옥호텔 담',questions:{introduction:'',emphasis:'',action:''},
    advertiser:{kind:'service',field:{id:'travel'},industry:{category:'lodging'}}};
  const street='서울특별시 종로구 율곡로6길 19';
  const original=plan(4);
  original.referenceRoles[0].role='mixed';
  original.referenceRoles[0].summary+='\n방문 주소: '+street;
  original.referenceRoles[1].summary+='\n방문 주소:';
  original.referenceRoles[2].summary+='\n방문 주소: 서울 다른길 123';
  const last=original.cards.at(-1);
  Object.assign(last,{purpose:'closing',caption:'따뜻하게 쉬고 싶은 밤',body:'체크인 15:00 · 체크아웃 11:00'});
  const {plan:draft}=await assistCopy({request:{...raw,count:4,brief:JSON.stringify(brief)},apiKey:'mock-key',fetchImpl:async()=>response(original)});
  const located=reviewVenueAddress(draft,inputs,brief);
  const final=reviewIndustryClosing(located,brief,'ko');
  assert.equal(final.cards.at(-1).body,street+'\n'+last.body);
  assert.equal(final.cards.at(-1).caption,'머물 날짜를 확인해 보세요');
  assert.deepEqual(final.cards.slice(0,-1),original.cards.slice(0,-1));
  assert.ok(final.referenceRoles.every(ref=>!ref.summary.includes('방문 주소')));
  assert.equal(withCarouselCopy(carouselRequests(generation,final).at(-1)).creativeDirection.ctaPolicy,'customer-requested');
  for(const extra of [{product:'한옥호텔 담 홍보'},{authorPrompt:'직접 작성'},{approvedCopy:{title:'승인'}},{objective:'trust'},{questions:{action:'CTA 없이'}}]){
    assert.deepEqual(reviewIndustryClosing(located,{...brief,...extra},'ko'),located);
  }
  const vacancy={...brief,product:'개발자 모집',advertiser:{field:{id:'recruitment'},industry:{category:'corporate'}}};
  assert.equal(reviewIndustryClosing(draft,vacancy,'en').cards.at(-1).caption,'Check the role requirements');
});

test('TV opening pairs a sourced benefit and shot; the approved second card gets its own camera direction',()=>{
  const brief=JSON.stringify({version:1,product:'LG 86인치 TV',advertiser:{kind:'product',field:{id:'electronics'},industry:{category:'electronics'}}});
  const guide=carouselPlanningPayload({...raw,brief}).messages[0].content;
  assert.match(guide,/three headline-and-shot pairs/);
  assert.match(guide,/second card will add/);
  assert.match(guide,/permitted accent-color uses/);
  const board=plan(4);
  const title='우리 집 거실이 86인치 영화관으로';
  const notes='1장 — “'+title+'”를 크게 넣어 주세요. 소파와 TV가 함께 보이는 전경.\n2장 — “물방울 하나까지 선명한 4K”를 제목으로 써주세요.';
  Object.assign(board.cards[0],{scene:'소파와 벽걸이 TV가 함께 보이는 거실 전경',caption:'자동 생성된 제목',body:''});
  Object.assign(board.cards[1],{scene:'TV 테두리 한쪽만 보이도록 가까이 촬영. 화면에는 초록 잎 위 물방울.',caption:'물방울 하나까지 선명한 4K'});
  for(const reviewed of [keepAuthoredLines(board,notes),reviewOpeningCopy(board,notes)]){
    assert.equal(reviewed.cards[0].caption,title);
    assert.equal(reviewed.cards[1].scene,board.cards[1].scene);
    assert.ok(validStoryPlan(reviewed,4));
    const cards=carouselRequests({...generation,subjectType:'physical-product'},reviewed).map(withCarouselCopy);
    assert.equal(cards[0].copy.title,title);
    assert.match(cards[1].batchDirection.direction,/frame the physical unit/);
    assert.ok(cards[1].batchDirection.direction.includes(board.cards[1].scene));
    assert.ok(!cards[1].batchDirection.direction.includes(board.cards[0].scene));
    assert.equal(cards[1].creativeDirection.ctaPolicy,'omit');
  }
});

test('automatic opening review preserves explicit wording, unique support and the closing in a two-card story',()=>{
  const board=plan(2);
  Object.assign(board.cards[0],{caption:'A closer look',body:'A closer look.'});
  const reviewed=reviewOpeningCopy(board,'');
  assert.equal(reviewed.cards[0].body,'');
  assert.deepEqual(reviewed.cards[1],board.cards[1]);
  assert.equal(board.cards[0].body,'A closer look.');
  board.cards[0].body='Size and finish shown together.';
  assert.equal(reviewOpeningCopy(board,'2장 — “다른 제목”을 크게 넣어 주세요.'),board);
  assert.equal(reviewOpeningCopy(board,'1장 — “기존 제목”을 크게 넣지 마세요.'),board);
  assert.equal(reviewOpeningCopy(board,'1장 — “제품 A” 표지판을 테이블에 놓으세요.'),board);
  const en=reviewOpeningCopy(board,'Card 1\nHeadline: Your living room, in 4K\nCard 2 — Choose your size');
  assert.equal(en.cards[0].caption,'Your living room, in 4K');
  assert.equal(en.cards[0].body,board.cards[0].body);
  const userEdit={...en,cards:en.cards.map((card,i)=>i===0?{...card,caption:'My final edit'}:card)};
  assert.equal(withCarouselCopy(carouselRequests(generation,userEdit)[0]).copy.title,'My final edit');
});

test('only a package-aware planner can propose an original product crop from an actual product photo',()=>{
 const kinds=options=>carouselPlanningPayload(normalizeCarouselPlanning({...raw,...options})).response_format.json_schema.schema
   .properties.cards.items.properties.protectedRegions.items.properties.kind.enum;
 assert.ok(kinds({protectPackaging:true}).includes('package'));
 assert.ok(!kinds({}).includes('package'));
 assert.ok(!kinds({protectPackaging:true,references:raw.references.filter(ref=>ref.purpose==='style')}).includes('package'));
 const board=plan(4),region=board.cards[0].protectedRegions[0];
 board.referenceRoles[0].role='subject';
 region.kind='package';
 assert.equal(validCarouselBatch(board,{...generation,subjectType:'physical-product'},4),true);
 assert.equal(validCarouselBatch(board,generation,4),false);
 board.referenceRoles[0].role='style';
 assert.equal(validStoryPlan(board,4),false);
});

test('product originals and separate brand and benefit hooks are negotiated with the planner',async()=>{
  const request=normalizeCarouselPlanning({...raw,copyDirection:true,originalProducts:true,count:4});
  const payload=carouselPlanningPayload(request);
  const schema=payload.response_format.json_schema.schema;
  assert.ok(schema.required.includes('copyChoice'));
  assert.ok(schema.properties.cards.items.required.includes('photoLayout'));
  assert.ok(schema.properties.cards.items.properties.protectedRegions.items.properties.kind.enum.includes('accessory'));
  const approved=plan(4);
  approved.referenceRoles[0].role='subject';
  approved.referenceRoles[1].role='mixed';
  for(const card of approved.cards){
    card.photoLayout='original';
    card.referenceIds=[a,b];
    card.protectedRegions=[{referenceId:a,kind:'product',crop:{x:120,y:220,width:500,height:660}},{referenceId:b,kind:'accessory',crop:{x:520,y:550,width:410,height:320}}];
  }
  approved.copyChoice={signature:'베르사체의 열두 시',benefit:'셔츠 소매 아래 드러나는 투톤',lead:'signature',goal:'buy',invitation:'마지막 선택만 남는다'};
  const answer=await assistCopy({request,apiKey:'test',fetchImpl:async()=>response(approved)});
  const {resolveCarouselCopy}=await import('../src/carousel-brief.ts');
  const brief={product:'남성 시계',questions:{introduction:'1,511,190원',emphasis:'',action:''}};
  for(const [goal,action] of [['buy','구매하기'],['consult','상담 신청하기'],['donate','후원하기']]){
    const source={...answer.plan,copyChoice:{...approved.copyChoice,goal}};
    const reviewed=resolveCarouselCopy(source,brief,'ko');
    assert.equal(reviewed.cards[0].caption,'베르사체의 열두 시');
    assert.equal(reviewed.cards.at(-1).caption,action);
    assert.equal(reviewed.copyChoice,undefined);
    assert.equal(validCarouselBatch(reviewed,{...generation,subjectType:'physical-product'},4),true);
    assert.equal(validCarouselBatch(reviewed,generation,4),false);
  }
  for(const change of [{photoLayout:'scene'}, {protectedRegions:[]}, {protectedRegions:[{...approved.cards[0].protectedRegions[0],referenceId:c}]}]){
    const invalid=structuredClone(approved);Object.assign(invalid.cards.at(-1),change);
    assert.equal(validStoryPlan(invalid,4),false);
  }
});

test('clinical sheets bind six distinct pairs and source-specific diagram guides to the requested eight cards',async()=>{
  const refs=Array.from({length:6},(_,i)=>({...inputs[0],id:(i+1).toString().repeat(64)}));
  const brief={version:1,advertiser:{kind:'service',industry:{detail:'성형외과'}},product:'시술 안내',
    questions:{introduction:'8장 캐러셀. 시술별 전후 사진을 사용합니다.',emphasis:'첨부 이미지 01~06을 순서대로 사용하고 화살표 방향·개수를 보존합니다.',action:'마지막에 상담 예약'}};
  const request=normalizeCarouselPlanning({...raw,brief:JSON.stringify(brief),references:refs});
  const payload=carouselPlanningPayload(request),ordered=clinicalSeriesSources(request);
  assert.deepEqual(ordered,refs.map(ref=>ref.id));
  assert.ok(payload.messages[0].content.includes('card 7 = '+refs[5].id));
  const draft=plan(),guides=['one upward mark','two separate vertical and oblique marks','','one diagonal mark','two lateral marks','vertical distance with two endpoints'];
  const crops=refs.map((_,i)=>({x:20+i,y:574+i,width:945,height:395}));
  draft.referenceRoles=refs.map((ref,i)=>({referenceId:ref.id,role:'mixed',summary:'[clinical arrows] '+(guides[i]||'none')+'\nOriginal clinical sheet.'}));
  draft.cards.forEach((card,i)=>{card.referenceIds=i>0&&i<=6?[refs[i-1].id]:[];card.protectedRegions=i>0&&i<=6?[{kind:'before-after',referenceId:refs[i-1].id,crop:crops[i-1]}]:[];card.modelPolicy='new';});
  const review=proposal=>assistCopy({request,apiKey:'mock',fetchImpl:async()=>response(proposal)});
  const {plan:approved}=await review(draft);
  assert.equal(validClinicalSeries(approved,ordered),true);
  const base={...generation,source:{sha256:refs[0].id,purpose:'subject'},references:refs.slice(1).map(ref=>({sha256:ref.id,purpose:'subject'}))};
  assert.ok(validCarouselBatch(approved,base,8));
  const jobs=carouselRequests(base,approved);
  assert.equal(jobs[0].batchDirection.purpose,'hook');assert.equal(jobs.at(-1).batchDirection.purpose,'cta');
  for(let i=0;i<6;i++){
    const rendered=withCarouselCopy(jobs[i+1]),slot=rendered.batchDirection;
    assert.deepEqual(slot.referenceIds,[refs[i].id]);
    assert.deepEqual(slot.protectedRegions,[{referenceId:refs[i].id,kind:'before-after',crop:crops[i]}]);
    assert.equal(slot.modelPolicy,'new');
    assert.ok(slot.direction.includes('"clinicalArrowGuide":'+JSON.stringify(guides[i])));
    assert.equal(rendered.copy.title,draft.cards[i+1].caption);
  }
  for(const breakPlan of [
    p=>{p.cards[2].protectedRegions=[];},
    p=>{p.cards[2].referenceIds=[refs[0].id];},
    p=>{p.referenceRoles[3].summary='No source diagram inspection';},
    p=>{p.referenceRoles[0].role='model';}
  ]){
    const broken=structuredClone(draft);breakPlan(broken);
    assert.equal(validClinicalSeries(broken,ordered),false);
  }
  for(const other of [{...request,count:4},{...request,brief:JSON.stringify({...brief,advertiser:{kind:'product'}})},
    {...request,references:refs.map((ref,i)=>({...ref,purpose:i?'subject':'style'}))}]){
    assert.deepEqual(clinicalSeriesSources(other),[]);
  }
});

test('automatic camera direction uses one shot per card for retail and services and preserves an explicit count',()=>{
  const names=['미니리프팅','투웨이리프팅','미니윤곽술','퀵거상','안면거상','인중축소술'];
  const refs=names.map((_,i)=>({...inputs[0],id:String(i+1).repeat(64)}));
  const brief={version:1,product:'성형외과',advertiser:{kind:'service',industry:{detail:'성형외과'}},
    questions:{introduction:'시술 6가지 소개. 전후 사진은 그대로 사용해 주세요.',action:'상담'},
    sourceProcedureLabels:procedureLabels(names.map((name,i)=>({name:name+'.jpg',sha256:refs[i].id})))};
  const req={...raw,count:'auto',references:refs,copyDirection:true,photoDirection:true};
  const payload=(info,overrides={})=>carouselPlanningPayload(normalizeCarouselPlanning({...req,brief:JSON.stringify(info),...overrides}));
  const cards=data=>data.response_format.json_schema.schema.properties.cards;
  const clinical=payload(brief);
  assert.equal(cards(clinical).minItems,8);assert.equal(cards(clinical).maxItems,8);
  assert.match(clinical.messages[0].content,/complete|original photos and their timing labels/);
  assert.equal(cards(payload(brief,{count:4})).maxItems,4);
  const repeated={...brief,sourceProcedureLabels:Object.fromEntries(refs.map(ref=>[ref.id,names[0]]))};
  const retail={...brief,product:'블랙 스니커즈',advertiser:{kind:'product'},questions:{introduction:'착용감과 밑창을 보여주세요.'}};
  for(const flexible of [repeated,retail,{...brief,questions:{introduction:'전후 사진 없이 시술 소개'}}]){
    const data=payload(flexible);
    assert.equal(cards(data).minItems,2);assert.equal(cards(data).maxItems,10);
    assert.ok(cards(data).items.required.includes('shotNote'));
  }
  assert.doesNotMatch(payload(retail).messages[0].content,/CLINICAL PHOTO INVENTORY/);
  for(const explicit of [{...brief,authorPrompt:'Keep my shot list'},{...brief,approvedCopy:{title:'Approved'}}]){
    assert.equal(cards(payload(explicit)).items.properties.shotNote,undefined);
  }
  const draft=plan(4);draft.cards.forEach((card,i)=>{card.shotNote='Approved shot '+i;});
  assert.equal(validStoryPlan(draft,4),true);
  const rendered=carouselRequests(generation,draft).map(withCarouselCopy);
  rendered.forEach((r,i)=>assert.ok(r.batchDirection.direction.includes('Approved shot '+i)));
  draft.cards[0].shotNote='X'.repeat(121);assert.equal(validStoryPlan(draft,4),false);
  // Unnamed files can use distinct procedure labels read from the sheets.
  const unnamed=automaticClinicalSeries({...req,brief:JSON.stringify({...brief,sourceProcedureLabels:{}})});
  const partial=plan(4);
  partial.referenceRoles=refs.map((ref,i)=>({referenceId:ref.id,role:'mixed',summary:'[clinical arrows] none\n[procedure] '+names[i]}));
  assert.equal(validAutomaticClinicalSeries(partial,unnamed,'ko'),false);
  const full=plan();
  full.referenceRoles=structuredClone(partial.referenceRoles);
  full.cards.forEach((card,i)=>{
    const id=refs[i-1]?.id;
    card.referenceIds=id?[id]:[];
    card.protectedRegions=id?[{referenceId:id,kind:'before-after',crop:{x:0,y:600,width:1000,height:400}}]:[];
    if(id)card.caption=names[i-1];
  });
  assert.equal(validAutomaticClinicalSeries(full,unnamed,'ko'),true);
  full.cards[2].caption=names[0];
  assert.equal(validAutomaticClinicalSeries(full,unnamed,'ko'),false);
  partial.referenceRoles.forEach(ref=>{ref.summary='Multiple views of an unlabelled room';});
  assert.equal(validAutomaticClinicalSeries(partial,unnamed,'ko'),true);
});
