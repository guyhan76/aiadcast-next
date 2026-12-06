import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {arrangeCarouselOffers,offerLine,preserveCarouselOffers} from '../src/carousel-offers.ts';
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

test('a targeted retail offer can open or close and keeps shipping with an assigned price',()=>{
  const product={...brief,advertiser:{kind:'product'},product:'전용 사료 12kg',questions:{...brief.questions,introduction:'56,050원\n로켓당일배송'}};
  const cards=[{caption:'견종 전용 12kg',body:''},{caption:'원료 살펴보기',body:''},{caption:'한 포대 골라보세요',body:''}];
  const draft={version:3,cards};
  for(const [campaign,index] of [[product,0],[{...product,objective:'trust'},2]]){
    const result=preserveCarouselOffers(draft,campaign,'ko');
    assert.equal(result.cards[index].body,'56,050원\n로켓당일배송');
    assert.equal(result.cards.filter(c=>c.body.includes('56,050원')).length,1);
    assert.deepEqual(preserveCarouselOffers(result,campaign,'ko'),result);
  }
  const staged={...draft,cards:cards.map((c,i)=>i===1?{...c,body:'56,050원'}:c)};
  assert.equal(preserveCarouselOffers(staged,product,'ko').cards[1].body,'56,050원\n로켓당일배송');
  for(const emphasis of ['가격은 마지막 페이지에 표시','3번 카드에서 배송 강조','회원가 조건 적용']){
    assert.deepEqual(preserveCarouselOffers(draft,{...product,questions:{...product.questions,emphasis}},'ko'),draft);
  }
});

test('the opening photograph has two readable supporting offer lines with room for the headline',async()=>{
  for(const [format,height,background] of [['1:1',512,'#f7f7f7'],['4:5',640,'#121212'],['9:16',910,'#ececec']]){
    const ad={...request,output:{locale:'ko',format},batchDirection:{...request.batchDirection,position:1,body:'56,050원\n당일로켓배송'}};
    const base=await sharp({create:{width:512,height,channels:3,background}}).png().toBuffer();
    const result=await typesetCarouselOffers(ad,base);
    const {data,info}=await sharp(result).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const original=await sharp(base).raw().toBuffer();
    const bands=[];
    let previous=-2;
    for(let y=0;y<height;y++){
      const row=y*info.width*3;
      if(data.subarray(row,row+info.width*3).equals(original.subarray(row,row+info.width*3)))continue;
      if(y>previous+1)bands.push([]);
      bands.at(-1).push(y);previous=y;
      assert.ok(data.subarray(row,row+30*3).equals(original.subarray(row,row+30*3)));
      assert.ok(data.subarray(row+400*3,row+512*3).equals(original.subarray(row+400*3,row+512*3)));
    }
    assert.equal(bands.length,2);
    assert.ok(bands[0].length>bands[1].length);
    assert.ok(bands[0].length<512*.068);
    assert.ok(bands[0][0]>height*.65);
    assert.ok(bands[1].at(-1)<height-(format==='9:16'?height*.16:12));
  }
});

test('new photo plans move a supplied price to the opener and keep the stored legacy assignment recoverable',()=>{
  const draft={version:3,cards:Array.from({length:4},(_,i)=>({caption:'카드 '+i,body:'',photoLayout:'original'}))};
  const campaign={...brief,advertiser:{kind:'product'},product:'투톤 시계',questions:{introduction:'판매가 1,511,190원',emphasis:'',action:''}};
  const result=preserveCarouselOffers(draft,campaign,'ko');
  assert.equal(result.cards[2].body,'판매가 1,511,190원');
  assert.equal(result.cards[3].body,'');
  const fresh=arrangeCarouselOffers(result,campaign,'ko');
  assert.deepEqual(fresh.cards.map(card=>card.body),['판매가 1,511,190원','','','']);
});

test('preserve custom placement and conditional terms; keep a two-card offer out of the action button',async()=>{
  const {arrangeCarouselOffers}=await import('../src/carousel-offers.ts');
  const price='293,000원 · 무료배송';
  const cards=[{caption:'첫 향',body:price},{caption:'구매하기',body:price}];
  const input={version:3,cards};
  const campaign={...brief,questions:{introduction:price,emphasis:'',action:''}};
  const result=arrangeCarouselOffers(input,campaign,'ko');
  assert.equal(result.cards[0].body,'293,000원\n무료배송');assert.equal(result.cards[1].body,'');
  assert.deepEqual(arrangeCarouselOffers(result,campaign,'ko'),result);
  for(const extra of [{approvedCopy:{}},{authorPrompt:'원문'},{questions:{...campaign.questions,emphasis:'첫 장과 마지막 장에 가격 반복'}},{questions:{...campaign.questions,introduction:'293,000원 이상 무료배송'}}]){
    assert.equal(arrangeCarouselOffers(input,{...campaign,...extra},'ko'),input);
  }
  const closing={...request,productProfile:{material:price},batchDirection:{...request.batchDirection,purpose:'cta',caption:'구매하기',body:''}};
  assert.equal(unexpectedCardCopy(closing,price),'price');
  assert.equal(unexpectedCardCopy(closing,'무료 배송'),'delivery');
  assert.equal(unexpectedCardCopy(closing,'구매하기'),'');
});

