import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCampaignPage,planDirection} from '../server/detail-campaign.mjs';
import {normalizeDetailPageRequest} from '../server/detail-page-planner.mjs';
import {campaignShots} from '../src/detail-page/campaign.ts';
import {productionBrief} from '../src/detail-page/shoot.ts';
import {cleanDraftLabels,interruptedCampaign} from '../src/detail-page/interrupted-campaign.ts';
import {photoDraft} from '../src/detail-page/photo-draft.ts';
import {renderDetailPage} from '../src/detail-page/render.ts';
import {sampleStyle} from '../src/detail-page/reference-style.ts';

const direction={
  category:'tech',subject:'와이드 곡면 모니터',item:'Horizon R',brand:'Demo',makeName:true,referenceOnly:true,
  look:'performance',story:'movement',palette:'midnight',identity:'검은 베젤과 금속 받침',lighting:'차가운 측광',
  concept:{ideas:['속도감','책상 위의 화면','곡선'],pick:0,motif:'야간 도로의 빛',headline:'기획 내부 문장'},
  shots:['cover','detail','use'].map((role,i)=>({
    role,views:['p1'],scene:['정면 전경','중앙의 실제 제품, 화면 위 숫자와 비율 표기가 읽히게 촬영','눈높이에서 보는 경기'][i],
    benefit:'참고용 '+i,label:['와이드','150cm 스케일','240Hz 주사율'][i],
    art:{purpose:['opening','evidence','experience'][i],tone:'ink',edge:'none',skills:['studio-key-fill']},
  })),
};
const sources=[1,2,3].map(n=>'data:image/jpeg;base64,'+Buffer.from([255,216,255,n,42]).toString('base64'));
const photos=sources.map((src,i)=>({src,id:'p'+(i+1),role:'scene'}));
const id='dd'+'1'.repeat(32);
const markup=page=>renderDetailPage(page,{mode:'static'}).split('<div class="page"')[1];

test('display checkpoints and photo-only recovery use the whole panel without publishing planning claims or changing a saved edit',()=>{
  const fresh=interruptedCampaign(id,direction,sources);
  const old=structuredClone(fresh);
  delete old.campaign.display;
  old.images.forEach((im,i)=>im.alt=direction.shots[i].label);
  old.blocks[0].title=['기획 내부 문장'];
  old.blocks[1].items[0].title=old.images[1].alt;
  old.blocks[2].items[0].title=old.images[2].alt;
  const restored=cleanDraftLabels(old,'화보 초안 복구');
  const fallback=photoDraft({requestId:'dp'+'2'.repeat(32),input:{name:'AI 추천',category:'tech',photos,
    campaign:{direction},facts:[],price:null,delivery:null,badge:null}});
  for(const page of [fresh,restored,fallback]){
    const html=markup(page);
    assert.match(html,/s-display/);
    assert.doesNotMatch(html,/기획 내부|150cm|240Hz|s-movement|나만의 선택/);
    assert.ok(html.indexOf('<img ')<html.indexOf('<h1>'));
    assert.deepEqual(page.images.map(p=>p.src),sources);
  }
  assert.equal(old.campaign.display,undefined);
  old.blocks[0].title=['직접 고친 제목'];
  assert.deepEqual(cleanDraftLabels(old,'저장'),old);
  const other=structuredClone(direction);
  other.subject='노트북';
  assert.equal(interruptedCampaign(id,other,sources).campaign.display,undefined);
});

test('a screen cover uses wide photography, reviewed copy and seller facts exactly once',()=>{
  const shots=campaignShots(direction);
  assert.deepEqual(shots.map(s=>s.format),['16:9','16:9','16:9']);
  const prompt=productionBrief(shots[1].brief);
  assert.doesNotMatch(prompt,/읽히게|참고용/);
  assert.match(prompt,/중앙의 실제 제품/);
  const req=normalizeDetailPageRequest({requestId:'dpscreen001',productName:'가상의 브랜드와 상품명을 지어주세요',
    category:'detail3/tech',campaign:{count:3,direction},photos,facts:[{key:'hz',label:'주사율',value:'120Hz'}]});
  const page=buildCampaignPage(req,{hook:'트랙 끝까지 한눈에',lead:'책상 위로 펼쳐지는 곡면 화면',
    close:'내 책상에 맞는 크기',action:'화면 크기 고르기',safeEdges:['none','none','none'],
    captions:[{photoId:'p2',title:'베젤의 선',line:'테두리가 화면을 따라 이어져요.'},
      {photoId:'p3',title:'트랙을 달릴 때',line:'코너 너머 풍경까지 한 화면에 담아요.'}]});
  const html=markup(page);
  assert.match(html,/s-display/);
  assert.equal(html.split('>120Hz<').length,2);
  assert.doesNotMatch(html,/기획 내부|240Hz|150cm/);
  assert.doesNotMatch(html,/화면 크기 고르기/);
  page.blocks[1].photoLayout='left';
  assert.match(markup(page),/s-panel s-left/);
});

test('AI naming conveys only coarse colour and whitespace enums from a style sample',async()=>{
  const blank=new Uint8ClampedArray(40*40*4).fill(255);
  assert.equal(sampleStyle(blank),undefined);
  for(let i=0;i<1600;i++)blank.set([8,16,i<400 || i%2?60:185,255],4*i);
  const cue=sampleStyle(blank);
  assert.deepEqual(cue,{tone:'dark',accent:'cool',space:'top'});
  const check=normalizeDetailPageRequest({requestId:'dcscreen001',productName:'가상의 브랜드와 상품명을 지어주세요',
    category:'detail3/tech',campaign:{count:3,studio:true,styles:[{...cue,caption:'skip'},cue,{tone:'injected'}]},
    checkOnly:true,photos:[{...photos[0],role:'original'}]});
  const planned=await planDirection(check,async q=>{
    assert.deepEqual(JSON.parse(q.messages[1].content[0].text).styles,[cue]);
    assert.equal(q.messages[1].content.filter(v=>v.image_url).length,1);
    return JSON.stringify(direction);
  });
  assert.equal(planned.item,direction.item);
});
