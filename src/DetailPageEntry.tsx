import {useState} from 'react';
import {DetailCardStudio} from './DetailCardStudio';
import {DetailStudio} from './DetailStudio';

// 상세페이지 만들기의 기본 화면은 AI 완성형 스튜디오다. 기존 방식은 화면 맨 아래 링크로 남긴다.
const KEY = 'aiadcast.detail-page.mode';
export function DetailPageEntry() {
  const [mode, setMode] = useState<'studio' | 'classic'>(() => (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') ? 'classic' : 'studio');
  const choose = (next: 'studio' | 'classic') => { localStorage.setItem(KEY, next); setMode(next); };
  if (mode === 'classic') return <>
    <DetailCardStudio/>
    <button type="button" className="dst-classic" style={{display: 'block', margin: '0 auto 120px', border: 0, background: 'transparent', color: '#6b7280', textDecoration: 'underline', fontSize: 14}}
      onClick={() => choose('studio')}>새 AI 완성형 상세페이지로 만들기</button>
  </>;
  return <DetailStudio onClassic={() => choose('classic')}/>;
}
