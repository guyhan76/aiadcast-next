import test from 'node:test';
import assert from 'node:assert/strict';
import {camera,movieHeight} from '../src/detail-page/page-movie.ts';
import {productAccent} from '../src/detail-page/motion-art.ts';
import {automaticLayout} from '../src/detail-page/campaign-layout.ts';

test('the automatic view respects supplied purposes and leaves saved photos, captions and manual position intact',()=>{
  const frames=[{purpose:'opening',tone:'ink',edge:'none'},{purpose:'material',tone:'paper',edge:'none'}];
  const saved={images:[{id:'p1'},{id:'p2'}],blocks:[{image:'p2',photoLayout:'right',title:['편집한 문구']}],
    campaign:{frames,editorial:false,edition:{story:'craft',panels:['spread','plate']}}};
  const copy=structuredClone(saved);
  const page=automaticLayout(saved);
  assert.equal(page.campaign.editorial,true);
  assert.equal(automaticLayout(page),page);
  assert.equal(page.blocks,saved.blocks);
  assert.equal(page.images,saved.images);
  assert.deepEqual(saved,copy);
});

test('choose the product accent from the subject and planned story without an enlargement fallback',()=>{
  for(const [cat,item,effect] of [
    ['fashion','라운드 프레임 선글라스','flare'],['fashion','남성용 손목시계','sweep'],
    ['beauty','수분 세럼','ripple'],['beauty','리프트 크림','glow'],['sports','로드 러닝화','speed'],
    ['fashion','울 벨트 코트','wind'],['food','국밥','steam'],['food','아이스 커피','droplets'],
    ['food','탄산수','bubbles'],['tech','모니터','scan'],['living','원목 가구','sunbeam']
  ])assert.equal(productAccent(cat,item),effect);
  assert.equal(productAccent('living','루나','movement'),'speed');
});

test('every full-page movie includes the opening and purchase panel without reverse motion',()=>{
  for(const height of [610,movieHeight,1750,5843,18000]){
    const {offset,seconds}=camera(height);
    assert.ok(seconds>=6&&seconds<=30);
    assert.equal(offset(1.5),0);
    assert.equal(offset(seconds-1.5),Math.max(0,height-movieHeight));
    for(let j=1;j<=seconds*24;j++)assert.ok(offset(j/24)>=offset((j-1)/24));
  }
});
