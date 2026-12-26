import {useState} from 'react';
import {Play} from 'lucide-react';
import {ImageReview} from './ImageReview';
import {useUiLanguage} from './ui-language';
import './home-carousel-examples.css';

type Example = {key: string; label: [string, string]};
// 홈페이지(selluplabs-homepage)의 모션 사례 가운데 다른 회사 상표가 없는 것만, 같은 순서로 둔다(docs/motion-proposal-20261224.md).
const onePage: Example[] = [
  {key: '01-galbitang', label: ['순살갈비탕', 'Boneless galbitang']},
  {key: '02-frying-pan', label: ['후라이팬', 'Frying pan']},
  {key: '03-car-wash', label: ['출장세차', 'Mobile car wash']},
  {key: '05-red-crab', label: ['박달홍게', 'Red snow crab']},
];
const detailPage: Example[] = [
  {key: '07-corsa', label: ['러닝화', 'Running shoes']},
  {key: '09-seolhyang', label: ['딸기', 'Strawberries']},
  {key: '19-monitor', label: ['모니터', 'Monitor']},
];
const assets = import.meta.glob('./assets/home-motion/*.{webp,mp4}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>;

export function HomeMotionExamples() {
  const {t} = useUiLanguage(), [selected, setSelected] = useState<Example>();
  return <section className="home-series home-motion" aria-label={t('모션 광고 예시', 'Motion ad examples')}>
    <div className="showcase-heading"><strong>{t('모션 광고 예시', 'Motion ad examples')}</strong></div>
    {([[t('원페이지 모션', 'One-page motion'), t('헤드카피부터 가격까지, 8초 안에 차례로 보여 줘요.', 'From the headline to the price, one by one in 8 seconds.'), onePage], [t('상세페이지 모션', 'Detail page motion'), t('광고 문구 없이 상품만 8초 동안 보여 줘요.', 'Just the product for 8 seconds, with no ad copy.'), detailPage]] as const).map(([title, lead, list]) => <div key={title}>
    <h3 className="home-series-group">{title}</h3><p className="home-motion-lead">{lead}</p>
    <ul className="home-series-covers">{list.map(e => <li key={e.key}>
      <button type="button" aria-haspopup="dialog" onClick={() => setSelected(e)}>
        <img src={assets[`./assets/home-motion/${e.key}.webp`]} loading="lazy" decoding="async" alt=""/>
        <span>{t(...e.label)}</span><i className="home-motion-play" aria-hidden="true"><Play size={12} fill="currentColor"/></i>
      </button>
    </li>)}</ul></div>)}
    <p className="home-motion-note">{t('AI로 만든 샘플이에요. 광고 속 가격과 혜택은 예시예요.', 'Samples made with AI. Prices and offers shown are examples.')}</p>
    {selected && <ImageReview label={t(...selected.label) + t(' 모션 광고', ' motion ad')} onClose={() => setSelected(undefined)}>
      <video className="home-motion-video" src={assets[`./assets/home-motion/${selected.key}.mp4`]} poster={assets[`./assets/home-motion/${selected.key}.webp`]} autoPlay muted loop playsInline controls aria-label={t(...selected.label) + t(' 모션 광고 영상', ' motion ad video')}/>
    </ImageReview>}
  </section>;
}
