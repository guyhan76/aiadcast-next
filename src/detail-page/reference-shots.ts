import {applyDirection, type Direction, hintFor} from './beauty-campaign.ts';
import {shotInstructions} from './product-campaign.ts';
import type {Category} from './schema.ts';
import {type Shot, wantsModel, excludesPeople} from './storyboard.ts';

export type ReferenceAnalysis = {subject:string; category:Category; art:Direction[]};

export function referenceShots(category:Category, count:number, request:string, luxury:boolean, analysis?:ReferenceAnalysis):Shot[] {
  const beauty=category==='beauty';
  const model=wantsModel(request);
  const noPeople=excludesPeople(request) || /(?:제품|상품)\s*(?:만|단독)/.test(request);
  const labels=beauty
    ? ['대표 제품 화보','패키지와 마감','사용 장면','빛과 소재','마무리 화보','제형과 질감']
    : ['대표 장면','형태와 마감','사용 모습','사용 환경','측면 실루엣','제품 정물'];
  if(model && !noPeople) labels[0]='모델과 상품';
  const style=luxury ? '해외 럭셔리 브랜드 화보. 웜그레이 석재와 깊은 그림자, 부드러운 측광과 절제된 금빛 반사.' :
    '고급 제품 화보. 차분한 무채색 배경, 자연스러운 측광과 섬세한 그림자.';
  const framing=[
    model && !noPeople ? '요청한 성인 모델과 제품을 함께 담는다. 제품 전체가 선명하게 보이게 한다.' :
      '대표 제품의 실루엣 전체가 크게 보이는 입체적인 스튜디오 정물, 화면 가장자리에 여백.',
    '사진에서 실제로 확인되는 가장 독특한 표면과 마감을 화면 가득 확대. 빛으로 질감을 표현한다.',
    '상품을 사용하는 순간이 자연스럽게 보이는 일상 공간.', '제품이 놓인 실내 환경을 넓은 구도로 담는다.',
    '확인 가능한 옆선의 실루엣을 사선으로 보여준다.', '제품을 중앙에 놓은 마무리 화보.',
  ];
  return labels.slice(0,count).map((label,i)=>{
    const hint=hintFor(analysis?.art,label,i);
    const skill=beauty ? applyDirection(label,hint,'satin') : shotInstructions(label,hint);
    return {label,format:i===0?'4:5':'1:1',brief:[
      style,framing[i],noPeople || (i!==2 && !(i===0 && model))?'사람과 손 제외.':'',
      analysis?.subject, hint?.visual, request.slice(0,110),skill,
    ].filter(Boolean).join(' ').slice(0,490)};
  });
}
