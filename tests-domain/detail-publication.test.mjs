import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDetailPageRequest} from '../server/detail-page-planner.mjs';
import {planDirection,buildCampaignPage} from '../server/detail-campaign.mjs';
import {confirmedSpecs} from '../server/detail-publication.mjs';
import {salesFacts,literalSpecs} from '../src/detail-page/publication.ts';
import {accentsFor} from '../src/detail-page/publication-motion.ts';
import {campaignShots} from '../src/detail-page/campaign.ts';
import {renderDetailPage} from '../src/detail-page/render.ts';
import {removeBlock} from '../src/detail-page/edit-fields.ts';

const photo=(n,role='scene')=>({role,id:'p'+n,src:'data:image/jpeg;base64,'+Buffer.from([255,216,255,n,42]).toString('base64')});
const html=page=>renderDetailPage(page,{mode:'static'}).split('<div class="page"')[1];
const rows=pairs=>pairs.map(([label,value],i)=>({key:'f'+i,label,value}));
function fixture(category,subject,finish,topics,facts=[]){
  const concept={ideas:['아침의 준비','손이 닿는 자리','재료의 결'],pick:1,headline:'손에 닿는 질감',motif:'푸른 빛의 반사'};
  const shots=topics.map((topic,i)=>({topic,role:['cover','detail','use','alternate'][i]??'context',
    scene:'사용 구도 '+i,label:'제품 특징 '+i,benefit:'선택 이유 '+i,views:['p1'],treatment:'auto',
    art:{tone:i<2?'ink':'paper',edge:'top',purpose:['opening','evidence','application','ingredients'][i]??'context',
      skills:['through-glass','spot-light']}}));
  const direction={category,subject,item:subject,brand:'',look:'ritual',palette:'midnight',lighting:'새벽빛',
    identity:'윤곽과 크기',referenceOnly:false,makeName:false,concept,shots,publication:{finish}};
  const req={requestId:'dppublish01',productName:subject,category:'detail3/'+category,campaign:{count:shots.length,direction},
    photos:shots.map((_,i)=>photo(i+1)),facts:rows(facts)};
  const copy={hook:'아침을 여는 순간',lead:'손에 닿는 부드러운 결',close:'매일을 위한 준비',action:'상품 구성 고르기',
    safeEdges:shots.map(()=>'none'),captions:shots.slice(1).map((_,i)=>({photoId:'p'+(i+2),title:'빛이 닿는 부분 '+'ABCDEFGHI'[i],line:'저녁에도 살펴볼 자리 '+'ABCDEFGHI'[i]}))};
  return {req,direction,copy,build:()=>buildCampaignPage(normalizeDetailPageRequest(req),copy)};
}
test('real units stay intact under AI naming, screenshots are opt-in, unsupported figures stay out',async()=>{
  const values=salesFacts([{label:'1. 32',value:'9'}],'1. 32:9\n2. 144Hz\n3. 3ms (OD)\n비교 99Hz\n49인치\nVA 패널');
  assert.deepEqual(values.map(f=>f.value),['32:9','144Hz','3ms (OD)','49인치','VA']);
  assert.deepEqual(literalSpecs('144Hz\n165Hz\n무게 추정 218g\n30ml 이상'),[]);
  const {req,direction}=fixture('tech','곡면 모니터','carbon',['promise','width','split']);
  const doc={...photo(2,'original'),text:true};
  const raw=[{id:'p2',literal:'144Hz'},{id:'p1',literal:'49인치'},{id:'p2',literal:'20% 개선'},{id:'p2',literal:'50,000원'}];
  assert.deepEqual(confirmedSpecs(raw,[doc],{facts:[]}),[{label:'주사율',value:'144Hz'}]);
  for(const readSpecs of [true,false]){
    const check=normalizeDetailPageRequest({...req,productName:'가상의 브랜드와 상품명을 지어주세요',checkOnly:true,
      photos:[photo(1,'original'),doc],campaign:{studio:true,publication:true,count:3,readSpecs}});
    const planned=await planDirection(check,async q=>{
      const schema=q.response_format.json_schema.schema.properties;
      assert.equal(!!schema.transcript,readSpecs);
      assert.equal(q.messages[1].content.filter(p=>p.image_url).length,readSpecs?2:1);
      assert.ok(schema.shots.items.properties.topic.enum.includes('split'));
      return JSON.stringify({...direction,brand:'Auria',item:'Arc',finish:'carbon',transcript:raw});
    });
    assert.equal(planned?.specs?.length,readSpecs?1:undefined);
    assert.match(campaignShots(planned)[1].brief,/정면 파노라마/);
    assert.equal(campaignShots(planned)[1].format,'16:9');
  }
});
test('display comparisons are evidence bound and placements survive edits, removals and legacy projects',()=>{
  const f=fixture('tech','와이드 모니터','carbon',['promise','width','split','refresh'],[
    ['화면 비율','32:9'],['화면 분할','PBP'],['주사율','144Hz'],['해상도','DFHD'],['단자','HDMI']]);
  const page=f.build(),out=html(page);
  for(const value of ['32:9','PBP','144Hz','DFHD','HDMI'])assert.equal(out.split(value).length,2);
  assert.match(out,/data-diagram="pair"/);assert.match(out,/data-diagram="range"/);
  const after=html(removeBlock(page,'detail'));
  assert.match(after,/32:9/);assert.doesNotMatch(after,/data-diagram="range"/);
  page.product.facts[0].value='21:9';page.product.facts[1].showInSpec=false;
  assert.doesNotMatch(html(page),/32:9|data-diagram|PBP/);
  delete f.direction.publication;
  assert.doesNotMatch(html(f.build()),/class="pub /);
});
test('beauty palettes retain conditions and ingredients, running materials use their own structure',()=>{
  for(const finish of ['navy','champagne','shell','orchid','ice']){
    const page=fixture('beauty','라온 세럼',finish,['promise','results','texture','formula'],[
      ['수분','+13%'],['윤기','+9%'],['시험 대상','성인 20명'],['판테놀','보습'],['용량','30ml']]).build();
    const out=html(page);
    assert.ok(out.includes('pub-'+finish));assert.match(out,/pub-orbits/);assert.match(out,/pub-ingredients/);
    for(const t of ['+13%','성인 20명','판테놀','30ml'])assert.equal(out.split(t).length,2);
    page.product.facts[2].value=null;
    assert.doesNotMatch(html(page),/pub-orbits/);
  }
  const shoes=fixture('sports','로드 러닝화','track',['promise','construction','stride','fit'],[['갑피','메시'],['드롭','8mm'],['발볼','보통']]);
  assert.match(html(shoes.build()),/pub-components/);
  assert.match(html(shoes.build()),/pub-running/);
  assert.doesNotMatch(html(shoes.build()),/카본|218g/);
});
test('one to ten photos yield at most two distinct accents with priority for meaningful comparisons',()=>{
  const inputs=['promise','width','split','refresh','scene','fit','usage','texture','stride','finish']
    .map(topic=>({topic,diagram:topic==='width'?'range':topic==='split'?'pair':''}));
  for(let n=1;n<=10;n++){
    const selected=accentsFor(inputs.slice(0,n),'scan');
    assert.ok(selected.size<=2 && selected.size>=1);
    assert.equal(selected.size,new Set(selected.values()).size);
    if(n>=3)assert.deepEqual([...selected.values()],['range','pair']);
    const top=inputs.slice(0,n).map(c=>c.topic);
    const out=html(fixture('tech','와이드 모니터','carbon',top).build());
    assert.equal(out.split('<img ').length-1,n);
    assert.doesNotMatch(out,/data-diagram|32:9|PBP/);
  }
});
