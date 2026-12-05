import assert from 'node:assert/strict';
import {test} from 'node:test';
import sharp from 'sharp';
import {preserveCarouselOffers} from '../src/carousel-offers.ts';
import {carouselLettering,typesetCarouselOffers} from '../server/offer-lettering.mjs';
import {withCarouselCopy} from '../server/story-carousel.mjs';
import {requestedContactLine,addContactLine} from '../server/contact-line-edit.mjs';
import {cardReferenceIds} from '../server/carousel-card-policy.mjs';
import {compositeCarouselEvidence,carouselEvidencePrompt} from '../server/carousel-evidence.mjs';

const facts=['모든 이사 무료 상담','이사비용 8만원부터','상담전화 1588-0000'];
const brief={product:facts[0],questions:{introduction:['원룸이사','용달이사','소형이사','보관이사','포장이사',...facts].join('\n'),emphasis:'종류마다 다른 배경에서 남녀 캐릭터가 일하는 모습',action:''},business:{contact:{display:true}}};
const first={caption:'소형이사도 부담 없이',body:'적은 짐에 맞춘 상담 포인트를 간단히 전달한다.'};
const last={caption:'포장이사까지 한 번에 상담',body:'보관과 이사 흐름을 함께 생각하는 고객에게 맞춘 안내 카드.'};
const plan={version:3,cards:[first,last]};
const request=body=>({output:{locale:'ko',format:'4:5'},batchDirection:{role:'story',storyVersion:3,position:2,count:2,body,protectedRegions:[]}});
test('the moving brief becomes approved visible copy without production notes or another planning call',()=>{
  const revised=preserveCarouselOffers(plan,brief,'ko');
  assert.equal(revised.cards[0].body,'');
  assert.deepEqual(revised.cards[1].body.split('\n'),facts);
  assert.deepEqual(preserveCarouselOffers(revised,brief,'ko'),revised);
  assert.equal(plan.cards[0],first);
  assert.deepEqual(carouselLettering(request(revised.cards[1].body)),facts);
});
test('honor hidden contacts, copy exclusions, conditional prices and explicit manual copy',()=>{
  const hidden={...brief,business:{contact:{display:false}}};
  assert.doesNotMatch(preserveCarouselOffers(plan,hidden,'ko').cards[1].body,/1588/);
  assert.equal(preserveCarouselOffers(plan,{...brief,approvedCopy:{title:'x'}},'ko'),plan);
  for(const emphasis of ['전화번호 빼주세요','글씨 없이']){
    assert.equal(preserveCarouselOffers(plan,{...brief,questions:{...brief.questions,emphasis}},'ko'),plan);
    assert.deepEqual(carouselLettering({...request(facts.join('\n')),creativeDirection:{additionalInstructions:emphasis}}),[]);
  }
  const terms={...brief,questions:{...brief.questions,introduction:'3만원부터\n주말 추가요금 별도'}};
  assert.doesNotMatch(preserveCarouselOffers(plan,terms,'ko').cards[1].body,/3만원/);
});
test('exact landing-card facts change the exported PNG and leave the upper artwork intact',async()=>{
  const bytes=await sharp({create:{width:512,height:640,channels:4,background:'white'}}).png().toBuffer();
  const ad=request(facts.join('\n'));
  assert.match(carouselEvidencePrompt(ad),/1588-0000/);
  const result=await compositeCarouselEvidence({request:ad,bytes,prepared:null});
  assert.notDeepEqual(result.bytes,bytes);
  const top=image=>sharp(image).extract({left:0,top:0,width:512,height:320}).raw().toBuffer();
  assert.deepEqual(await top(result.bytes),await top(bytes));
  assert.equal(await typesetCarouselOffers(request('일반 설명'),bytes),bytes);
});
test('literal contact edit preserves all pixels outside the panel and avoids the existing CTA',async()=>{
  const line='상담전화 : 1588-0000';
  assert.equal(requestedContactLine('하단에 "'+line+'" 넣어주세요.'),line);
  for(const other of ['하단에 전화번호를 삭제해주세요','하단에 "'+line+'" 넣고 가격도 바꿔주세요','가로 400mm로 변경'])assert.equal(requestedContactLine(other),undefined);
  const width=512,height=640;
  const bytes=await sharp({create:{width,height,channels:4,background:'#bb9966'}}).png().toBuffer();
  const cta={x:0,y:565,w:width,h:75,text:'포장이사까지 한 번에 상담'};
  const output=await addContactLine({width,height,bytes},line,[cta]);
  for(const [top,h] of [[0,350],[565,75]]){
    const extract=image=>sharp(image).extract({left:0,top,width,height:h}).raw().toBuffer();
    assert.deepEqual(await extract(bytes),await extract(output));
  }
  assert.notDeepEqual(await sharp(bytes).raw().toBuffer(),await sharp(output).raw().toBuffer());
  assert.equal(await addContactLine({width,height,bytes},line,[{...cta,text:line}]),null);
});

