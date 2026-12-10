import test from 'node:test';
import assert from 'node:assert/strict';
import {carouselRequests,withCarouselCopy} from '../server/story-carousel.mjs';
import {carouselProviderInputs,promptFor} from '../server/openai-image-adapter.mjs';
import {cardReferenceIds,unexpectedCardCopy} from '../server/carousel-card-policy.mjs';
import {starterProject,prepareCampaign} from '../src/consumer-campaign.ts';
import {buildGenerationRequest} from '../src/generation.ts';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';

import {reviewServiceCard} from '../server/contact-line-edit.mjs';
import {carouselBatchReview} from '../server/carousel-review.mjs';
const id='a'.repeat(64);
const contact='1588-0000',price='이사비용 8만원부터',title='모든 이사 무료 상담';
const poster={referenceId:id,role:'subject',summary:'서비스 항목과 가격이 기재된 완성 광고 포스터.'};
const plan={version:3,style:'service',compositionPolicy:'varied',referenceRoles:[poster],
  continuity:'파란 작업복과 밝은 주거 배경. 공개 카피에는 원룸이사, 소형이사, 보관이사, 모든 이사 무료 상담, 이사비용 8만원부터를 반영한다.',
  cards:[['hook',title,'원룸부터 포장이사까지 안내합니다.','hero'],['explain','원룸이사 · 소형이사','좁은 실내에서 짐을 정리합니다.','editorial'],
    ['scene','용달이사 · 보관이사','차량과 보관 공간을 살펴보세요.','detail'],['cta',price,'상담전화 1588-0000','closing']].map(([purpose,caption,body,composition],i)=>({
      purpose,caption,body,composition,scene:['현관에서 작업 준비','원룸에서 가구 정리','창고에서 상자 분류','차량에 상자 적재'][i],
      layout:'immersive',motion:'',primarySkill:'adcreative',accentSkills:[],modelPolicy:'new',referenceIds:[id],protectedRegions:[]}))
};
function requests(){
  const project=starterProject('services');
  project.product={name:'reference.png',data:'data:image/png;base64,test',width:1024,height:1280,sha256:id};
  project.productName=title;project.storyCarousel=true;project.productProfile.industryDetail='이사';
  project.productProfile.material=['원룸이사','소형이사','보관이사','용달이사','포장이사',title,price,'상담전화 '+contact].join('\n');
  project.copy.ko.company='셀업랩스';
  return carouselRequests(normalizeGenerationRequest(buildGenerationRequest(prepareCampaign(project))),plan);
}
test('each service card gets its own approved scene and copy, even when the reference is a finished ad',()=>{
  const slots=requests();
  slots.forEach((slot,i)=>{
    const dispatch=carouselProviderInputs(slot,{sha256:id},[]);
    assert.equal(dispatch.source,null);
    const prompt=promptFor(dispatch.request);
    assert.ok(prompt.includes(plan.cards[i].scene));
    assert.ok(prompt.includes('파란 작업복'));
    assert.ok(!prompt.includes('공개 카피에는'));
    assert.equal(prompt.includes(title),i===0);
    assert.equal(prompt.includes(price),i===3);
    assert.equal(prompt.includes(contact),i===3);
    assert.ok(!prompt.includes('010-5635-6211'));
    const copy=withCarouselCopy(slot).copy;
    for(const key of ['contact','email','website'])assert.ok(!copy[key]);
  });
});
test('isolating a poster preserves actual goods, documentary sources and explicitly retained people',()=>{
  const card=plan.cards[0],service={subjectType:'service'};
  assert.deepEqual(cardReferenceIds({subjectType:'physical-product'},card,[poster]),[id]);
  assert.deepEqual(cardReferenceIds(service,{...card,modelPolicy:'preserve'},[poster]),[id]);
  assert.deepEqual(cardReferenceIds(service,{...card,protectedRegions:[{referenceId:id}]},[poster]),[id]);
  assert.deepEqual(cardReferenceIds(service,card,[{...poster,role:'identity'}]),[id]);
  assert.deepEqual(cardReferenceIds(service,card,[{...poster,summary:'실제 직원과 현장 작업 사진.'}]),[id]);
});
test('output audit rejects the leaked contact strip and repeated campaign headline or price',()=>{
  const slots=requests(),second=slots[1],last=slots[3];
  for(const value of ['010-5635-6211','selluplabs@gmail.com','www.selluplabs.com'])assert.equal(unexpectedCardCopy(slots[0],value),'contact');
  assert.equal(unexpectedCardCopy(second,title),'headline');
  assert.equal(unexpectedCardCopy(second,'8만 원부터'),'price');
  assert.equal(unexpectedCardCopy(second,'18만원부터'),'');
  assert.equal(unexpectedCardCopy(second,'원룸이사 소형이사 용달이사 보관이사 포장이사'),'list');
  assert.equal(unexpectedCardCopy(second,'원룸이사 · 소형이사'),'');
  assert.equal(unexpectedCardCopy(last,'이사비용 8만원부터 상담전화 1588-0000'),'');
  assert.equal(unexpectedCardCopy({...last,batchDirection:{...last.batchDirection,body:'www.example.com'}},'www.example.com'),'contact');
});

test('OCR problems retain each original and its supplier cost for human review without regeneration',async()=>{
  const result={bytes:Buffer.from('unchanged artwork'),cost:{microUsd:64500},carousel:{version:3}};
  const request=requests()[1];
  const read=async text=>reviewServiceCard(request,result,async()=>[{text}]);
  assert.equal(await read('원룸이사 · 소형이사'),result);
  const failed=await reviewServiceCard(request,result,async()=>{throw Error('OCR unavailable');});
  const flagged=await read('010-5635-6211');
  for(const output of [failed,flagged]){
    assert.equal(output.bytes,result.bytes);
    assert.equal(output.cost,result.cost);
  }
  assert.equal(failed.carousel.copyReview,'unreadable');
  assert.equal(flagged.carousel.copyReview,'contact');
  const summary=carouselBatchReview([{state:'running'},{state:'ready',carousel:flagged.carousel}]);
  assert.deepEqual(summary.copyIssues,[{position:2,reason:'contact'}]);
});
