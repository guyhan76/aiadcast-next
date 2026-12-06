import type {StoryCard, StoryCrop, StoryPlan, StoryReference, StoryReferenceInput} from './story-carousel.ts';

const full:StoryCrop={x:0,y:0,width:1000,height:1000};

// The planner chooses the subject. Keep the complete photograph, including its
// edges and printed label. A page can contribute a single isolated photo panel.
export function bindRetailPhotoCards(plan:StoryPlan, inputs:StoryReferenceInput[], pages:ReadonlyMap<string,StoryCrop[]>):StoryPlan {
  const refs=plan.referenceRoles??[];
  // An older backend has no photograph classification. Keep its receipt and
  // storyboard compatible until both sides have the new capability.
  if(!refs.some(r=>r.photoUse))return plan;
  const subjects=new Set(inputs.filter(r=>r.purpose==='subject').map(r=>r.id));
  const candidates=refs.filter(r=>subjects.has(r.referenceId)&&['subject','mixed'].includes(r.role)&&
    ['product','contents','accessory','lifestyle','page'].includes(r.photoUse??''));
  function photoRect(ref:StoryReference,card:StoryCard):StoryCrop|undefined {
    const panels=pages.get(ref.referenceId);
    if(!panels){
      if(ref.photoUse==='page')return;
      const detail=ref.photoUse==='product'&&card!==plan.cards[0]&&card!==plan.cards.at(-1)&&card.composition==='detail'&&card.protectedRegions?.find(r=>r.referenceId===ref.referenceId&&r.kind==='product');
      return detail?detail.crop:full;
    }
    if(panels.length===1)return panels[0];
    const crop=card.protectedRegions?.find(r=>r.referenceId===ref.referenceId)?.crop;
    if(!crop)return;
    const center=crop.y+crop.height/2;
    return panels.find(p=>center>=p.y&&center<p.y+p.height);
  }
  const cards=plan.cards.map((card,i):StoryCard=>{
    if(card.photoLayout==='type')return card;
    if(card.photoLayout==='scene' && (card.modelPolicy!=='none'||(card.actionType&&card.actionType!=='still')))return card;
    const chosen=candidates.filter(r=>card.referenceIds?.includes(r.referenceId)&&photoRect(r,card));
    const specified=card.protectedRegions??[];
    const bound=specified.flatMap(region=>chosen.filter(r=>r.referenceId===region.referenceId));
    const firstOrLast=i===0||i===plan.cards.length-1;
    const isProduct=(r:StoryReference)=>r.photoUse==='product'||r.photoUse==='page';
    const contents=card.composition==='detail'?chosen.find(ref=>ref.photoUse==='contents'):undefined;
    let main=firstOrLast?bound.find(isProduct)??chosen.find(isProduct):contents??bound[0]??chosen[0];
    if(!main){
      const groups=new Set(refs.filter(r=>card.referenceIds?.includes(r.referenceId)&&r.productGroup!=null).map(r=>r.productGroup));
      const possible=candidates.filter(r=>isProduct(r)&&photoRect(r,card)&&(!groups.size||groups.size===1&&groups.has(r.productGroup)));
      // Multiple variants must never be silently interchanged.
      if(possible.length===1||possible.length&&possible[0].productGroup!=null&&possible.every(r=>r.productGroup===possible[0].productGroup))main=possible[0];
    }
    if(!main)throw Error('INVALID_CAROUSEL_EVIDENCE');
    const supporting=bound.filter(r=>r!==main&&r.photoUse==='accessory');
    const photographed=[...new Set([main,...supporting])].slice(0,4);
    return {...card,photoLayout:card.photoLayout==='silent'?'silent':'original',referenceIds:photographed.map(r=>r.referenceId),
      protectedRegions:photographed.map(r=>({kind:r.photoUse==='accessory'?'accessory':'product',referenceId:r.referenceId,crop:photoRect(r,card)!}))};
  });
  return {...plan,cards};
}
