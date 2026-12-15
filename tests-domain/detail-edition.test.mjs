import assert from 'node:assert/strict';
import test from 'node:test';
import {buildCampaignPage,planDirection} from '../server/detail-campaign.mjs';
import {campaignShots} from '../src/detail-page/campaign.ts';
import {planEdition,previewEdition,stories,storyFor} from '../src/detail-page/campaign-layout.ts';
import {renderDetailPage} from '../src/detail-page/render.ts';

const roles=['cover','detail','use','alternate','context','finish'];
const offer={price:null,delivery:null,policies:[]};
const request=name=>({requestId:'dp'+'1'.repeat(32),productName:name,category:'fashion',campaign:{count:6},
  photos:[{id:'p1'},{id:'p2'}],description:[],facts:[{key:'width',label:'렌즈 너비',value:'52mm'},
    {key:'private',label:'겉감',value:'비공개 소재',showInSpec:false}],offer});
async function produce(name,preferences={}) {
  const input={...request(name),...preferences};
  const original={category:'fashion',subject:name,makeName:false,referenceOnly:false,brand:'',item:name,identity:'상품 형태 유지',
    lighting:'창가',look:'atelier',palette:'natural',story:'craft',
    shots:roles.map((role,i)=>({role,treatment:'auto',label:'장면 '+role,scene:'장면 연출 '+role,benefit:'확인할 정보 '+role,views:[i%2?'p1':'p2']}))};
  const direction=await planDirection(input,async payload=>{
    const schema=payload.response_format.json_schema.schema.properties;
    assert.ok(schema.story.enum.includes('silhouette'));
    assert.ok(schema.shots.items.properties.treatment.enum.includes('rail'));
    return JSON.stringify(original);
  });
  const shots=direction.shots;
  const photos=shots.map((s,i)=>({id:'p'+(i+1),src:'image-'+s.role,role:'scene',alt:s.label}));
  const page=buildCampaignPage({...input,photos,campaign:{count:6,direction}},{
    hook:'하루의 인상',close:'취향에 맞게',action:'상품 선택하기',
    captions:photos.slice(1).map((p,i)=>({photoId:p.id,title:shots[i+1].role, line:p.alt+'의 차이'})),
  });
  const html=renderDetailPage(page,{mode:'static'}).split('<div class="page"')[1];
  return {page,html,direction};
}

test('같은 패션·같은 팔레트·같은 6컷 기획이어도 착용 인상과 실루엣의 편집과 촬영 순서가 다르다',async()=>{
  const eyewear=await produce('라운드 선글라스');
  const coat=await produce('울 벨트 코트');
  assert.deepEqual(eyewear.page.campaign.roles,roles);
  assert.deepEqual(coat.page.campaign.roles,['cover','use','alternate','detail','context','finish']);
  assert.equal(coat.direction.shots[1].scene,'장면 연출 use');
  assert.deepEqual(coat.direction.shots[1].views,['p2']);
  assert.equal(campaignShots(eyewear.direction)[0].format,'1:1');
  assert.equal(campaignShots(coat.direction)[0].format,'4:5');
  assert.match(eyewear.html,/ed-portrait.*?ed-cover"><figure>/);
  assert.match(eyewear.html,/ed-values"><div><dt>렌즈 너비<\/dt><dd>52mm/);
  assert.match(coat.html,/ed-silhouette.*?ed-cover"><div class="ed-mast"/);
  assert.match(coat.html,/ed-pair.*?image-use.*?image-alternate/);
  assert.doesNotMatch(eyewear.html,/ed-pair/);
  for(const {html,page} of [coat,eyewear]){
    assert.equal((html.match(/<img /g)??[]).length,6);
    assert.doesNotMatch(html,/비공개 소재|확인할 정보|장면 연출/);
    assert.equal(page.blocks.at(-1).type,'buy');
    for(const s of roles) assert.equal(html.split('src="image-'+s+'"').length,2);
  }
  const explicit=await produce('벨트 코트',{sellerRequest:'디테일을 먼저 보여 주세요'});
  assert.deepEqual(explicit.page.campaign.roles,roles);
});

test('이전 편집본은 선택 시에만 재배치하고 id와 사진·카피 연결을 보존한다',async()=>{
  const {page}=await produce('울 코트',{sellerRequest:'이 순서대로'});
  delete page.campaign.edition;
  const before=structuredClone(page);
  const next=previewEdition(page);
  assert.deepEqual(page,before);
  assert.match(renderDetailPage(page),/class="folio-head"/);
  assert.match(renderDetailPage(next),/class="ed ed-silhouette"/);
  assert.deepEqual(next.blocks.map(b=>b.id),['hero','use-p3','use-p4','detail','use-p5','use-p6','spec','buy']);
  for(const block of next.blocks)assert.deepEqual(block,before.blocks.find(b=>b.id===block.id));
  assert.equal(previewEdition(next),next);
});

test('상품별 전개는 임의 CSS를 넣지 않고 1~10장과 서로 다른 사진 배치를 지원한다',()=>{
  for(const story of stories) for(let n=1;n<=10;n++){
    const shots=Array.from({length:n},(_,i)=>({role:i===0?'cover':roles[1+(i-1)%4],treatment:'rail'}));
    const edition=planEdition(story,shots);
    assert.equal(edition.panels.length,n);
    assert.equal(edition.panels.some((v,i)=>i>1 && v===edition.panels[i-1]),false);
  }
  assert.equal(storyFor('fashion','실크 스카프','setting'),'setting');
  assert.equal(storyFor('beauty','립스틱'),'portrait');
  assert.equal(storyFor('sports','러닝화'),'movement');
  assert.equal(storyFor('beauty','세럼'),'routine');
  assert.equal(storyFor('living','테이블'),'setting');
  assert.equal(storyFor('food','샐러드'),'taste');
  assert.equal(storyFor('tech','태블릿'),'method');
  const bad='"><script>';
  assert.ok(!JSON.stringify(planEdition('method',[{role:'cover'},{role:'use'},{role:'alternate',treatment:bad}])).includes(bad));
});
