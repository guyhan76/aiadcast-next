import {useState} from 'react';
import {ImageReview} from './ImageReview';
import {useUiLanguage} from './ui-language';
import gallery from './assets/home-detail-gallery.json';
import './home-carousel-examples.css';

// 홈 화면의 상세페이지 예시: 앱에서 실제로 만든 AI 완성형 상세페이지(섹션 이미지 + 섹션 모션 영상).
// sections: 이미지 파일 수, count: 실제 섹션 수(알 때만 표시), tag: 분야.
// clip: 모션 광고 예시와 같은 영상을 쓰는 사례의 파일 이름(home-motion). 없으면 home-detail 폴더의 섹션 영상을 쓴다.
type Example = {key: string; label: string[]; tag: string[]; sections: number; count?: number; motion: number[]; clip?: string};
const examples: Example[] = gallery;
const assets = import.meta.glob('./assets/home-detail/*/*.{webp,mp4}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>;
const file = (key: string, name: string) => assets['./assets/home-detail/' + key + '/' + name];
const clips = import.meta.glob('./assets/home-motion/*.mp4', {eager: true, query: '?url', import: 'default'}) as Record<string, string>;
const pad = (n: number) => String(n).padStart(2, '0');

export function HomeDetailExamples() {
  const {t} = useUiLanguage();
  const [selected, setSelected] = useState<Example | null>(null);
  if (!examples.length) return null;
  const withMotion = examples.filter(e => e.motion.length), still = examples.filter(e => !e.motion.length);
  // 두 칸 목록이라 한 묶음이 홀수면 빈칸이 생긴다. 그때는 나누지 않고 한 목록으로 보여 준다.
  const groups: [string, Example[]][] = withMotion.length % 2 || still.length % 2 ? [['', examples]]
    : [[t('모션이 들어간 상세페이지', 'With motion'), withMotion], [t('이미지 상세페이지', 'Images only'), still]];
  const label = (e: Example) => t(e.label[0], e.label[1]);
  return <section className="home-series home-detail" aria-label={t('상세페이지 예시', 'Detail page examples')}>
    <div className="showcase-heading"><strong>{t('상세페이지 예시', 'Detail page examples')}</strong></div>
    {groups.filter(([, list]) => list.length).map(([title, list]) => <div key={title}>
    {title && <h3 className="home-series-group">{title}</h3>}
    <ul className="home-series-covers">{list.map(e => <li key={e.key}>
      <button type="button" aria-haspopup="dialog" onClick={() => setSelected(e)}>
        <img src={file(e.key, '01.webp')} loading="lazy" decoding="async" alt=""/>
        <span>{label(e)}</span>
        <small>{[t(e.tag[0], e.tag[1]), e.count ? t(e.count + '섹션', e.count + ' sections') : '', e.motion.length ? t('모션 ' + e.motion.length, e.motion.length + ' motion') : ''].filter(Boolean).join(' · ')}</small>
      </button>
    </li>)}</ul></div>)}
    {selected && <ImageReview label={label(selected) + t(' 상세페이지', ' detail page')} onClose={() => setSelected(null)}>
      <div className="home-detail-page">
        {Array.from({length: selected.sections}, (_, i) => i + 1).flatMap(n => [
          <img key={'s' + n} src={file(selected.key, pad(n) + '.webp')} alt={t(label(selected) + ' 상세페이지 ' + n + '번째 섹션', label(selected) + ' detail page, section ' + n)}/>,
          ...(selected.motion.includes(n) ? [<video key={'m' + n} src={selected.clip ? clips['./assets/home-motion/' + selected.clip + '.mp4'] : file(selected.key, pad(n) + '-motion.mp4')} autoPlay muted loop playsInline
            aria-label={t(n + '번째 섹션 모션', 'Section ' + n + ' motion')}/>] : []),
        ])}
      </div>
    </ImageReview>}
  </section>;
}
