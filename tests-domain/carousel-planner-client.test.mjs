import assert from 'node:assert/strict';
import {test,beforeEach} from 'node:test';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import ts from 'typescript-compiler';

// Execute the real client planner while replacing browser image work and HTTP.
// No test can call the provider, mutate persistent storage or spend credits.
let source=await readFile(new URL('../src/carousel-planner.ts',import.meta.url),'utf8');
source=source
  .replace("import {apiRequest,ApiRequestFailure} from './generation-client';",`class ApiRequestFailure extends Error {code=this.message;} globalThis.carouselApiFailure=ApiRequestFailure;
    const apiRequest=(path,body,signal)=>globalThis.carouselPlanningClient.api(path,body,signal);`)
  .replace("import {dimensionInputHash} from './ai-dimension-display';","const dimensionInputHash=value=>globalThis.carouselPlanningClient.hash(value);")
  .replace("import {betaSession} from './beta-session';","const betaSession=()=>({user:{id:globalThis.carouselPlanningClient.owner}});")
  .replace("import {photoRole} from './photo-roles';","const photoRole=(project,sha256)=>project.referenceRoles?.[sha256]??'subject';")
  .replace("import {loadImage,referenceAssets,type Project} from './model';","const loadImage=async(data)=>({data});const referenceAssets=project=>[project.product,...project.references??[]].filter(Boolean);")
  .replace("import {referenceJpeg} from './reference-jpeg';","const referenceJpeg=image=>image.data;")
  .replace("import {creativeSettings} from './creative';","const creativeSettings=project=>project.campaign.creative;")
  .replace("from './retail-reference-page'",`from ${JSON.stringify(new URL('../src/retail-reference-page.ts',import.meta.url).href)}`)
  .replace("from './clinical-carousel'",`from ${JSON.stringify(new URL('../src/clinical-carousel.ts',import.meta.url).href)}`)
  .replace("from './carousel-authoring'",`from ${JSON.stringify(new URL('../src/carousel-authoring.ts',import.meta.url).href)}`)
  .replace("from './carousel-wearable-shots'",`from ${JSON.stringify(new URL('../src/carousel-wearable-shots.ts',import.meta.url).href)}`)
  .replace("from './carousel-brief'",`from ${JSON.stringify(new URL('../src/carousel-brief.ts',import.meta.url).href)}`)
  .replace("from './story-carousel'",`from ${JSON.stringify(new URL('../src/story-carousel.ts',import.meta.url).href)}`);
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {planCarousel,carouselReadiness}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const approved=(count=4,style='story',references=[])=>({version:3,style,continuity:'Same actual serum bottle and readable dark lettering.',
  compositionPolicy:'varied',referenceRoles:references.map(ref=>({referenceId:ref.id,role:ref.purpose==='style'?'style':'subject',summary:'Supplied reference.'})),
  cards:Array.from({length:count},(_,i)=>({scene:`Scene ${i+1}.`,caption:`Headline ${i+1}.`,body:'',
    purpose:i===0?'hook':i===count-1?'cta':'scene',layout:'immersive',motion:'',primarySkill:['adcreative','editorial-spread','macro','minimal-poster'][i%4],
    accentSkills:[],composition:['hero','editorial','detail','closing'][i%4],modelPolicy:'none',referenceIds:references.map(ref=>ref.id),protectedRegions:[]}))});
const project=()=>({id:'customer-project',locale:'ko',requestedImageCount:4,productName:'실제 세럼',
  productProfile:{category:'beauty',industryDetail:'화장품·스킨케어',material:'제공된 제품을 소개. 사람 없이.'},
  product:{sha256:'a'.repeat(64),data:'data:image/jpeg;base64,/9j/AAAB'},
  references:[{sha256:'b'.repeat(64),data:'data:image/jpeg;base64,/9j/AAAA'}],referenceRoles:{['a'.repeat(64)]:'style',['b'.repeat(64)]:'subject'},
  campaign:{creative:{directionId:'brand',look:'auto',note:'마지막에 제품 보기. 효과 보장 문구 제외.',copyMode:'ai'}},
  copy:{ko:{title:'Generated starting text',description:'Generated description'}}});
beforeEach(()=>{
  const storage=new Map();globalThis.sessionStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
  const state={owner:'owner-a',calls:[],storage,hash:async value=>createHash('sha256').update(value).digest('hex')};
  state.api=async(path,body,signal)=>{state.calls.push({path,body,signal});return {requestId:body.requestId,plan:approved(body.count,body.style==='auto'?'story':body.style,body.references)};};
  globalThis.carouselPlanningClient=state;
});

