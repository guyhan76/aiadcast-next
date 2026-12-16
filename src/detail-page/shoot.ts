import {displayStudy} from './shot-recovery.ts';
import {displayName} from './display-editorial.ts';
import {imageRecipes} from '../image-skills.ts';
import type {CampaignDirection} from './campaign.ts';

// The browser sends IDs, never free-form provider instructions. The server
// resolves them against its own copy of the production catalogue.
export const purposes=['opening','experience','material','ingredients','evidence','application','finish','context'] as const;
export const edges=['none','top','bottom'] as const;
export const tones=['ink','paper'] as const;
export type Edge=typeof edges[number];
export type Frame={purpose:typeof purposes[number];tone:typeof tones[number];edge:Edge};
export type Art=Frame & {skills:string[]};
export type Concept={ideas:string[];pick:number;motif:string;headline:string};
const book=new Map(imageRecipes.map(r=>[r.id,r.instruction]));
export const menu=[...book.keys()];
const people=/portrait|headshot|on-hand|pov|action-pose|outfit-change|character-turnaround/;
const incompatible=/billboard|^adcreative$|^metaad$|magazine-cover|packaging|label-design|poster|^diagram$|cutaway|^layers$|anatomy|thermograph|xray|microscope|blueprint|exploded|technical-sketch|brochure|contact-sheet|^catalog$|^lineup$|^product-family$|infographic|storyboard|moodboard|multiview|split-screen|editorial-spread|product-explosion/;
const close=/^(macro|closeup)$/;
const far=/전신|원경|원거리|머리부터|발끝까지|full[- ]?(length|body)|wide shot/i;
const near=/접사|클로즈업|매크로|close[- ]?up|macro/i;
const panoramic=/^(panoramic|landscape|drone)$/;

export function resolveSkills(art:Art,scene:string,productOnly:boolean) {
  const chosen=[...new Set(art.skills)].filter(id=>book.has(id) && !incompatible.test(id) &&
    !(productOnly && people.test(id)) && !(far.test(scene) && close.test(id)) &&
    !(near.test(scene) && panoramic.test(id)) && !(close.test(id) && art.purpose==='opening' && !near.test(scene))).slice(0,3);
  // A contradictory technique is disposable. Never replace the authored scene.
  return chosen.length ? chosen : ['studio-key-fill'];
}

// If the planner repeats the same recipe, keep the shared grade and give
// this photograph its own compatible technique, without adding another call.
const accents:Record<Art['purpose'],string[]>={
  opening:['premium-product','depth-layers'],experience:['lifestyle-product','depth-layers'],
  application:['contextual-use','depth-layers'],material:['macro','closeup','textured-backdrop'],
  ingredients:['textured-backdrop','closeup','flatlay'],evidence:['studio-product','studio-key-fill'],
  context:['depth-layers','lifestyle-product'],finish:['premium-product','studio-product'],
};
function distinctTechniques(art:Art,scene:string,productOnly:boolean,used:Set<string>){
  const ids=resolveSkills(art,scene,productOnly);
  const signature=(values:string[])=>[...values].sort().join(',');
  if(used.has(signature(ids))){
    for(const accent of accents[art.purpose]??[]){
      if(ids.includes(accent))continue;
      const proposed=resolveSkills({...art,skills:[...ids.slice(0,2),accent]},scene,productOnly);
      if(!proposed.includes(accent)||used.has(signature(proposed)))continue;
      used.add(signature(proposed));
      return proposed;
    }
  }
  used.add(signature(ids));
  return ids;
}

// An earlier direction can still contain instructions to photograph ad
// lettering. Retain the viewpoint and subject, not the conflicting overlay.
function screenScene(value:string){
  return value.split(/[,，。]|\.\s+/).filter(part=>
    !/(?:숫자|수치|비율 표기|문구|배지|글자|사양|스펙|텍스트).*(?:읽히|보이|표시|삽입|표기|배치|촬영|인쇄|그려|넣어)/.test(part))
    .join(', ').trim();
}

