import type {CampaignDirection} from './campaign.ts';

// A rejection is final for this request. A timeout is NOT a rejection and
// must keep the exact body and request id, including its current variant.
export const rejectedShot = (code:string) => code==='DETAIL_SHOT_REJECTED' || code==='NEW_PHOTO_REQUIRED';
export const shotVariants = ['original','reframe','clean'] as const;
export const exhausted = (failures:number) => failures>=shotVariants.length;

export function displayStudy(text:string) {
  return /모니터|텔레비전|\b(?:TV|monitor|television)\b/i.test(text) &&
    /퀀텀\s*닷|색감|색재현|색역|화질|화면 색|화면의 색|화면 속 색|quantum dot|colou?r gamut/i.test(text);
}

type Plan={label:string;views:string[];brief:string;format:'4:5'|'1:1'|'16:9'};
export function shotVariant(d:CampaignDirection, planned:Plan, failures:number):Plan {
  if(!failures)return planned;
  if(exhausted(failures))throw Error('SHOT_VARIANTS_EXHAUSTED');
  const screen=displayStudy(d.subject+' '+planned.label);
  const views=[...planned.views];
  // For a fictional display with a separately supplied cover view, use the
  // cover's hardware on the final setup. Keep the colour example as reference.
  // Never rebind a real surface, use a generated cover, or introduce a new ID.
  if(screen && failures===2 && d.makeName && views[1]===d.shots[0].views[0])
    [views[0],views[1]]=[views[1],views[0]];
  return {...planned,views,format:screen?'16:9':planned.format,
    brief:'@retry['+shotVariants[failures]+'] '+planned.brief};
}
