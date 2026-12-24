import {useState} from 'react';
import {ImageReview} from './ImageReview';
import {useUiLanguage} from './ui-language';
import './home-carousel-examples.css';

type Example = {key: string; label: [string, string]; idea: [string, string]};
// 글자 나누기와 등장 순서는 앱 기능, 배경과 영상 클립은 앱 밖의 샘플 작업이다. 출시 전에 앱 결과로 바꾼다(docs/motion-proposal-20261224.md).
const moved: Example[] = [
  {key: 'ad-beef-soup', label: ['갈비탕', 'Short rib soup'], idea: ['만든 광고 그대로', 'Your finished ad']},
  {key: 'ad-bakery', label: ['통밀빵', 'Whole wheat bread'], idea: ['만든 광고 그대로', 'Your finished ad']},
  {key: 'ad-red-crab', label: ['박달홍게', 'Red snow crab'], idea: ['만든 광고 그대로', 'Your finished ad']},
  {key: 'ad-citrus-box', label: ['제주감귤 상자', 'Citrus box'], idea: ['만든 광고 그대로', 'Your finished ad']},
];
// 앱 서버 코드로 만들었지만 여러 번 다시 뽑고 스크립트로 합성했다. 출시 전에 앱에서 처음 나온 결과로 바꾼다.
const examples: Example[] = [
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
  const {t} = useUiLanguage(), [selected, setSelected] = useState<Example>();
  return <section className="home-series home-motion" aria-label={t('모션 광고 예시', 'Motion ad examples')}>
    <div className="showcase-heading"><strong>{t('모션 광고 예시', 'Motion ad examples')}</strong></div>
    {([[t('만든 광고 이미지를 그대로 움직이기', 'Bring a finished ad to life'), moved], [t('처음부터 모션으로 만들기', 'Made as motion from the start'), examples]] as const).map(([title, list]) => <div key={title}>
    <h3 className="home-series-group">{title}</h3>
    <ul className="home-series-covers">{list.map(e => <li key={e.key}>
      <button type="button" aria-haspopup="dialog" onClick={() => setSelected(e)}>
        <img src={assets[`./assets/home-motion/${e.key}.webp`]} loading="lazy" decoding="async" alt=""/>
        <span>{t(...e.label)}</span><small>{t(...e.idea)} · {t('8초', '8s')}</small>
      </button>
    </li>)}</ul></div>)}
    {selected && <ImageReview label={t(...selected.label) + t(' 모션 광고', ' motion ad')} onClose={() => setSelected(undefined)}>
      <video className="home-motion-video" src={assets[`./assets/home-motion/${selected.key}.mp4`]} poster={assets[`./assets/home-motion/${selected.key}.webp`]} autoPlay muted loop playsInline controls aria-label={t(...selected.label) + t(' 모션 광고 영상', ' motion ad video')}/>
    </ImageReview>}
  </section>;
}