export function shootBrief(shot:CampaignDirection['shots'][number],identity:string[],light:string,motif:string,productOnly:boolean,budget:number,used=new Set<string>()) {
  const art=shot.art!;
  const screen=displayName.test(identity.join(' '));
  const display=displayStudy(identity.join(' ')+' '+shot.label);
  const style=screen?{...art,skills:art.skills.filter(id=>!['light-rays','energy-glow','motion-blur','action-pose'].includes(id))}:art;
  const ids=distinctTechniques(display ? {...art,skills:['closeup','studio-key-fill']} : style,shot.scene,productOnly,used);
  const tag='@art['+[art.purpose,art.tone,art.edge,ids.join(',')].join(':')+'] ';
  // A deliberate light chapter may follow a dark cover. Do not ask the
  // photographer to use two backgrounds, or to copy the cover's motif here.
  const conflict = art.tone==='paper' ? /검은|어두운|블랙|암전|dark|black/i : /화이트|하얀|흰색|밝은 배경|white backdrop/i;
  if(conflict.test(light))light='제품 고유색과 시리즈의 조명 색온도 유지';
  if(conflict.test(motif))motif='';
  // Bind the diagram or material study to the shot, not just its category.
  const setting:Partial<Record<NonNullable<typeof shot.topic>,string>>={
    width:'정면 파노라마. 중앙의 주제와 양쪽 끝에 서로 다른 배경 정보. 화면 가운데 이음새 없이',
    curve:'높은 시점에서 실물 상단의 굽은 선과 반사광을 따라간다. 곡률 변형 금지',
    split:'실물 모니터 한 대. 패널 안에서만 양쪽에 서로 다른 작업을 나란히. 가짜 글자와 중앙 베젤 금지',
    refresh:'움직임의 궤적은 패널 안에만, 프레임과 스탠드는 정지한 상태로 선명하게',
    colour:'패널 경계가 드러나는 사선 근접 촬영. 화면 안에만 섬세한 질감과 색 대비',
    texture:'사광을 받은 표면의 질감과 자연스러운 반사, 용기 형태와 실제 색은 그대로',
    formula:'확인된 재료만 사용. 허구의 분자나 단면 합성 금지',
    construction:'실제로 보이는 소재의 경계와 결. 구조를 상상해 분해하지 않는다',
    stride:'낮은 측면 시점. 원본의 윤곽과 굽 높이, 접지면 그림자를 또렷하게',
  };
  const required=[...identity,shot.topic && setting[shot.topic],shot.role+' · '+shot.label,screen?screenScene(shot.scene):shot.scene,light].filter(Boolean).join(' / ');
  const extra=(screen ? [screenScene(motif)] : [motif,shot.benefit]).filter(Boolean).join(' / ');
  return (tag+required+' / '+extra).slice(0,budget);
}

export function productionBrief(raw:string) {
  const match=/^@art\[([a-z]+):([a-z]+):([a-z]+):([a-zA-Z0-9,-]+)\] /.exec(raw);
  if(!match)return raw;
  const [,purpose,tone,edge,ids]=match;
  let scene=raw.slice(match[0].length);
  if(!purposes.some(v=>v===purpose)||!tones.some(v=>v===tone)||!edges.some(v=>v===edge))return scene;
  const study=displayStudy(scene);
  const screen=displayName.test(scene);
  if(screen)scene=scene.split(' / ').map(part=>part.startsWith('@source[')?part:screenScene(part)).join(' / ');
  const techniques=resolveSkills({purpose,tone,edge,skills:study?['closeup','studio-key-fill']:ids.split(',')} as Art,scene,scene.includes('인물·모델 없이'));
  const grade=tone==='ink'?'low-key, deep shadows':'high-key, luminous highlights';
  return [
    scene,
    screen?'Keep content inside the actual display. Respect the reference aspect ratio, curve, bezel and stand. No printed specifications, graphics outside the panel or copied screenshot. Keep the hardware sharp.':'',
    screen && purpose==='opening'?'Show the complete silhouette, nearly spanning the width, with restrained edge lighting. Prioritize the display over props and scenery.':'',
    screen && purpose==='experience'?'Show the display at eye level in use, with just enough physical context to read the viewing distance. Keep the screen the focal point.':'',
    purpose==='evidence'?'Keep the complete, legible product near center against a quiet continuous backdrop. Give the silhouette room on both sides. Show real scale, never illustrate a statistic.':'',
    'Editorial aim: '+purpose+'. Grade the backdrop '+grade+' within the shared color family. Vary scale, gesture and viewpoint, preserving the same item.',
    edge==='none'?'Keep the subject naturally framed.':('Leave the '+edge+' 22% visually quiet in the background tone. No face, printed label, attachment or essential feature in that area. Typography is added later.'),
    'Photographic techniques, subordinate to real product identity, framing and subject restrictions:',
    ...techniques.map(t=>book.get(t)),
    'No added typography, panels, fictitious effects, diagrams, test results or changes to the product. Optical effects belong to the background only.',
  ].join('\n');
}

export function seriesFrames(d:CampaignDirection,review?:Edge[]):Frame[]|undefined {
  if(!d.concept || !d.shots.every(s=>s.art))return;
  return d.shots.map(({art},i)=>{
    const {purpose,tone,edge}=art!;
    return {purpose,tone,edge:review && review[i]!==edge?'none':edge};
  });
}
