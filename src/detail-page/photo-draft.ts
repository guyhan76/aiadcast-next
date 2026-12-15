import type {Receipt} from './store.ts';
import type {DetailPage} from './schema.ts';
import {defaultThemeFor} from './themes.ts';

// Explicit, local editing option after a definitive plan rejection. No server
// copy, reference screenshots, derived facts, completion or new generation.
export function photoDraft({input, requestId}: Receipt): DetailPage {
  const {category} = input;
  const images = input.photos.map((p,i)=>({...p,id:'p'+(i+1),alt:p.alt || '상품 사진'})).filter(p=>!p.text);
  const hero = images.find(p=>p.role==='original')!;
  const name = /(?:만들어|지어|추천해|정해)\s*(?:줘|주세요|주십시오)[.!?]*$/.test(input.name) ? '상품 소개' : input.name;
  const blocks: DetailPage['blocks'] = [{id:'hero',type:'hero',variant:'studio',image:hero.id,title:['한눈에 보기'],lead:[]}];
  const rest = images.filter(p=>p!==hero);
  while (rest.length) {
    const group = rest.splice(0,3);
    blocks.push({id:'photos-'+group[0].id,type:'features',title:[],items:group.map(p=>({image:p.id,title:'',body:[]}))});
  }
  blocks.push({id:'buy',type:'buy',title:['구매 안내'],facts:true});
  return {
    version:1, projectId:requestId, theme:defaultThemeFor[category], images, blocks,
    productCampaign:category!=='beauty', sourceDescription:input.sourceDescription,
    product:{id:requestId,name,category,reviews:[],facts:input.facts.map((f,i)=>({...f,key:'f'+(i+1)})),
      offer:{price:input.price,delivery:input.delivery,badge:input.badge,policies:[]}},
  };
}
