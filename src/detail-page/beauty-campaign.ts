import {imageRecipes} from '../image-skills.ts';
import {packLabel, formulaLabel, ingredient} from './beauty-direction.ts';

export const benefitLabel = '고민과 해결';
export {formulaLabel} from './beauty-direction.ts';
export const maxBeautyShots = 6;
export const hasActives = (text:string) => ingredient.test(text);
export const hasMeasures = (text:string) => text.split('\n').some(line =>
  !/가격|배송|할인|쿠폰|판매가/.test(line) && /\d\s*(%|배|시간|주|일|위)/.test(line));

// The count is fixed before the user submits. More packshots never remove a visual role.
export function beautyCount(evidence:string, hasCapture:boolean) {
  return 4 + Number(hasActives(evidence) || hasCapture) + Number(hasMeasures(evidence) || hasCapture);
}

// Use actual production instructions, not skill names in image prompts. Restrict each
// role to compatible camera, subject and material treatments from the full catalogue.
const primary:Record<string,string[]> = {
  '모델과 상품':['cinematic-portrait','high-key-portrait','friendly-portrait','fashion-portrait'],
  '대표 제품 화보':['premium-product','floating-product','studio-product','low-angle'],
  [packLabel]:['studio-product','packshot','premium-product'],
  [benefitLabel]:['depth-layers','through-glass','glass','abstract-geometry','levitation'],
  '제형과 질감':['macro','closeup','through-glass'],
  '사용 장면':['closeup','contextual-use','on-hand','macro'],
  [formulaLabel]:['glass','macro','depth-layers','levitation','through-glass'],
  '빛과 소재':['through-glass','levitation','glossy-chrome','flatlay'],
  '패키지와 마감':['closeup','macro','studio-product'],
  '마무리 화보':['floating-product','premium-product','low-angle','flatlay'],
};
const accents=['studio-key-fill','backlighting-glow','natural-window-light','spot-light','light-rays',
  'ring-light','soft-blur','gradient-bg','luxury-elegant','calm-serene','golden-hour','blue-hour','bokeh-lights'];
const catalog=new Map(imageRecipes.map(r=>[r.id,r]));
export function skillMenu(role:string) {
  const main=Object.hasOwn(primary,role) ? primary[role] : [];
  return {primary:main.filter(k=>catalog.has(k)),accent:accents.filter(k=>catalog.has(k))};
}
export type Direction = {role?:string; photoId?:string; primary?:string; accent?:string; visual?:string};
// Capture analysis can reveal additional ingredients or metrics and reorder the roles.
export function hintFor(art:Direction[]|undefined, role:string, index:number) {
  return art?.find(a=>a.role===role) ?? (art?.[index]?.role ? undefined : art?.[index]);
}
export function applyDirection(label:string, hint:Direction|undefined, style:string) {
  const menu=skillMenu(label);
  const fallback=label===packLabel?'studio-key-fill':style==='amber'?'golden-hour':
    style==='water'||style==='satin'?'natural-window-light':style==='iris'?'backlighting-glow':'light-rays';
  const first=hint?.primary && menu.primary.includes(hint.primary) ? hint.primary : menu.primary[0];
  const light=hint?.accent && menu.accent.includes(hint.accent) ? hint.accent : fallback;
  return [first,light].map(k=>catalog.get(k)?.instruction).filter(Boolean).join(' ');
}

export function benefitMotif(text:string) {
  if (/장벽|리페어|보호막/.test(text)) return '한 방울이 비어 있던 투명한 층 사이를 채우며 표면이 매끄럽게 이어지는 상징적 연출';
  if (/커버|파운데이션|쿠션|컨실러/.test(text)) return '사선으로 번지는 부드러운 새틴 막과 진짜 제품 색의 경계가 사라지는 순간';
  if (/광채|윤기|윤광|브라이트/.test(text)) return '무광 표면에 한 줄기 빛이 지나가 얇고 선명한 광택으로 바뀌는 순간';
  if (/보습|수분|촉촉|건조/.test(text)) return '건조한 무광 표면에 투명한 수분 방울이 내려앉아 파문이 퍼지는 상징적 연출';
  if (/탄력|리프팅/.test(text)) return '부드럽게 휜 실크가 빛을 받아 팽팽한 곡선으로 솟는 상징적 연출';
  return '용기의 윤곽을 따라 한 줄기 빛이 퍼져 재질의 차이가 드러나는 장면';
}