test('client sends v3 with every original reference ID and purpose, including design references',async()=>{
  const result=await planCarousel(project()),{calls}=globalThis.carouselPlanningClient;
  assert.equal(result.version,3);assert.equal(result.style,'story');assert.equal(calls.length,1);
  const {path,body,signal}=calls[0];assert.equal(path,'/api/assistant');assert.equal(body.style,'auto');
  assert.equal(body.count,4);assert.equal(body.planVersion,3);assert.equal(body.photo,undefined);
  assert.deepEqual(body.references,[{id:'a'.repeat(64),purpose:'style',image:'data:image/jpeg;base64,/9j/AAAB'},
    {id:'b'.repeat(64),purpose:'subject',image:'data:image/jpeg;base64,/9j/AAAA'}]);
  const brief=JSON.parse(body.brief);
  assert.equal(brief.product,'실제 세럼');assert.equal(brief.advertiser.industry.detail,'화장품·스킨케어');
  assert.deepEqual(brief.questions,{introduction:'제공된 제품을 소개. 사람 없이.',emphasis:'마지막에 제품 보기. 효과 보장 문구 제외.',action:''});
  assert.equal(signal.aborted,false);
});

test('explicit count/style and manual wording reach planning without overriding existing media order',async()=>{
  const p=project();p.carouselStyle='seasonal';p.campaign.creative.copyMode='manual';
  p.copy.ko={title:'고객이 쓴 제목',description:'고객이 쓴 설명'};
  const before=structuredClone(p),result=await planCarousel(p,undefined,3),body=globalThis.carouselPlanningClient.calls[0].body;
  assert.equal(result.cards.length,3);assert.equal(result.style,'seasonal');
  assert.deepEqual(JSON.parse(body.brief).approvedCopy,p.copy.ko);assert.deepEqual(p,before);
});

test('request IDs include all photographs and distinguish later-photo changes, style, count and account',async()=>{
  const p=project();await planCarousel(p);await planCarousel(p);
  await planCarousel({...p,carouselStyle:'editorial'});await planCarousel(p,undefined,3);
  await planCarousel({...p,references:[{sha256:'c'.repeat(64),data:'data:image/jpeg;base64,/9j/AAAC'}]});
  globalThis.carouselPlanningClient.owner='owner-b';await planCarousel(p);
  const ids=globalThis.carouselPlanningClient.calls.map(call=>call.body.requestId);
  assert.equal(ids[0],ids[1]);assert.equal(new Set(ids).size,5);
});

test('all three answers, selected industry, visible business facts and display flags invalidate planning',async()=>{
  const p=project(),state=globalThis.carouselPlanningClient;
  p.footer={company:true,contact:true,email:true,website:true};
  p.carouselAction='마지막에 홈페이지에서 더 알아보도록 안내해주세요.';
  p.copy.ko={...p.copy.ko,company:'공식 브랜드',contact:'02-1111-2222',email:'contact@example.test',website:'https://brand.example.test'};
  await planCarousel(p);const baseline=state.calls.at(-1).body,brief=JSON.parse(baseline.brief);
  assert.equal(brief.advertiser.kind,'product');
  assert.deepEqual(brief.questions,{introduction:p.productProfile.material,emphasis:p.campaign.creative.note,action:p.carouselAction});
  for(const field of ['company','contact','email','website'])assert.deepEqual(brief.business[field],{display:true,value:p.copy.ko[field]});
  const mutations=[
    next=>{next.productName='새 제품 이름';},
    next=>{next.productProfile.material+=' 실제 패키지를 중심으로.';},
    next=>{next.campaign.creative.note+=' 색감은 차분하게.';},
    next=>{next.carouselAction='마지막에 전화 상담을 안내해주세요.';},
    next=>{next.productProfile.category='hospital';next.productProfile.industryDetail='병원·의원';},
    next=>{next.productProfile.industryDetail='별도 세부 업종';},
    ...['company','contact','email','website'].map(field=>next=>{next.copy.ko[field]+='-updated';}),
    ...['company','contact','email','website'].map(field=>next=>{next.footer[field]=false;})
  ];
  const ids=new Set([baseline.requestId]);
  for(const mutate of mutations){
    const next=structuredClone(p);mutate(next);await planCarousel(next);
    const body=state.calls.at(-1).body;
    assert.equal(ids.has(body.requestId),false,mutate.toString());ids.add(body.requestId);
    const revised=JSON.parse(body.brief);
    for(const field of ['company','contact','email','website'])if(!next.footer[field]){
      assert.deepEqual(revised.business[field],{display:false});
      assert.equal(body.brief.includes(next.copy.ko[field]),false);
    }
  }
  const hidden=structuredClone(p);hidden.footer.email=false;
  await planCarousel(hidden);const hiddenId=state.calls.at(-1).body.requestId;
  hidden.copy.ko.email='changed-but-still-private@example.test';
  await planCarousel(hidden);assert.equal(state.calls.at(-1).body.requestId,hiddenId);
  assert.equal(state.calls.at(-1).body.brief.includes(hidden.copy.ko.email),false);
  await planCarousel(p);assert.equal(state.calls.at(-1).body.requestId,baseline.requestId);
});

