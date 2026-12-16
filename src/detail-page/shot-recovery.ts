import type {CampaignDirection} from './campaign.ts';

// Only a final rejection from the server may start a new order automatically.
// A duplicate noticed AFTER delivery could already have been billed.
export const rejectedShot = (code:string) => code==='DETAIL_SHOT_REJECTED' || code==='NEW_PHOTO_REQUIRED';
export const shotVariants = ['original','alternate','studio','reserve'] as const;
export const exhausted = (failures:number) => failures>=shotVariants.length;

export function displayStudy(text:string) {
  return /모니터|텔레비전|\b(?:TV|monitor|television)\b/i.test(text) &&
    /퀀텀\s*닷|색감|색재현|색역|화질|화면 색|화면의 색|화면 속 색|quantum dot|colou?r gamut/i.test(text);
}

export function bezelStudy(text:string) {
  return /모니터|텔레비전|\b(?:TV|monitor|television)\b/i.test(text) &&
    /(?:detail|alternate|context) · [^/]{0,24}(?:베젤|테두리|경계|bezel)/i.test(text);
}

type Shot=CampaignDirection['shots'][number];
type Plan={label:string;views:string[];brief:string;format:'4:5'|'1:1'|'16:9'};
type Slot={src?:string;failures?:number;body?:unknown};

// Keep the product, evidence, benefit and actual usage. Replace the failed
// composition, including camera and technique cues that would fight the new one.
export function replacement(shot:Shot,d:CampaignDirection,failures:number):Shot {
  if(!failures)return shot;
  const art=shot.art && {...shot.art,skills:failures===1?['depth-layers','studio-key-fill']:['studio-key-fill']};
  if(failures===3 && shot.substitute && ['detail','alternate','context'].includes(shot.role)){
    return {...shot,...shot.substitute,...(shot.topic?{topic:'scene' as const}:{}),art};
  }
  const frame=shot.role+' · '+shot.label;
  const bezel=bezelStudy(d.subject+' / '+frame);
  const scene=failures===1 && shot.alternative ? shot.alternative :
    bezel ? (failures===2 ? '눈높이에서 화면 한쪽과 상단을 함께 담고, 화면 안의 잔잔한 수평선과 바깥의 무광 배경 사이로 얇은 두 변을 구분한다.' :
      '대각선 옆 시점에서 화면의 위쪽 모서리와 연결된 두 변을 따라 초점을 맞추고, 화면 속 숲과 배경을 분리한다.') :
    shot.scene;
  return {...shot,scene,...(art?{art}:{})};
}

export function shotVariant(d:CampaignDirection, planned:Plan, failures:number):Plan {
  if(!failures)return planned;
  if(exhausted(failures))throw Error('SHOT_VARIANTS_EXHAUSTED');
  const screen=displayStudy(d.subject+' '+planned.label) || bezelStudy(planned.brief);
  const views=[...planned.views];
  // A real surface must stay bound to its first original. For an invented
  // display, another supplied hardware view can resolve a conflicting angle.
  if(screen && failures===2 && d.makeName && views[1]===d.shots[0].views[0])
    [views[0],views[1]]=[views[1],views[0]];
  return {...planned,views,format:screen?'16:9':planned.format,
    brief:'@retry['+shotVariants[failures]+'] '+planned.brief};
}

// Reconcile a pending request before any new work. Keep the cover first as
// the lighting anchor. Later rejected shots go to the back of the queue.
export function shotQueue(slots:Slot[]) {
  return slots.map((_,i)=>i).filter(i=>!slots[i].src && !exhausted(slots[i].failures??0))
    .sort((a,b)=>Number(!!slots[b].body)-Number(!!slots[a].body) ||
      (a===0?-1:b===0?1:(slots[a].failures??0)-(slots[b].failures??0)));
}

export function keptPositions(slots:Slot[]) {
  return slots.flatMap((s,i)=>s.src?[i]:[]);
}

export function validPositions(positions:number[],saved:number,count:number) {
  return positions.length===saved && positions[0]===0 &&
    positions.every((p,i)=>Number.isInteger(p) && p<count && (!i || p>positions[i-1]));
}