test('a product and a booking service keep source prices and qualifications in public card copy',()=>{
  for(const facts of [
    ['판매가 39,000원','무료배송'],
    ['첫 수업 2만원부터','무료 체험','예약문의 02-1234-5678']
  ]){
    const other={...brief,product:'다른 광고',questions:{...brief.questions,introduction:facts.join('\n')}};
    const revised=preserveCarouselOffers(plan,other,'ko');
    assert.deepEqual(revised.cards.at(-1).body.split('\n'),facts);
  }
});
test('a closing contact has one typesetter and the approved plan and CTA remain intact',()=>{
  const ad=request(facts.join('\n'));
  Object.assign(ad.batchDirection,{purpose:'cta',caption:'포장이사까지 한 번에 상담',direction:'approved',composition:'closing',modelPolicy:'none',referenceIds:[],referenceRoles:[],primary:'adcreative',accents:[]});
  ad.productProfile={category:'services',material:''};
  ad.copy={contact:'1588-0000',company:'셀업랩스'};
  const provider=withCarouselCopy(ad);
  assert.equal(provider.copy.description,'');
  assert.equal(provider.copy.contact,undefined);
  assert.equal(provider.copy.title,ad.batchDirection.caption);
  assert.equal(provider.copy.company,'셀업랩스');
  assert.deepEqual(carouselLettering(ad),facts);
});

test('an empty company phone leaves the explicitly written consultation line on its own card',()=>{
  const source={...brief,business:{contact:{display:false}}};
  const preview={version:3,cards:[{caption:'원룸이사',scene:'원룸이사 현장',body:''},
    {caption:'모든 이사 무료 상담',scene:'포장이사 마무리',body:'이사비용 8만원부터.'}]};
  const output=preserveCarouselOffers(preview,source,'ko',true,'이사');
  assert.equal(output.cards[0].caption,'이사비용 8만원부터');
  assert.ok(output.cards[0].body.includes('모든 이사 무료 상담'));
  assert.deepEqual(output.cards[1].body.split('\n'),['포장이사','상담전화 1588-0000']);
  assert.ok(!output.cards[0].body.includes('1588'));
  assert.deepEqual(preserveCarouselOffers(output,source,'ko',true,'이사'),output);
});

test('a closing price inside generated prose becomes an exact typeset line',()=>{
  const body='지금 바로 문의하세요. 이사비용 8만원부터.';
  const result=preserveCarouselOffers({version:3,cards:[{caption:facts[0],body}]},brief,'ko');
  assert.deepEqual(carouselLettering(request(result.cards[0].body)),facts.slice(1));
});