test('malformed or oversized final action fails before any planning request or cached request ID',async()=>{
  for(const carouselAction of [null,123,[],{},'x'.repeat(401)]){
    await assert.rejects(planCarousel({...project(),carouselAction}),/INVALID_ASSISTANT_REQUEST/);
  }
  assert.equal(globalThis.carouselPlanningClient.calls.length,0);
  assert.equal(globalThis.carouselPlanningClient.storage.size,0);
  await planCarousel({...project(),carouselAction:'x'.repeat(400)});
  assert.equal(JSON.parse(globalThis.carouselPlanningClient.calls[0].body.brief).questions.action.length,400);
});

test('wrong style, legacy output or mismatched request IDs are rejected before callers can apply a plan',async()=>{
  const state=globalThis.carouselPlanningClient,p={...project(),carouselStyle:'editorial'};
  state.api=async(_path,body)=>({requestId:body.requestId,plan:approved(body.count,'seasonal')});
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
  state.api=async(_path,body)=>({requestId:body.requestId,plan:{continuity:'Legacy',cards:approved().cards.map(({scene,caption})=>({scene,caption}))}});
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
  state.api=async()=>({requestId:'different-request',plan:approved(4,'editorial')});
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
  state.api=async(_path,body)=>({requestId:body.requestId,plan:approved(4,'editorial',body.references.slice(0,1))});
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
});

test('all ten attached photos are represented and changing the last photo invalidates its planning request',async()=>{
  const p=project();p.product.sha256='f'.repeat(64);p.referenceRoles={['f'.repeat(64)]:'style'};
  p.references=Array.from({length:9},(_,i)=>({sha256:(i+2).toString(16).repeat(64),data:'data:image/jpeg;base64,/9j/AAAA'}));
  await planCarousel(p);const first=globalThis.carouselPlanningClient.calls.at(-1).body;
  assert.equal(first.references.length,10);
  assert.equal(first.references.at(-1).id,'a'.repeat(64));
  p.references[8]={sha256:'c'.repeat(64),data:'data:image/jpeg;base64,/9j/AAAC'};
  await planCarousel(p);const second=globalThis.carouselPlanningClient.calls.at(-1).body;
  assert.notEqual(first.requestId,second.requestId);assert.equal(second.references.at(-1).id,'c'.repeat(64));
});

test('a cached plan for an earlier second photo cannot bind to a changed original with the same preview',async()=>{
  const p=project(),state=globalThis.carouselPlanningClient,previous=await planCarousel(p);
  const originalId=state.calls[0].body.requestId,changed=structuredClone(p);
  changed.references[0].sha256='c'.repeat(64);
  state.api=async(_path,body)=>{
    assert.notEqual(body.requestId,originalId);
    assert.equal(body.references[1].image,p.references[0].data);
    return {requestId:body.requestId,plan:previous};
  };
  await assert.rejects(planCarousel(changed),/INVALID_STORY_PLAN/);
});

test('changing a photo to design-only invalidates planning and forbids reusing its earlier subject classification',async()=>{
  const p=project(),state=globalThis.carouselPlanningClient,previous=await planCarousel(p);
  const originalId=state.calls[0].body.requestId;
  p.referenceRoles[p.references[0].sha256]='style';
  state.api=async(_path,body)=>{
    assert.notEqual(body.requestId,originalId);
    assert.equal(body.references[1].purpose,'style');
    return {requestId:body.requestId,plan:previous};
  };
  await assert.rejects(planCarousel(p),/INVALID_STORY_PLAN/);
});

