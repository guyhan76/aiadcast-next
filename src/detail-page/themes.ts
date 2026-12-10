import type {Category, ThemeName} from './schema.ts';

export type Theme = {
  name: ThemeName;
  label: string;
  /** 어두운 구역 배경 */
  ink: string;
  /** 어두운 구역 두 번째 배경 (공감 구역 등) */
  ink2: string;
  /** 밝은 구역 배경 */
  paper: string;
  /** 스튜디오 사진 바닥색 */
  studio: string;
  /** 강조색: 핵심 문구 띠, 버튼, 번호에만 쓴다 (전체의 10%) */
  accent: string;
  /** 강조색 위 글자색 */
  onAccent: string;
  /** 보조색: 아이콘 선, 밝은 구역의 강조 글자 */
  accent2: string;
  /** 밝은 구역의 강조 띠 (밝은 바탕에서 강조색이 안 보일 때) */
  lightMark: string;
  lightMarkText: string;
  /** 밝은 구역 eyebrow 글자색 */
  lightEyebrow: string;
  /** 밝은 구역 본문 글자 */
  lightText: string;
  muted: string;
};

export const themes: Record<ThemeName, Theme> = {
  'night-lime': {
    name: 'night-lime', label: '나이트 라임 (스포츠·아웃도어)',
    ink: '#0a0f1a', ink2: '#121a2a', paper: '#f2f3ef', studio: '#ececea',
    accent: '#d7ff3c', onAccent: '#0a0f1a', accent2: '#5fcf9b',
    lightMark: '#14181f', lightMarkText: '#d7ff3c', lightEyebrow: '#3f8f2a', lightText: '#14181f', muted: '#5d6462',
  },
  'night-violet': {
    name: 'night-violet', label: '나이트 바이올렛 (테크·가전)',
    ink: '#07071a', ink2: '#11112b', paper: '#f1f1f6', studio: '#e9e9f1',
    accent: '#c8ff2e', onAccent: '#07071a', accent2: '#8f7bff',
    lightMark: '#11112b', lightMarkText: '#c8ff2e', lightEyebrow: '#5a48d8', lightText: '#121226', muted: '#5c5f72',
  },
  'ivory-gold': {
    name: 'ivory-gold', label: '아이보리 골드 (뷰티·럭셔리)',
    ink: '#241b14', ink2: '#2f241b', paper: '#f7f2ea', studio: '#efe7da',
    accent: '#d9b46a', onAccent: '#241b14', accent2: '#a47c3b',
    lightMark: '#241b14', lightMarkText: '#e8c886', lightEyebrow: '#9a7232', lightText: '#241b14', muted: '#6e6457',
  },
  'paper-mint': {
    name: 'paper-mint', label: '페이퍼 민트 (생활·식품)',
    ink: '#111816', ink2: '#17201f', paper: '#f4f4f1', studio: '#efefec',
    accent: '#c9f23c', onAccent: '#111816', accent2: '#4fb894',
    lightMark: '#111816', lightMarkText: '#c9f23c', lightEyebrow: '#2f8f6b', lightText: '#111816', muted: '#5d6462',
  },
};

/** 업종별 기본 테마. 판매자 브랜드 색이 있으면 accent 만 바꿔 쓴다. */
export const defaultThemeFor: Record<Category, ThemeName> = {
  sports: 'night-lime',
  tech: 'night-violet',
  beauty: 'ivory-gold',
  fashion: 'night-lime',
  living: 'paper-mint',
  food: 'paper-mint',
};
