import type {Category} from './schema.ts';

// 전자상거래 상품정보제공고시 업종별 필수 항목 (공정거래위원회 고시).
// 2026-12-11 Gemini 조사 결과를 팀장이 검토해 넣었다. 품목 분류가 더 세분화되면 여기서 늘린다.
// 상세페이지 본문에는 넣지 않고, 다운로드 전 판매자 확인 목록과 쇼핑몰 고시 입력에 쓴다.
export type NoticeGroup = 'appliance' | 'cosmetics' | 'shoes' | 'clothing' | 'food' | 'living';

export const noticeFields: Record<NoticeGroup, string[]> = {
  appliance: ['품명 및 모델명', 'KC 인증 필 유무', '정격전압·소비전력', '에너지소비효율등급', '동일모델 출시년월', '제조자·수입자', '제조국', '크기·무게', '주요 사양', '품질보증기준', 'A/S 책임자와 전화번호'],
  cosmetics: ['용량 또는 중량', '제품 주요 사양', '사용기한 또는 개봉 후 사용기간', '사용방법', '제조업자·책임판매업자', '제조국', '전성분', '기능성 화장품 심사 필 유무', '사용할 때의 주의사항', '품질보증기준', '소비자상담 전화번호'],
  shoes: ['제품 주소재', '색상', '치수', '제조자·수입자', '제조국', '취급시 주의사항', '품질보증기준', 'A/S 책임자와 전화번호'],
  clothing: ['제품 소재', '색상', '치수', '제조자·수입자', '제조국', '세탁방법 및 취급시 주의사항', '제조연월', '품질보증기준', 'A/S 책임자와 전화번호'],
  food: ['포장단위별 내용물의 용량·수량', '생산자·수입자', '제조국 또는 원산지', '제조연월일·소비기한', '관련법상 표시사항', '상품구성', '보관방법·취급방법', '소비자상담 전화번호'],
  living: ['품명 및 모델명', '크기·중량', '색상', '재질', '제조자·수입자', '제조국', '품질보증기준', 'A/S 책임자와 전화번호'],
};

export const defaultNoticeGroup: Record<Category, NoticeGroup> = {
  tech: 'appliance', beauty: 'cosmetics', sports: 'shoes', fashion: 'clothing', food: 'food', living: 'living',
};
