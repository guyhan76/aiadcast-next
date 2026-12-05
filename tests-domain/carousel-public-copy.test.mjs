import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {offerLine,preserveCarouselOffers} from '../src/carousel-offers.ts';
import {unexpectedCardCopy} from '../server/carousel-card-policy.mjs';
import {carouselLettering,typesetCarouselOffers} from '../server/offer-lettering.mjs';

const price='판매가격 56,050원';
const note='56,050원에 12kg 대용량을 선택하고 오늘 주문 흐름을 이어간다.';
const brief={product:'골든리트리버 사료',business:{contact:{display:false}},questions:{introduction:'오리+현미\n판매가격 56,050원\n당일로켓배송',emphasis:'',action:''}};
const plan={version:3,cards:[
  {caption:'골든리트리버 전용 12kg',body:'전연령 건식사료로 한 포대에 넉넉하게.'},
  {caption:'매일의 식사',body:'균형 잡힌 영양 설계와 잘 먹는 식사 시작을 함께 보여준다.'},
  {caption:'오리와 현미',body:'현미 35%. 고품질 단백질과 현미를 함께 보여주며 장점의 이유를 분명히 한다.'},
  {caption:'배합',body:'사료의 장점은 장면보다 원료와 설계 설명으로 확인한다.'},
  {caption:'당일로켓배송으로 바로 챙기세요',body:note}
]};
const request={subjectType:'physical-product',output:{locale:'ko',format:'4:5'},productProfile:{material:brief.questions.introduction},
  batchDirection:{role:'story',storyVersion:3,position:5,count:5,caption:plan.cards[4].caption,body:price,reserveOfferSpace:true}};

test('clean the generated copy before review and keep the actual price once through offer assembly',()=>{
  const cards=preserveCarouselOffers(plan,brief,'ko').cards;
  assert.deepEqual(cards.map(c=>c.body),[plan.cards[0].body,'','현미 35%.','',price]);
  assert.equal(offerLine(note),false);
  assert.deepEqual(carouselLettering({...request,batchDirection:{...request.batchDirection,body:note+'\n'+price}}),[price]);
});
test('manual copy, individual supplied wording, legacy plans and distinct qualified prices survive',()=>{
  for(const field of [{approvedCopy:{title:'직접 작성'}},{authorPrompt:'본문 직접 작성'}]){
    assert.equal(preserveCarouselOffers(plan,{...brief,...field},'ko'),plan);
  }
  assert.equal(preserveCarouselOffers({...plan,version:2},brief,'ko').version,2);
  const qualified='정상가 62,000원 · 회원가 56,050원';
  assert.equal(preserveCarouselOffers({...plan,cards:[{caption:'회원 혜택',body:qualified}]},{...brief,questions:{...brief.questions,introduction:''}},'ko').cards[0].body,qualified);
  assert.equal(preserveCarouselOffers(plan,{...brief,questions:{...brief.questions,introduction:'',emphasis:note}},'ko').cards[4].body,note);
});
test('OCR detects additional price occurrences or direction on products without rejecting authentic markings',()=>{
  assert.equal(unexpectedCardCopy(request,'HACCP '+price),'');
  assert.equal(unexpectedCardCopy(request,price+' / 56050 원'),'price');
  assert.equal(unexpectedCardCopy(request,'매일의 식사 시작을 함께 보여준다.'),'production');
});
test('a single sale price on a quiet background is typeset without a solid footer box',async()=>{
  const bytes=await sharp({create:{width:512,height:640,channels:3,background:'#fafafa'}}).png().toBuffer();
  const result=await typesetCarouselOffers(request,bytes);
  const {data,info}=await sharp(result).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const offset=(615*info.width+160)*info.channels;
  assert.deepEqual([...data.subarray(offset,offset+3)],[250,250,250]);
  assert.ok(data.some(value=>value<100));
});

test('checkout assembly counts the sale price already shown in a headline or a sentence',()=>{
  for(const [caption,body] of [
    ['56,050원에 만나보세요',''],
    ['구매하기','한 포대를 56050 원에 만나보세요.'],
    ['당일로켓배송으로 준비하세요','한 포대를 56,050원에 만나보세요.\n판매가격 56,050원'],
    ['사료 구매하기','56050 원']
  ]){
    const cards=preserveCarouselOffers({...plan,cards:[plan.cards[0],{caption,body}]},brief,'ko').cards;
    const copy=[cards[1].caption,cards[1].body].join('\n');
    assert.equal(copy.match(/56,?050\s*원/gu)?.length,1);
    assert.equal(copy.match(/당일로켓배송/gu)?.length,1);
    assert.equal(cards[1].caption,caption);
  }
  for(const caption of ['다른 용량 156,050원','회원가 56,050원']){
    const cards=preserveCarouselOffers({...plan,cards:[plan.cards[0],{caption,body:''}]},brief,'ko').cards;
    assert.ok(cards[1].body.includes(price));
  }
});

test('a mixed light and dark photo retains its pixels around the outlined price',async()=>{
  const width=512,height=640;
  const photo=await sharp({create:{width,height,channels:3,background:'#fafafa'}})
    .composite([{input:{create:{width:width/2,height,channels:3,background:'#101010'}},left:width/2,top:0}]).png().toBuffer();
  const result=await typesetCarouselOffers(request,photo);
  const {data,info}=await sharp(result).removeAlpha().raw().toBuffer({resolveWithObject:true});
  let darkEdges=0,lightLetters=0;
  for(let y=height-64;y<height;y++)for(let x=0;x<width;x++){
    const offset=(y*width+x)*info.channels;
    const [r,g,b]=data.subarray(offset,offset+3);
    assert.equal(r,g);
    assert.equal(g,b);
    if(x<width/2&&r<80)darkEdges++;
    if(x>=width/2&&r>200)lightLetters++;
  }
  assert.ok(darkEdges>10&&lightLetters>10);
  for(const x of [211,300]){
    assert.equal(data[((height-9)*width+x)*info.channels],x<width/2?250:16);
  }
});
