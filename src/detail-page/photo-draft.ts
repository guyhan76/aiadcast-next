import {isDisplay} from './display-editorial.ts';
import {campaignDraft} from './interrupted-campaign.ts';
import {cleanDescription, detailIntent, isDetailCommand} from './intent.ts';
import type {Receipt} from './store.ts';
import type {DetailPage} from './schema.ts';
import {defaultThemeFor} from './themes.ts';

// Explicit, local editing option after a definitive plan rejection. No server
// copy, reference screenshots, derived facts, completion or new generation.
export function photoDraft({input, requestId}: Receipt): DetailPage {
  const {category} = input;
  const intent=detailIntent(input.name,input.sourceDescription,input.sellerRequest);
  const originals = new Set(input.photos.filter(p=>p.role!=='scene' || p.text).map(p=>p.src));
  const images = input.photos.map((p,i)=>({...p,id:'p'+(i+1),alt:p.alt || '상품 사진'})).filter(p=>!p.text && (!intent.referenceOnly || (p.role==='scene' && !originals.has(p.src))));
  const d=input.campaign?.direction;
  if(d?.concept && isDisplay(d) && d.shots.length===images.length && images.length &&
    images.every(p=>p.role==='scene' && !p.text) && new Set(images.map(p=>p.src)).size===images.length){
    const page=campaignDraft(requestId,d,images.map(p=>p.src));
    const facts=input.facts.filter(f=>!isDetailCommand(f.value??'') && !isDetailCommand(f.label)).map((f,i)=>({...f,key:'f'+(i+1)}));
    if(facts.length)page.blocks.splice(-1,0,{id:'spec',type:'spec',title:['상품 정보']});
    return {...page,sourceDescription:cleanDescription(input.sourceDescription??''),product:{...page.product,facts,
      offer:{price:input.price,delivery:input.delivery,badge:input.badge,policies:[]}}};
  }
  const hero = images.find(p=>p.role==='original') ?? images[0];
  const name = input.campaign?.direction?.item ?? (intent.suggestName ? '상품 소개' : input.name);
  const blocks: DetailPage['blocks'] = [{id:'hero',type:'hero',variant:hero.role==='scene'?'scene':'studio',image:hero.id,title:['한눈에 보기'],lead:[]}];
  const rest = images.filter(p=>p!==hero);
  while (rest.length) {
    const group = rest.splice(0,3);
    blocks.push({id:'photos-'+group[0].id,type:'features',title:[],items:group.map(p=>({image:p.id,title:'',body:[]}))});
  }
  blocks.push({id:'buy',type:'buy',title:['구매 안내'],facts:true});
  return {
    version:1, projectId:requestId, theme:defaultThemeFor[category], images, blocks,
    productCampaign:category!=='beauty', sourceDescription:cleanDescription(input.sourceDescription ?? ''),
    product:{id:requestId,name,category,reviews:[],facts:input.facts.filter(f=>!isDetailCommand(f.value ?? '')).map((f,i)=>({...f,key:'f'+(i+1)})),
      offer:{price:input.price,delivery:input.delivery,badge:input.badge,policies:[]}},
  };
}
