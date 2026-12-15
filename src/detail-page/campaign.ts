import {imageRecipes} from '../image-skills.ts';
import type {Category} from './schema.ts';

export const shotRoles = ['cover','detail','use','alternate','context','finish'] as const;
export const looks = ['atelier','performance','ritual','daylight'] as const;
export const campaignPrefix = '상세페이지 화보 v3 · ';
export type CampaignDirection = {
  category:Category; subject:string; makeName:boolean; referenceOnly:boolean; brand:string; item:string;
  identity:string; lighting:string; look:typeof looks[number];
  shots:{role:typeof shotRoles[number]; label:string; scene:string; views:string[]}[];
};
export type CampaignRequest = {count:number; auto?:boolean; direction?:CampaignDirection};

const recipes = new Map(imageRecipes.map(r=>[r.id,r.instruction]));
export function campaignShots(d:CampaignDirection) {
  const sport=d.look==='performance';
  const recipe = {cover:sport?'low-angle':'premium-product',detail:'macro',use:sport?'action-pose':'contextual-use',
    alternate:'closeup',context:'lifestyle-product',finish:'studio-product'};
  return d.shots.map(({label,scene,views,role})=>({
    label,views,format:role==='detail'?'1:1' as const:role==='finish' || role==='context'?'16:9' as const:'4:5' as const,
    brief:[d.makeName?'창작 브랜드 '+d.brand+' · 원 상표와 글자 제외':'실물 · 고유 라벨과 로고 보존',
      d.subject, d.identity, d.lighting, label,scene,recipes.get(recipe[role])].join(' / '),
  }));
}
