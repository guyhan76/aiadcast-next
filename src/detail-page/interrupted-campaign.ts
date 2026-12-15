import type {CampaignDirection} from './campaign.ts';
import {planEdition, storyFor} from './campaign-layout.ts';
import {seriesFrames} from './shoot.ts';
import type {DetailPage} from './schema.ts';
import {findAdClaims} from './rules.ts';
import {isDetailCommand} from './intent.ts';

// A draft, never a replacement for the reviewed, paid copywriting result.
// Keep the approved shot order and title. Never print prompts or inferred facts.
export const draftPattern = /^dd[0-9a-f]{32}$/;
export const draftNotice = '만든 사진으로 구성한 초안이에요. 추가 차감 없이 편집하고 저장할 수 있어요.';

export function interruptedCampaign(id:string, d:CampaignDirection, sources:string[]): DetailPage {
  if (!draftPattern.test(id) || !sources.length || sources.length>10 || !d.item || isDetailCommand(d.item) ||
      sources.length>d.shots.length || d.shots[0].role!=='cover' || new Set(sources).size!==sources.length)
    throw Error('INVALID_DETAIL_DRAFT');
  const shots=d.shots.slice(0,sources.length);
  const images=sources.map((src,i)=>({id:'p'+(i+1),src,role:'scene' as const,alt:shots[i].label}));
  const text=(value:string|undefined,fallback:string)=>value && !isDetailCommand(value) && !findAdClaims(value,d.category).length ? value : fallback;
  const blocks:DetailPage['blocks']=[{id:'hero',type:'hero',variant:'scene',image:'p1',
    title:[text(d.concept?.headline,text(shots[0].label,'첫인상'))],lead:[]}];
  for (const [i,shot] of shots.entries()) {
    if (!i) continue;
    const title=text(shot.label,'자세히 보기');
    blocks.push({type:'features',id:'detail-'+i,items:[{title,image:images[i].id,body:[]}]});
  }
  blocks.push({type:'buy',id:'buy',title:['나만의 선택'],actionText:'상품 확인하기'});
  const story=storyFor(d.category,d.item,d.story);
  return {version:1,projectId:id,theme:({atelier:'ivory-gold',performance:'night-lime',ritual:'night-violet',daylight:'paper-mint'} as const)[d.look],
    productCampaign:true,product:{id,name:d.item,brandLine:d.brand,category:d.category,facts:[],reviews:[],
      offer:{price:null,delivery:null,badge:null,policies:[]}},
    campaign:{look:d.look,palette:d.palette,roles:shots.map(s=>s.role),edition:planEdition(story,shots),
      frames:seriesFrames({...d,shots},shots.map(()=>'none'))},images,blocks};
}
