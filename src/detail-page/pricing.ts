import {imageCredits} from '../pricing.ts';

// 상세페이지 과금 (대표 결정 2026-12-11)
// - 상세페이지 기획 1건: 5크레딧. 자동 검수를 통과한 결과가 나왔을 때만 차감한다 (자동 수정 2회 포함, 최종 실패는 0).
// - 실사 장면 이미지 생성: 장당 5크레딧 (기존 이미지 단가 imageCredits 와 같음). 4장 25, 6장 35, 8장 45.
// - 0크레딧: 문구·가격 직접 수정, 웹 링크 HTML, 긴 JPG·구역별 JPG·쇼핑몰 분할본, 코드로 그리는 모션 효과와 MP4·GIF 저장.
export const detailPagePlanCredits = 5;
export const detailPageSceneCredits = imageCredits;
export const detailPageMaxSceneImages = 8;

export type DetailPageEstimate = {plan: number; scenes: number; sceneImages: number; total: number};

export function detailPageEstimate(sceneImages = 0): DetailPageEstimate {
  if (!Number.isInteger(sceneImages) || sceneImages < 0 || sceneImages > detailPageMaxSceneImages) throw RangeError('INVALID_SCENE_IMAGE_COUNT');
  const scenes = sceneImages * detailPageSceneCredits;
  return {plan: detailPagePlanCredits, scenes, sceneImages, total: detailPagePlanCredits + scenes};
}

/** 크레딧이 들지 않는 작업 (화면 안내용) */
export const detailPageFreeActions = ['문구·가격 직접 수정', '웹 링크', '쇼핑몰용 JPG·분할 이미지', '모션 효과(비·눈·빛·반짝임·김)와 MP4·GIF 저장'] as const;