test('text-only service planning sends an explicit empty reference set at the smallest and largest counts',async()=>{
  const p=project();p.product=null;p.references=[];p.referenceRoles={};
  for(const count of [2,10]){
    const result=await planCarousel(p,undefined,count);
    assert.equal(result.cards.length,count);assert.deepEqual(result.referenceRoles,[]);
    assert.deepEqual(globalThis.carouselPlanningClient.calls.at(-1).body.references,[]);
  }
});

test('v3 client allows all-reference planning to finish within its longer bound without retries',async()=>{
  const timeouts=[],originalTimeout=AbortSignal.timeout;
  AbortSignal.timeout=ms=>{timeouts.push(ms);return new AbortController().signal;};
  try{
    await planCarousel(project());
    assert.deepEqual(timeouts,[110000]);assert.equal(globalThis.carouselPlanningClient.calls.length,1);
  }finally{AbortSignal.timeout=originalTimeout;}
});

test('canceling before or during planning prevents result application while retaining in-flight idempotency',async()=>{
  const before=new AbortController();before.abort();
  await assert.rejects(planCarousel(project(),before.signal),error=>error.name==='AbortError');
  const state=globalThis.carouselPlanningClient;assert.equal(state.calls.length,0);assert.equal(state.storage.size,0);
  const during=new AbortController();
  state.api=async(_path,body,signal)=>{during.abort();assert.equal(signal.aborted,true);return {requestId:body.requestId,plan:approved()};};
  await assert.rejects(planCarousel(project(),during.signal),error=>error.name==='AbortError');
  assert.equal(state.storage.size,1);
});

test('a terminal receipt is not polled again and only an explicit planning action starts a fresh analysis',async()=>{
  const state=globalThis.carouselPlanningClient,original=state.api,p=project(),ids=[];
  state.api=async(_path,body)=>{ids.push(body.requestId);throw new globalThis.carouselApiFailure('PROVIDER_UNCERTAIN');};
  const unknown=await planCarousel(p,undefined,4,undefined,'create').catch(error=>error);
  assert.equal(unknown.message,'CAROUSEL_PLAN_UNCONFIRMED');
  assert.equal(unknown.requestId,ids[0]);
  await assert.rejects(planCarousel(p,undefined,4,undefined,'check'),{message:'CAROUSEL_PLAN_UNCONFIRMED'});
  assert.deepEqual(ids,[unknown.requestId]);
  state.api=original;
  await planCarousel(p,undefined,4,undefined,{restart:unknown.requestId});
  assert.equal(state.calls.length,1);
  assert.notEqual(state.calls[0].body.requestId,unknown.requestId);
  await assert.rejects(planCarousel(p,undefined,4,undefined,{restart:unknown.requestId}),/CAROUSEL_PLAN_CHANGED/);
  assert.equal(state.calls.length,1);
});

test('readiness retries GET only, and a lost planning response reuses the stored request ID',async()=>{
  const state=globalThis.carouselPlanningClient,methods=[],ids=[],input=project(),signal=new AbortController().signal;
  let reads=0;
  state.api=async(path,body)=>{
    methods.push([path,body===undefined?'GET':'POST']);
    if(path==='/api/status'){
      if(++reads===1)throw new DOMException('Timed out','TimeoutError');
      return {generation:{enabled:true}};
    }
    ids.push(body.requestId);
    if(ids.length===1)throw new TypeError('Network connection lost');
    return {requestId:body.requestId,plan:approved(4,body.style==='auto'?'story':body.style,body.references)};
  };
  assert.equal((await carouselReadiness(signal)).generation.enabled,true);
  const pending=await planCarousel(input,signal).catch(e=>e);
  assert.equal(pending.message,'CAROUSEL_PLAN_RECEIPT_PENDING');
  assert.equal(pending.mayRestart,false);
  assert.equal(ids.length,1);
  await planCarousel(input,signal);
  assert.deepEqual(ids,[pending.requestId,pending.requestId]);
  assert.deepEqual(methods,[['/api/status','GET'],['/api/status','GET'],['/api/assistant','POST'],['/api/assistant','POST']]);
});

test('a failed readiness check is bounded, respects cancellation and never starts analysis',async()=>{
  const state=globalThis.carouselPlanningClient,calls=[];
  state.api=async(path,body)=>{calls.push([path,body]);throw new TypeError('offline');};
  await assert.rejects(carouselReadiness(new AbortController().signal),/CAROUSEL_READINESS_UNAVAILABLE/);
  assert.deepEqual(calls,[['/api/status',undefined],['/api/status',undefined]]);
  const controller=new AbortController();
  state.api=async()=>{controller.abort();throw new TypeError('offline');};
  await assert.rejects(carouselReadiness(controller.signal),{name:'AbortError'});
  state.api=async()=>{throw new globalThis.carouselApiFailure('AUTH_REQUIRED');};
  await assert.rejects(carouselReadiness(new AbortController().signal),/AUTH_REQUIRED/);
  assert.equal(state.storage.size,0);
});

