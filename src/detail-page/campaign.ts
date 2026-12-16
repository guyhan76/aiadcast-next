import {shootBrief, type Art, type Concept} from './shoot.ts';
import {imageRecipes} from '../image-skills.ts';
import type {Story, treatments} from './campaign-layout.ts';
import type {Category} from './schema.ts';

// v3 can revisit a role with different evidence. It is not a shot-count limit.
export const maxCampaignShots = 10;
export const shotRoles = ['cover','detail','use','alternate','context','finish'] as const;
export const looks = ['atelier','performance','ritual','daylight'] as const;
export const palettes = ['natural','wine','gold','ice','lilac','midnight','peach','graphite'] as const;
export const campaignPrefix = '상세페이지 화보 v3 · ';
export type CampaignDirection = {
  story?:Story;
  concept?:Concept;
  palette?:typeof palettes[number];
  category:Category; subject:string; makeName:boolean; referenceOnly:boolean; brand:string; item:string;
  identity:string; lighting:string; look:typeof looks[number];
  shots:{art?:Art;treatment?:typeof treatments[number]; role:typeof shotRoles[number]; label:string; scene:string; views:string[]; benefit?:string}[];
};
export type CampaignRequest = {count:number; studio?:boolean; proof?:string; auto?:boolean; direction?:CampaignDirection};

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
  const used=new Set<string>();
  return d.shots.map(shot=>{
    const {label,scene,views,role,benefit}=shot;
    // Keep the requested angle first. For single-view shots supply the real
    // cover source as a second view, separate from the generated lighting ref.
    const evidence=views.length===1 && !views.includes(primary)?[...views,primary]:views;
    const signature=d.makeName?'창작 브랜드 '+d.brand+' · 원 상표와 글자 제외':'실물 · 고유 라벨과 로고 보존';
    const identity=[signature,productOnly?'인물·모델 없이 제품만 촬영':'',d.subject,d.identity];
    if(shot.art && d.concept) {
      const brief=shootBrief(shot,identity,d.lighting,d.concept.motif+' / '+d.concept.ideas[d.concept.pick],productOnly,600-campaignPrefix.length,used);
      const format=shot.art.purpose==='ingredients'?'1:1' as const:shotFormat(d.story,role);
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