test('on an approved closing card a requested price stays above the invitation without covering the bottom',async()=>{
  for(const [format,height] of [['1:1',512],['4:5',640],['9:16',910]]){
    const ad={...request,output:{locale:'ko',format},batchDirection:{...request.batchDirection,purpose:'cta',body:'293,000원\n무료배송'}};
    const base=await sharp({create:{width:512,height,channels:3,background:'#e8dccf'}}).png().toBuffer();
    const rendered=await typesetCarouselOffers(ad,base);
    const rows=async(image,top,h)=>sharp(image).extract({left:0,top,width:512,height:h}).removeAlpha().raw().toBuffer();
    const bottom=Math.round(height*.80),offer=Math.round(height*.70);
    assert.deepEqual(await rows(rendered,bottom,height-bottom),await rows(base,bottom,height-bottom));
    assert.notDeepEqual(await rows(rendered,offer,bottom-offer),await rows(base,offer,bottom-offer));
  }
});

test('opening offers use only supplied terms and keep conditional and fixed copy intact',()=>{
  const cards=[{caption:'메두사가 시선을 붙드는 순간',body:''},{caption:'결을 따라 흐르는 빛',body:''},{caption:'구매하기',body:''}];
  const draft={version:3,cards};
  for(const input of ['1,511,190원','무료배송','당일배송','']){
    const campaign={...brief,questions:{introduction:'',emphasis:input,action:''}};
    const fresh=arrangeCarouselOffers(draft,campaign,'ko');
    assert.deepEqual(fresh.cards.map(card=>card.body),[input,'','']);
    assert.deepEqual(arrangeCarouselOffers(fresh,campaign,'ko'),fresh);
  }
  for(const condition of ['50,000원 이상 구매 시 무료배송','제주 및 도서산간 배송비 별도','회원가 39,000원']){
    const plan={...draft,cards:cards.map((card,i)=>i===1?{...card,body:condition}:card)};
    assert.equal(arrangeCarouselOffers(plan,{...brief,questions:{introduction:condition,emphasis:'',action:''}},'ko'),plan);
  }
  const fixed={...draft,compositionPolicy:'fixed'};
  assert.equal(arrangeCarouselOffers(fixed,brief,'ko'),fixed);
});

test('a generated later price sentence can move with its meaning and the closing invitation remains',()=>{
  const campaign={...brief,questions:{introduction:'판매가 1,511,190원\n무료배송',emphasis:'',action:''}};
  const draft={version:3,cards:[
    {caption:'12시의 메두사',body:''},
    {caption:'블랙 다이얼',body:'6시 방향의 날짜창.\n한 점의 가격은 1,511,190원입니다.'},
    {caption:'구매하기',body:'무료배송'}
  ]};
  const fresh=arrangeCarouselOffers(draft,campaign,'ko');
  assert.equal(fresh.cards[0].body,'한 점의 가격은 1,511,190원입니다.\n무료배송');
  assert.equal(fresh.cards[1].body,'6시 방향의 날짜창.');
  assert.deepEqual(fresh.cards[2],{caption:'구매하기',body:''});
  assert.deepEqual(arrangeCarouselOffers(fresh,campaign,'ko'),fresh);
});

test('a price already used as an automatic middle headline still moves to the opener',()=>{
  const campaign={...brief,questions:{introduction:'판매가 1,511,190원\n무료배송',emphasis:'',action:''}};
  const draft={version:3,cards:[
    {caption:'12시의 메두사',body:''},
    {caption:'판매가 1,511,190원',body:'6시 방향의 날짜창'},
    {caption:'무료배송 · 구매하기',body:''}
  ]};
  const fresh=arrangeCarouselOffers(draft,campaign,'ko');
  assert.deepEqual(fresh.cards,[{caption:'12시의 메두사',body:'판매가 1,511,190원\n무료배송'},
    {caption:'6시 방향의 날짜창',body:''},{caption:'구매하기',body:''}]);
  assert.deepEqual(arrangeCarouselOffers(fresh,campaign,'ko'),fresh);
});