test('new watch campaigns keep all four photographic scenes and reuse their planning receipt',async()=>{
  const p=project();p.productName='베르사체 남성용 시계 VE0G00525';p.campaign.creative.note='';
  const state=globalThis.carouselPlanningClient,result=await planCarousel(p),sent=state.calls[0].body;
  assert.equal(sent.protectPackaging,true);
  assert.equal(sent.classifyMotion,true);
  assert.equal(sent.originalProducts,undefined);
  assert.equal(sent.copyDirection,true);
  assert.deepEqual(result.cards.map(c=>c.composition),['hero','editorial','detail','closing']);
  assert.ok(result.cards.every(c=>c.photoLayout===undefined && c.protectedRegions.length===0));
  await planCarousel(p);
  assert.deepEqual(state.calls[1].body,sent);
});

test('a pre-restoration directed receipt reopens with its original identity and source-photo instructions',async()=>{
  const p=project(),state=globalThis.carouselPlanningClient;
  await planCarousel(p);
  const [key]=state.storage.keys();
  assert.ok(key.endsWith('.motion.package.copy-only.photo-direction-v1'));
  state.storage.delete(key);
  state.storage.set(key.replace(/\.copy-only\.photo-direction-v1$/u,'.direction2'),'existing-directed-receipt');
  const resumed=await planCarousel(p),sent=state.calls.at(-1).body;
  assert.equal(sent.requestId,'existing-directed-receipt');
  assert.equal(sent.originalProducts,true);
  assert.equal(sent.copyDirection,true);
  assert.equal(resumed.cards.at(-1).protectedRegions[0].referenceId,'b'.repeat(64));
});

test('restored full-scene receipts keep the old payload and request ID',async()=>{
  const p=project(),state=globalThis.carouselPlanningClient;
  await planCarousel(p);
  const [key]=state.storage.keys();
  state.storage.clear();state.storage.set(key.replace(/\.copy-only\.photo-direction-v1$/u,''),'restored-receipt');
  await planCarousel(p);
  const sent=state.calls.at(-1).body;
  assert.equal(sent.requestId,'restored-receipt');
  assert.equal(sent.copyDirection,undefined);
  assert.equal(sent.originalProducts,undefined);
});

test('automatic perfume copy selects the hook and one product invitation, consolidating the photographed offer',async()=>{
  const p=project(),state=globalThis.carouselPlanningClient;
  p.productName='샤넬 N°5';p.productProfile.material='판매가 293,000원\n무료배송';p.campaign.creative.note='';
  state.api=async(_path,body)=>{
    assert.equal(body.copyDirection,true);assert.equal(body.originalProducts,undefined);
    const plan=approved(4,'story',body.references);
    plan.copyChoice={signature:'왜 하필 N°5였을까?',benefit:'꽃향이 남긴 잔향',lead:'signature',goal:'buy',invitation:'구매하기'};
    plan.referenceRoles[1].summary='동일 제품 판매 페이지. 품절.';
    Object.assign(plan.cards[0],{body:'알데하이드 플로랄 부케.\n293,000원 · 무료배송'});
    Object.assign(plan.cards[1],{caption:'장미와 자스민',body:'앰버 바닐라의 잔향'});
    Object.assign(plan.cards[2],{caption:'금빛 설산',body:'홀리데이 패키지'});
    Object.assign(plan.cards[3],{body:'₩293000 · 무료 배송'});
    return {requestId:body.requestId,plan};
  };
  const result=await planCarousel(p);
  assert.equal(result.cards[0].caption,'왜 하필 N°5였을까?');
  assert.equal(result.cards[0].body,'알데하이드 플로랄 부케.\n판매가 293,000원\n무료배송');
  assert.equal(result.cards[1].body,'앰버 바닐라의 잔향');
  assert.equal(result.cards[2].body,'홀리데이 패키지');
  assert.equal(result.cards[3].caption,'제품 자세히 보기');
  assert.equal(result.cards[3].body,'');
  assert.ok(result.cards.every(card=>!card.photoLayout));
});

