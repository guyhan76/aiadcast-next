import test from 'node:test';
import assert from 'node:assert/strict';
import {parseQuickInput, guessCategory} from '../src/detail-page/quick.ts';
import {storyboard, wantsModel} from '../src/detail-page/storyboard.ts';
import {beautyStyle, beautyLines, beautyFacts, composeBeauty, packLabel} from '../src/detail-page/beauty-direction.ts';
import {renderDetailPage} from '../src/detail-page/render.ts';
import {pictureFields} from '../src/detail-page/edit-fields.ts';
import {normalizeDetailPageRequest, detailPagePlanPayload, mergeReference} from '../server/detail-page-planner.mjs';

const numbers=['+32%','+1.3%','2.8배','+20%','−16%','+30%','+23%','+14%','+2%'];
const description=numbers.map((n,i)=>'피부 지표 '+String.fromCharCode(65+i)+' '+n).join('\n')+
  '\n히알루론산 - 수분 공급\n감초 추출물 - 진정\n시험 기간: 8주\n피부 타입: 건성';
const data=parseQuickInput({name:'수분 세럼',description,request:'한국인 모델 눈가 주름 없이',photos:[]});
const shots=storyboard({name:data.name,request:data.sellerRequest,category:data.category,evidence:description},4);
const photos=['본품',...shots.map(s=>s.label),'참고'].map((alt,i)=>({
  src:'data:image/jpeg;base64,/9j/2Q==',id:'p'+i,alt,role:i===0||i===5?'original':'scene',...(i===5?{text:true}:{})
}));
const facts=data.facts.map((f,i)=>({...f,key:'f'+i,source:'판매자 입력'}));
const page={id:'proof',theme:'ivory-gold',sourceDescription:description,images:photos,
  product:{category:data.category,name:data.name,facts,offer:{policies:[]}},
  blocks:[{id:'hero',type:'hero',image:'p1',title:['윤기 있는 피부']},{id:'spec',type:'spec'},{id:'buy',type:'buy'}]};

test('product families and explicit seller direction choose the campaign, not another product’s copy',()=>{
  for(const [item,style] of [['리페어 세럼','midnight'],['회복 크림','iris'],['골드 오일 세럼','amber'],['듀얼 에센스','water'],['롱웨어 파운데이션','satin']]){
    assert.equal(guessCategory(item),'beauty');
    assert.equal(beautyStyle(item),style);
  }
  assert.equal(beautyStyle('수분 세럼','라일락 톤'),'iris');
  assert.equal(guessCategory('딸기 아이스크림'),'food');
  assert.equal(guessCategory('슬림 모니터'),'tech');
  const tech={...page,product:{...page.product,category:'tech'}};
  assert.equal(composeBeauty(tech),tech);
  assert.deepEqual(beautyLines('사용량 1 ~ 3배\n효과 최대 30%\n할인 가격 50%\n피부결 +3% 이상'),[]);
});

test('model direction, exclusions and still framing are explicit and use the selected scene count',()=>{
  assert.equal(wantsModel(data.sellerRequest),true);
  assert.equal(shots.length,4);
  assert.match(shots[0].brief,/30대 초반/);
  assert.equal(shots[1].label,packLabel);
  assert.match(shots[1].brief,/여백/);
  assert.equal(shots[3].label,'사용 장면');
  const still=storyboard({name:'크림',category:'beauty',request:'모델 없이 제품만',evidence:'윤광'},2);
  assert.equal(still.length,2);
  assert.ok(still.every(s=>s.brief.includes('사람·손·얼굴 금지')));
  assert.ok(!still.some(s=>s.label===packLabel));
});

test('nine measures, conditions and ingredients are separate editable records; no sample values or deleted rows return',()=>{
  const p=composeBeauty(page);
  assert.equal(composeBeauty(p),p);
  const results=p.blocks.find(b=>b.presentation==='measures');
  assert.equal(pictureFields(results)[0].image,'p2');
  assert.deepEqual(beautyFacts(p,results).map(f=>f.value),numbers);
  assert.equal(beautyFacts(p,p.blocks.find(b=>b.presentation==='formula')).length,2);
  assert.equal(beautyFacts(p,p.blocks.find(b=>b.presentation==='notes'))[0].value,'8주');
  const html=renderDetailPage(p,{mode:'static'});
  assert.equal(html.match(/class="b-result /g)?.length,9);
  assert.ok(html.includes('+1.3%')&&!html.includes('+13%'));
  const changed={...p,product:{...p.product,facts:p.product.facts.map(f=>f.key===results.keys[0]?{...f,value:'+7.5%'}:f)}};
  const updated=renderDetailPage(changed,{mode:'static'});
  assert.ok(updated.includes('+7.5%')&&!updated.includes('+32%')&&updated.includes('−16%'));
  const dropped={...p,blocks:p.blocks.filter(b=>b!==results)};
  assert.ok(!renderDetailPage(dropped,{mode:'static'}).includes('+32%'));
});

test('the AI planner reserves the centered shot and keeps reference captures out of the visible scene slots',()=>{
  const request=normalizeDetailPageRequest({requestId:'detail_beauty_test',productName:data.name,category:'detail2/beauty',
    photos,sourceDescription:description,sellerRequest:data.sellerRequest,facts,adConsent:true});
  const brief=JSON.parse(detailPagePlanPayload(request).messages[1].content[0].text);
  assert.equal(brief.artDirection,'미드나이트 블루');
  assert.deepEqual(brief.slots.find(s=>s.id==='scenes').refs,['p3','p4']);
  assert.ok(!brief.slots.flatMap(s=>s.refs??[]).some(id=>['p2','p5'].includes(id)));
  const merged=mergeReference(request,{facts:[{photoId:'p5',label:'주름',value:'-2.1%'},{photoId:'p5',label:'피부 지표 A',value:'+90%'}]});
  assert.equal(merged.facts.at(-1).value,'-2.1%');
  assert.equal(merged.facts.length,request.facts.length+1);
});
