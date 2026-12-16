import {shootBrief, type Art, type Concept} from './shoot.ts';
import {isDisplay} from './display-editorial.ts';
import {imageRecipes} from '../image-skills.ts';
import type {Story, treatments} from './campaign-layout.ts';
import type {Category} from './schema.ts';

// v3 can revisit a role with different evidence. It is not a shot-count limit.
export const maxCampaignShots = 10;
export const shotRoles = ['cover','detail','use','alternate','context','finish'] as const;
export const looks = ['atelier','performance','ritual','daylight'] as const;
export const palettes = ['natural','wine','gold','ice','lilac','midnight','peach','graphite','emerald'] as const;
export const campaignPrefix = '상세페이지 화보 v3 · ';
export const surfaces=['front','back','side','top','base','inside','worn','other'] as const;
export type SourceView={id:string;surface:typeof surfaces[number];visible:string};
export type CampaignDirection = {
  publication?:{finish:import('./publication.ts').Finish};
  sourceViews?:SourceView[];
  story?:Story;
  concept?:Concept;
  palette?:typeof palettes[number];
  category:Category; subject:string; makeName:boolean; referenceOnly:boolean; brand:string; item:string;
  identity:string; lighting:string; look:typeof looks[number];
  shots:{topic?:import('./publication.ts').Subject;art?:Art;treatment?:typeof treatments[number]; role:typeof shotRoles[number]; label:string; scene:string;
    alternative?:string; substitute?:{label:string;scene:string;benefit:string}; views:string[]; benefit?:string}[];
};
export type CampaignRequest = {count:number; publication?:boolean; readSpecs?:boolean; originals?:boolean; studio?:boolean; proof?:string; auto?:boolean; direction?:CampaignDirection};

export function preferOriginals(name:string,description:string,request:string) {
  return /손목시계|시계|\bwatch\b/i.test(name) && !/착용|손목에|연출|모델|화보|새로|인물|배경|생성|촬영|만들어|\d+\s*장/.test(description+' '+request);
}

function shotFormat(story:Story|undefined,role:typeof shotRoles[number]):'1:1'|'4:5'|'16:9' {
  if(role==='cover') {
    if(story==='portrait' || story==='method') return '1:1';
    if(story==='setting') return '16:9';
  }
  if(role==='use' && story==='movement') return '16:9';
  if(role==='finish' && (story==='silhouette'||story==='routine')) return '4:5';
  if(role==='detail') return '1:1';
  return role==='finish' || role==='context'?'16:9':'4:5';
}

const recipes = new Map(imageRecipes.map(r=>[r.id,r.instruction]));
export function campaignShots(d:CampaignDirection,request='') {
  const sport=d.look==='performance';
  const recipe = {cover:sport?'low-angle':'premium-product',detail:'macro',use:sport?'action-pose':'contextual-use',
    alternate:'lifestyle-product',context:'lifestyle-product',finish:'studio-product'};
  const productOnly=/(?:모델|사람|인물)(?:은|는|을|를|이|가)?(?:사용|등장|출연)?(?:없이|제외|금지|빼|넣지|쓰지|나오지)|(?:제품|상품)만(?:보이게|나오게|촬영|보여)/.test(request.replace(/\s/g,''));
  const primary=d.shots[0].views[0];
  const screen=isDisplay(d);
  const used=new Set<string>();
  return d.shots.map(shot=>{
    const {label,scene,views,role,benefit}=shot;
    // The first real view owns this surface. An engraving on another face
    // and an AI cover can never supply missing details of this view.
    const bound=!d.makeName && !!d.concept;
    const face=bound ? d.sourceViews?.find(v=>v.id===views[0]) : undefined;
    const evidence=bound ? views.slice(0,1) : views.length===1 && !views.includes(primary)?[...views,primary]:views;
    const signature=d.makeName?'창작 브랜드 '+d.brand+' · 원 상표와 글자 제외':'실물 · 고유 라벨과 로고 보존';
    const lock=bound?'@source['+(face?.surface??'other')+'] '+(face?.visible??'첫 원본에 보이는 면만 유지'):'';
    const identity=[signature,lock,productOnly?'인물·모델 없이 제품만 촬영':'',d.subject,bound?'':d.identity];
    if(shot.art && d.concept) {
      const brief=shootBrief(shot,identity,d.lighting,d.concept.motif+' / '+d.concept.ideas[d.concept.pick],productOnly,600-campaignPrefix.length,used);
      const wide=screen && (!!d.publication && shot.topic!=='colour' || role!=='detail' || shot.art.purpose==='evidence');
      const format=wide?'16:9' as const:shot.art.purpose==='ingredients'?'1:1' as const:shotFormat(d.story,role);
      return {label,views:evidence,format,brief};
    }
    const essentials=[...identity,
      role+' · '+label,scene,d.lighting].filter(Boolean).join(' / ');
    // Spend the brief budget on geometry and the scene before the style hint.
    const brief=[essentials,benefit,recipes.get(productOnly && role==='use'?'lifestyle-product':recipe[role])]
      .filter(Boolean).join(' / ').slice(0,600-campaignPrefix.length);
    return {label,views:evidence,format:shotFormat(d.story,role),brief};
  });
}