test('a fresh watch plan opens with its hook and the supplied price and delivery even when AI placed them on card three',async()=>{
  const watch=project();
  watch.productName='베르사체 메두사 시계';
  const offer='판매가 1,511,190원 · 무료배송';
  watch.productProfile.material='블랙 다이얼과 6시 방향 날짜창.\n'+offer;
  watch.campaign.creative.note='';
  const hook='12시의 메두사, 시선이 머무는 이유';
  const state=globalThis.carouselPlanningClient;
  state.api=async(path,body)=>{
    const plan=approved(body.count,'story',body.references);
    Object.assign(plan.cards[0],{caption:hook,body:'블랙 다이얼과 골드 인덱스'});
    Object.assign(plan.cards[2],{caption:'정확하게 움직이는 쿼츠',body:'쿼츠 무브먼트.\n'+offer});
    plan.cards.at(-1).caption='구매하기';
    return {requestId:body.requestId,plan};
  };
  for(const [note,expectedCard] of [['',0],['4장으로 구성. 고급스러운 분위기',0],['판매가와 배송은 세 번째 장에 표기',2]]){
    watch.campaign.creative.note=note;
    const {cards}=await planCarousel(watch);
    assert.equal(cards[0].caption,hook);
    assert.equal(cards.at(-1).caption,'구매하기');
    for(const term of ['1,511,190원','무료배송']){
      assert.deepEqual(cards.flatMap((card,i)=>[card.caption,card.body].join(' ').includes(term)?[i]:[]),[expectedCard]);
    }
    assert.match(cards[2].body,/쿼츠 무브먼트/);
  }
});

test('short clinic brief binds six named uploads to eight editable cards and protects a pending older receipt',async()=>{
  const p=project(),state=globalThis.carouselPlanningClient;
  const names=['미니리프팅','투웨이리프팅','미니윤곽술','퀵거상','안면거상','인중축소술'];
  const assets=names.map((term,i)=>({name:'private-person_'+term+'.jpg',sha256:String(i+1).repeat(64),data:p.product.data}));
  Object.assign(p,{product:assets[0],references:assets.slice(1),referenceRoles:{},productName:'셀업랩스 성형외과'});
  Object.assign(p.productProfile,{category:'hospital',industryDetail:'성형외과',material:'시술 6가지를 소개하고 상담을 유도해 주세요. 첨부한 전후 사진은 그대로 사용해 주세요.'});
  p.campaign.creative.note='';
  let swap=false;
  state.api=async(_path,body)=>{
    state.calls.push({body});
    const plan=approved(8,'service',body.references);
    plan.referenceRoles=assets.map((a,i)=>({referenceId:a.sha256,role:'mixed',summary:'[clinical arrows] none\n[procedure] '+names[i]}));
    plan.cards.forEach((c,i)=>{
      c.referenceIds=[];c.shotNote=i===0?'오른쪽에 볼을 짚은 모델.':'여백을 두고 촬영.';
      if(i===0||i===7)return;
      const id=assets[i-1].sha256;
      Object.assign(c,{caption:swap&&i===2?names[0]:names[i-1],referenceIds:[id],protectedRegions:[{referenceId:id,kind:'before-after',crop:{x:0,y:600,width:1000,height:400}}]});
    });
    return {requestId:body.requestId,plan};
  };
  const board=await planCarousel(p,undefined,'auto');
  const sent=state.calls[0].body;
  assert.equal(sent.photoDirection,true);assert.equal(sent.count,'auto');
  assert.deepEqual(Object.values(JSON.parse(sent.brief).sourceProcedureLabels),names);
  assert.equal(sent.brief.includes('private-person'),false);
  assert.equal(board.cards.length,8);assert.match(board.cards[0].scene,/볼을 짚은 모델/);
  assert.ok(board.cards.every(c=>!Object.hasOwn(c,'shotNote')));
  swap=true;
  await assert.rejects(planCarousel(p,undefined,'auto'),/CLINICAL_SOURCE_UNCONFIRMED/);
  assert.equal(state.calls[1].body.requestId,sent.requestId);
  const [newKey]=state.storage.keys();
  state.storage.clear();state.storage.set(newKey.split('.photo-direction-v1')[0],'receipt-before-auto-shots');
  await planCarousel(p,undefined,'auto');
  const old=state.calls.at(-1).body;
  assert.equal(old.requestId,'receipt-before-auto-shots');assert.equal(old.photoDirection,undefined);
  assert.equal(JSON.parse(old.brief).sourceProcedureLabels,undefined);
});
