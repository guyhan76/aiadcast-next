import {DetailCardStudio} from './DetailCardStudio';
import {DetailStudio} from './DetailStudio';

// 상세페이지 만들기는 AI 완성형 스튜디오 한 가지다(대표 지시 2026-12-16: 여러 방식을 두지 않는다).
// 기존 엔진은 저장된 상세페이지 열기와 자동 회귀 검사에만 남는다. 아래 키는 화면에서 바꿀 수 없는 검사 전용 값이다.
const LEGACY_TEST_KEY = 'aiadcast.detail-page.legacy-test';
export function DetailPageEntry() {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('aiadcast.detail-page.mode');
    if (localStorage.getItem(LEGACY_TEST_KEY) === '1') return <DetailCardStudio/>;
  }
  return <DetailStudio/>;
}
