import type {Category} from './schema.ts';

// AI 완성 만들기(대표 결정 2026-12-13): 판매자는 사진·이름·설명·요청만 넣고, AI가 연출 장면 4장을 새로 만든 뒤
// 캡처 속 글자까지 읽어 상세페이지를 짠다. 장면은 글자 없는 상품 사진 한 장을 참고로 만든다.

export const fullSceneCount = 4;

const people = /모델|여성|남성|여자|남자|사람|아이|어린이|아기|커플|가족|엄마|아빠|\d0\s*대|\d+\s*세/;

/** 업종별 장면 4개. 첫 장면은 첫 화면(hero)에 쓰이므로 가장 강한 장면을 앞에 둔다. */
const recipes: Record<Category, {model: string; scenes: string[]}> = {
  beauty: {model: '30대 한국인 여성 모델', scenes: [
    '{model}이 이 제품을 얼굴 가까이 들고 있는 고급 뷰티 캠페인 화보, 부드러운 자연광, 맑고 건강한 피부 표현',
    '이 제품 하나를 중심에 둔 프리미엄 정물, 물결 반사와 은은한 그림자, 고급스러운 단색 배경',
    '얼굴 없이 손끝만 보이게 제품을 덜어 바르는 클로즈업, 촉촉한 질감과 윤기, 얕은 심도',
    '{model}이 아침 햇살이 드는 화장대 앞에서 이 제품을 바르는 자연스러운 장면, 소품 최소한',
  ]},
  fashion: {model: '20~30대 한국인 모델', scenes: [
    '{model}이 이 제품을 자연스럽게 착용한 패션 화보, 도시 거리, 오후 햇살',
    '미니멀한 스튜디오에서 이 제품만 돋보이는 정물, 부드러운 그림자',
    '소재와 마감이 보이는 이 제품의 디테일 클로즈업',
    '{model}이 이 제품을 착용하고 일상을 보내는 라이프스타일 장면, 카페나 공원',
  ]},
  sports: {model: '20~30대 한국인 운동하는 모델', scenes: [
    '{model}이 이 제품을 쓰며 역동적으로 움직이는 순간, 새벽 역광, 땀과 에너지',
    '이 제품만 단독으로 돋보이는 어두운 배경의 강한 조명 정물',
    '이 제품의 소재와 구조가 보이는 디테일 클로즈업',
    '야외 트랙이나 체육관에서 이 제품을 준비하는 장면',
  ]},
  food: {model: '한국인 가족', scenes: [
    '밝은 식탁 위에 차려진 이 제품, 아침 자연광, 신선한 재료가 곁들여진 먹음직스러운 장면',
    '이 제품의 질감과 신선함이 보이는 클로즈업, 물방울과 김',
    '이 제품을 그릇에 담아 즐기는 손 클로즈업',
    '{model}이 식탁에 둘러앉아 이 제품을 나누는 따뜻한 장면',
  ]},
  living: {model: '30대 한국인', scenes: [
    '밝은 거실이나 방 안에 자연스럽게 놓인 이 제품, 창가 자연광, 정돈된 인테리어',
    '이 제품만 돋보이는 깨끗한 정물, 부드러운 그림자',
    '이 제품을 손으로 사용하는 순간의 클로즈업',
    '{model}이 이 제품을 쓰며 편안하게 쉬는 저녁 장면, 따뜻한 조명',
  ]},
  tech: {model: '20~30대 한국인', scenes: [
    '정돈된 책상 위의 이 제품, 은은한 푸른 조명, 세련된 테크 캠페인',
    '어두운 배경에서 윤곽 조명으로 이 제품의 형태와 마감이 돋보이는 정물',
    '이 제품의 버튼·단자·소재가 보이는 디테일 클로즈업',
    '{model}이 카페나 사무실에서 이 제품을 쓰는 자연스러운 장면',
  ]},
};

/** 판매자의 추가 요청을 모든 장면에 함께 넘긴다. 요청에 사람 묘사가 있으면 기본 모델 대신 그 묘사를 따른다. */
export function sceneBriefs(category: Category, request: string, count = fullSceneCount): string[] {
  const wish = Array.from(request.replace(/\s+/g, ' ').trim()).slice(0, 160).join('');
  const r = recipes[category];
  const model = wish && people.test(wish) ? '요청한 모델' : r.model;
  // 사람이 없는 장면에는 요청의 분위기만 쓰고 얼굴을 넣지 않게 한다(같은 모델 얼굴이 모든 장면에 반복되지 않게).
  return r.scenes.slice(0, count).map(s => {
    const person = s.includes('{model}');
    const scene = s.replaceAll('{model}', model) + (person ? '' : '. 이 장면에는 사람 얼굴을 넣지 않는다');
    return wish ? `${scene}. 판매자 요청${person ? '' : '(분위기만 참고)'}: ${wish}` : scene;
  });
}

/** 장면의 참고가 될 사진: 글자 없는 첫 사진. 없으면 장면을 만들지 않는다. */
export function sceneBase<T extends {capture?: unknown}>(photos: T[]): T | undefined {
  return photos.find(p => !p.capture);
}

export function fullCredits(planCredits: number, sceneCredits: number, scenes = fullSceneCount) {
  return planCredits + sceneCredits * scenes;
}

/** 장면을 더 만들어도 소용없는 오류(크레딧·한도·가격 변경): 남은 장면을 건너뛰고 멈춘다. */
export const stopScenes = (code: string) => ['NO_TEST_CREDITS', 'INSUFFICIENT_CREDITS', 'BUDGET_EXCEEDED', 'CREDIT_QUOTE_CHANGED', 'GENERATION_ALREADY_RUNNING'].includes(code);
