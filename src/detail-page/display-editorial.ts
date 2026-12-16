import type {CampaignDirection} from './campaign.ts';
import type {DetailPage} from './schema.ts';

// A newly coined model name often contains no product noun. Use the physical
// subject and never infer hardware from a game, a background or a seller wish.
export const displayName=/(?:모니터|텔레비전|텔레비젼|(?:^|\s)티비(?:$|\s)|\b(?:tv|monitor|television)\b)/i;
const accessory=/(?:모니터|TV)\s*(?:용|암|받침대|거치대|스탠드|케이블|필름|커버)|monitor (?:arm|stand|mount|cable)/i;
export function isDisplay(d:Pick<CampaignDirection,'category'|'subject'|'item'>){
  return d.category==='tech' && displayName.test(d.subject || d.item) && !accessory.test(d.subject || d.item);
}

// Only for automatic checkpoints. This is deliberately independent of the
// reviewed copy. A planned refresh rate or diagonal is not a verified fact.
export function displayDraft(page:DetailPage,subject=''):DetailPage {
  const c=page.campaign;
  if(!c?.frames || c.originals || page.product.category!=='tech')return page;
  const labels=page.images.map(im=>im.alt).join(' ');
  const name=subject||page.product.name;
  const wide=/와이드|가로로 긴|울트라와이드|ultrawide|32\s*:\s*9|21\s*:\s*9/i.test(name+' '+labels);
  // Older server checkpoints kept only image descriptions and an invented name.
  if(!isDisplay({category:page.product.category,subject:name,item:''}) &&
    (subject || accessory.test(name) || !wide || !/주사율|퀀텀닷|\d\s*hz\b/i.test(labels)))return page;
  const curved=/곡면|커브드|curved/i.test(name);
  const headline=wide?'양옆까지 한눈에':curved?'시선을 감싸는 곡선':'화면에 집중하는 순간';
  const used=new Set([headline]);
  function caption(label:string){
    const title=/주사율|hz|속도|질주|응답/i.test(label)?'속도감이 살아나는 순간':
      /색감|색역|퀀텀|화질|색상/.test(label)?'빛과 색이 만나는 곳':
      /스케일|와이드|크기|인치|cm|화면비|대각선/i.test(label)?(curved?'시야를 감싸는 곡선':wide?'가로로 긴 작업 공간':'한눈에 보는 화면 크기'):
      /베젤|테두리/.test(label)?'화면을 두른 테두리':
      /단자|포트|연결/.test(label)?'기기를 연결하는 곳':
      /곡면|곡률/.test(label) && curved?'옆에서 본 화면의 깊이':
      /받침|스탠드/.test(label)?'화면을 받치는 디자인':'';
    if(used.has(title))return '';
    used.add(title);
    return title;
  }
  const blocks=page.blocks.map(b=>{
    if(b.type==='hero')return {...b,title:[headline],lead:[]};
    if(b.type==='features')return {...b,items:b.items.map(v=>({...v,title:caption(v.title)}))};
    if(b.type==='buy')return {...b,title:['내 공간에 맞는 화면은?'],actionText:'화면 크기 살펴보기'};
    return b;
  });
  const images=page.images.map((im,i)=>{
    const block=blocks.find(b=>b.type==='features' && b.items.some(v=>v.image===im.id));
    const line=block?.type==='features'?block.items.find(v=>v.image===im.id)?.title:'';
    return {...im,alt:page.product.name+(line?' · '+line:i?' · 상세 사진 '+(i+1):'')};
  });
  return {...page,campaign:{...c,display:true},images,blocks};
}
