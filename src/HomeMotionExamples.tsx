import {useState} from 'react';
import {ImageReview} from './ImageReview';
import {useUiLanguage} from './ui-language';
import './home-carousel-examples.css';

// 홈 화면의 모션 광고 예시: 앱의 제안 → 이미지 → 8초 영상 과정으로 만든 결과.
const examples: {key: string; label: [string, string]; idea: [string, string]}[] = [
  {key: 'number', label: ['헤어드라이어', 'Hair dryer'], idea: ['숫자를 크게', 'Big numbers']},
  {key: 'set', label: ['침구 세트', 'Bedding set'], idea: ['구성품 보여 주기', 'Show the set']},
  {key: 'offer', label: ['프라이팬', 'Frying pan'], idea: ['쓰는 장면', 'In use']},
  {key: 'gather', label: ['갈비탕', 'Short rib soup'], idea: ['재료 모으기', 'Ingredients']},
  {key: 'living', label: ['초콜릿 파우더', 'Chocolate powder'], idea: ['살아있는 장면', 'Living scene']},
  {key: 'wipe', label: ['출장 세차', 'Mobile car wash'], idea: ['전후 비교', 'Before and after']},
  {key: 'concern', label: ['반려견 사료', 'Dog food'], idea: ['고민에 답하기', 'Answer a worry']},
  {key: 'zoom', label: ['가방', 'Handbag'], idea: ['디테일 확대', 'Details']},
  {key: 'compare', label: ['영양제', 'Vitamins'], idea: ['종류 비교', 'Compare']},
  {key: 'steps', label: ['세탁세제', 'Laundry gel'], idea: ['순서 안내', 'Steps']},
  {key: 'review', label: ['유모차', 'Stroller'], idea: ['후기로 보여 주기', 'Reviews']},
];
const assets = import.meta.glob('./assets/home-motion/*.{webp,mp4}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>;

export function HomeMotionExamples() {
  const {t} = useUiLanguage(), [selected, setSelected] = useState<typeof examples[number]>();
  return <section className="home-series home-motion" aria-label={t('모션 광고 예시', 'Motion ad examples')}>
    <div className="showcase-heading"><strong>{t('모션 광고 예시', 'Motion ad examples')}</strong></div>
    <ul className="home-series-covers">{examples.map(e => <li key={e.key}>
      <button type="button" aria-haspopup="dialog" onClick={() => setSelected(e)}>
        <img src={assets[`./assets/home-motion/${e.key}.webp`]} loading="lazy" decoding="async" alt=""/>
        <span>{t(...e.label)}</span><small>{t(...e.idea)} · {t('8초', '8s')}</small>
      </button>
    </li>)}</ul>
    {selected && <ImageReview label={t(...selected.label) + t(' 모션 광고', ' motion ad')} onClose={() => setSelected(undefined)}>
      <video className="home-motion-video" src={assets[`./assets/home-motion/${selected.key}.mp4`]} poster={assets[`./assets/home-motion/${selected.key}.webp`]} autoPlay muted loop playsInline controls aria-label={t(...selected.label) + t(' 모션 광고 영상', ' motion ad video')}/>
    </ImageReview>}
  </section>;
}