test('the source CTA at the bottom centre remains above the typeset footer at every aspect ratio',async()=>{
  for(const [format,height] of [['1:1',512],['4:5',640],['9:16',910]]){
    const width=512;
    const cta=await sharp({create:{width:200,height:20,channels:4,background:'#ff00ff'}}).png().toBuffer();
    const input=await sharp({create:{width,height,channels:4,background:'white'}}).composite([{input:cta,left:156,top:height-20}]).png().toBuffer();
    const req=request(facts.slice(1).join('\n'));
    req.output.format=format;
    const {data,info}=await sharp(await typesetCarouselOffers(req,input)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.deepEqual([info.width,info.height],[width,height]);
    const centre=Array.from({length:height},(_,y)=>Array.from(data.subarray((y*width+256)*4,(y*width+256)*4+3)).join(','));
    assert.ok(centre.lastIndexOf('255,0,255')>0);
    assert.ok(centre.lastIndexOf('255,0,255')<centre.indexOf('19,38,69'));
  }
});

test('a weather-led running shoe retains exact checkout terms in the finished card',async()=>{
  const terms=['판매가 144,370원','배송 안내: 당일로켓배송'];
  const running={...brief,product:'나이키 보메로 18 GORE-TEX',questions:{
    introduction:['비 오는 날에도 눈이 오는 날에도 화창한 날씨에도','도심, 강변, 공원에서 어떠한 날씨와 장소 가리지 않고','러닝을 즐기고 싶은 사람을 위한 러닝화입니다.','GORE-TEX의 생활방수와 통기성, 풍부한 쿠셔닝과 부드러운 착화감',...terms].join('\n'),
    emphasis:'라임색은 강조할 곳에만 써주세요. 첨부한 운동화의 형태·색상·로고를 유지하고 4계절 모두 착용가능한 GORE-TEX 기능이 중요합니다. 각각의 이미지마다 날씨, 계절, 장소를 다양하게 표현해주세요. 20대 초반 남성이 착용합니다.',action:''}};
  const captions=['비 오는 도심','눈 내리는 강변','화창한 공원','나이키 보메로 18 GORE-TEX 살펴보기'];
  for(const previous of ['',terms.join(' · '),'144,370원 · 당일로켓배송','러닝을 시작하세요.']){
    const input={version:3,cards:captions.map((caption,i)=>({caption,body:i===3?previous:''}))};
    const result=preserveCarouselOffers(input,running,'ko');
    assert.deepEqual(result.cards.slice(0,3),input.cards.slice(0,3));
    const final=result.cards.at(-1);
    assert.equal(final.caption,captions[3]);assert.deepEqual(final.body.split('\n').slice(-2),terms);
    assert.deepEqual(preserveCarouselOffers(result,running,'ko'),result);
    const ad=request(final.body);ad.subjectType='physical-product';
    ad.productProfile={material:running.questions.introduction};ad.creativeDirection={additionalInstructions:running.questions.emphasis};
    Object.assign(ad.batchDirection,{caption:final.caption,direction:'approved',primary:'adcreative',accents:[],referenceIds:[],referenceRoles:[],composition:'closing',modelPolicy:'none'});
    assert.deepEqual(carouselLettering(ad),terms);
    assert.match(withCarouselCopy(ad).batchDirection.direction,/PRODUCT TRADEMARK CONTINUITY/);
    const png=await sharp({create:{width:512,height:640,channels:3,background:'#557588'}}).png().toBuffer();
    const output=await compositeCarouselEvidence({request:ad,bytes:png,prepared:null});
    assert.notDeepEqual(output.bytes,png);assert.equal((await sharp(output.bytes).metadata()).height,640);
  }
  const omit={...running,questions:{...running.questions,emphasis:'가격과 배송 문구는 넣지 마세요.'}};
  assert.equal(preserveCarouselOffers(plan,omit,'ko'),plan);
});
test('product identity can follow a single uploaded subject without borrowing another variant or logo',()=>{
  const src={sha256:'shoe',purpose:'subject'},style={sha256:'style',purpose:'style'};
  const ad={subjectType:'physical-product',source:src,references:[style]};
  const roles=[{referenceId:'shoe',role:'subject'},{referenceId:'style',role:'style'}];
  for(const chosen of [[],['style'],['shoe']]){
    const refs=cardReferenceIds(ad,{referenceIds:chosen},roles);
    assert.equal(refs.filter(id=>id==='shoe').length,1);assert.equal(refs.includes('style'),chosen.includes('style'));
  }
  assert.deepEqual(cardReferenceIds({...ad,references:[{sha256:'second',purpose:'subject'}]},{referenceIds:[]},roles),[]);
  assert.deepEqual(cardReferenceIds(ad,{referenceIds:[],protectedRegions:[{referenceId:'shoe'}]},roles),[]);
});
