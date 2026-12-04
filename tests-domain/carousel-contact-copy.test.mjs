import assert from 'node:assert/strict';
import {test} from 'node:test';
import sharp from 'sharp';
import {preserveCarouselOffers} from '../src/carousel-offers.ts';
import {carouselLettering,typesetCarouselOffers} from '../server/offer-lettering.mjs';
import {withCarouselCopy} from '../server/story-carousel.mjs';
import {requestedContactLine,addContactLine} from '../server/contact-line-edit.mjs';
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
