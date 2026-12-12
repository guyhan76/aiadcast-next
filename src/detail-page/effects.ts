// 분위기 효과(무료) 카탈로그.
// 모두 CSS 로 그리는 효과라 생성 비용(크레딧)이 들지 않고, MP4·GIF 로도 그대로 저장된다.
// - 후킹(첫 화면) 효과: 장면형 첫 화면 사진 위에 얹는다.
// - 행동(구매 유도) 효과: 마지막 인사(outro) 또는 구매 안내(buy) 배경에 깔린다. 시즌·행사용.
// 가림 방지: 입자형 효과는 가운데(제품 자리)를 옅게 만드는 마스크(edge)를 쓰고,
// 글자가 있는 구역에서는 항상 글자 아래 층에 그린다.

export const heroEffectIds = [
  // 날씨·빛
  'rain', 'snow', 'sweep', 'sparkle', 'sunbeam', 'motes', 'fog', 'wind',
  // 식품·음료
  'steam', 'droplets', 'bubbles', 'frost',
  // 뷰티
  'petals', 'ripple', 'glow', 'bokeh',
  // 패션·아웃도어·스포츠
  'leaves', 'speed',
  // 테크·가전
  'neon', 'dataflow', 'flare', 'scan',
  // 기본
  'zoom', 'sheen', 'none',
] as const;
export type HeroMotion = typeof heroEffectIds[number];

export const actionEffectIds = ['confetti', 'hearts', 'lights', 'fireworks', 'snow', 'petals', 'bokeh', 'motes', 'sparkle'] as const;
export type ActionFx = typeof actionEffectIds[number];

export type EffectId = Exclude<HeroMotion | ActionFx, 'zoom' | 'sheen' | 'none'>;

export type EffectGroup = '날씨·빛' | '식품·음료' | '뷰티' | '패션·아웃도어' | '테크·가전' | '시즌·행사';

export type EffectInfo = {
  label: string;
  group: EffectGroup;
  /** 판매자 화면에 보여 줄 한 줄 설명 */
  hint: string;
  /** 가운데(제품·글자 자리)를 옅게 만드는 마스크를 쓰는 입자형 효과 */
  edge: boolean;
  /** 행사 기간이 지나면 바꿔야 하는 시즌 효과 */
  seasonal?: boolean;
};

export const effectInfo: Record<EffectId, EffectInfo> = {
  rain: {label: '빗줄기', group: '날씨·빛', hint: '방수·우천 상품', edge: false},
  snow: {label: '눈송이', group: '날씨·빛', hint: '겨울·보온 상품, 연말', edge: true},
  sweep: {label: '빛이 지나감', group: '날씨·빛', hint: '매끈한 표면·가전', edge: false},
  sparkle: {label: '반짝임', group: '날씨·빛', hint: '광채·주얼리', edge: true},
  sunbeam: {label: '햇살', group: '날씨·빛', hint: '자외선 차단·여름·자연광', edge: false},
  motes: {label: '빛 입자', group: '날씨·빛', hint: '캔들·무드 조명·차분한 분위기', edge: true},
  fog: {label: '안개', group: '패션·아웃도어', hint: '새벽·산·캠핑·미스트', edge: false},
  wind: {label: '바람', group: '패션·아웃도어', hint: '바람막이·경량·통기성', edge: true},
  steam: {label: '김이 피어오름', group: '식품·음료', hint: '따뜻한 음식·커피', edge: false},
  droplets: {label: '물방울 맺힘', group: '식품·음료', hint: '신선 식품·과일·차가운 음료', edge: true},
  bubbles: {label: '탄산 기포', group: '식품·음료', hint: '탄산·맥주·에이드', edge: true},
  frost: {label: '얼음 반짝임', group: '식품·음료', hint: '아이스·냉감·쿨링', edge: true},
  petals: {label: '꽃잎 날림', group: '뷰티', hint: '플로럴 향·봄 시즌', edge: true},
  ripple: {label: '물결 반사', group: '뷰티', hint: '수분·보습·워터 제형', edge: false},
  glow: {label: '크림 질감 빛', group: '뷰티', hint: '크림·밤·텍스처', edge: false},
  bokeh: {label: '빛망울', group: '뷰티', hint: '선물·프리미엄·저녁 분위기', edge: true},
  leaves: {label: '낙엽', group: '패션·아웃도어', hint: '가을 시즌', edge: true, seasonal: true},
  speed: {label: '속도선', group: '패션·아웃도어', hint: '러닝·자전거·스피드', edge: true},
  neon: {label: '네온 글로우', group: '테크·가전', hint: '게이밍·RGB·LED', edge: false},
  dataflow: {label: '데이터 흐름', group: '테크·가전', hint: '스마트·무선·AI 기기', edge: true},
  flare: {label: '렌즈 플레어', group: '테크·가전', hint: '카메라·렌즈·광학', edge: false},
  scan: {label: '스캔 라인', group: '테크·가전', hint: '센서·측정·정밀', edge: false},
  confetti: {label: '색종이', group: '시즌·행사', hint: '세일·오픈·이벤트', edge: true, seasonal: true},
  hearts: {label: '하트', group: '시즌·행사', hint: '발렌타인·기념일·선물', edge: true, seasonal: true},
  lights: {label: '크리스마스 불빛', group: '시즌·행사', hint: '크리스마스·연말', edge: false, seasonal: true},
  fireworks: {label: '불꽃놀이', group: '시즌·행사', hint: '새해·런칭·축하', edge: true, seasonal: true},
};

export const isHeroEffect = (v: unknown): v is HeroMotion => typeof v === 'string' && (heroEffectIds as readonly string[]).includes(v);
export const isActionEffect = (v: unknown): v is ActionFx => typeof v === 'string' && (actionEffectIds as readonly string[]).includes(v);
/** 실제 효과 층을 그리는가 (확대·빛 반사·없음은 층이 없다) */
export const drawsLayer = (v: string | undefined): v is EffectId => !!v && v in effectInfo;

// ───────────── 그리기 ─────────────

function seeded(seed: number) { let s = seed; return () => (s = (s * 9301 + 49297) % 233280) / 233280; }
const f = (v: number, d = 1) => v.toFixed(d);

const palette = ['var(--acc)', '#ff5d73', '#ffd166', '#4cc9f0', '#ffffff', '#a78bfa'];

/** 효과 층 HTML. 고정 시드라 매번 같은 그림이 나온다. */
export function effectLayer(id: string | undefined, seed = 7): string {
  if (!drawsLayer(id)) return '';
  const r = seeded(seed);
  const n = (k: number, fn: (i: number) => string) => Array.from({length: k}, (_, i) => fn(i)).join('');
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const wrap = (inner: string) => `<div class="fx ${id}${effectInfo[id].edge ? ' edge' : ''} mot">${inner}</div>`;
  switch (id) {
    case 'rain': return wrap(n(70, () => `<span style="left:${f(r() * 130)}%;animation-duration:${f(0.55 + r() * 0.5, 2)}s;animation-delay:${f(-r() * 1.2, 2)}s;opacity:${f(0.3 + r() * 0.7, 2)}"></span>`));
    case 'snow': return wrap(n(80, () => { const s = 4 + r() * 7; return `<span style="left:${f(r() * 105)}%;width:${f(s)}px;height:${f(s)}px;animation-duration:${f(6 + r() * 5, 2)}s;animation-delay:${f(-r() * 10, 2)}s;opacity:${f(0.6 + r() * 0.4, 2)};--sway:${f(r() * 60 - 30, 0)}px"></span>`; }));
    case 'sweep': return wrap('');
    case 'sparkle': return wrap(n(22, () => { const s = 16 + r() * 22; return `<span style="left:${f(4 + r() * 92)}%;top:${f(6 + r() * 80)}%;width:${f(s, 0)}px;height:${f(s, 0)}px;animation-duration:${f(1.6 + r() * 1.4, 2)}s;animation-delay:${f(-r() * 3, 2)}s"></span>`; }));
    case 'frost': return wrap(n(34, () => { const s = 16 + r() * 22; return `<span style="left:${f(4 + r() * 92)}%;top:${f(8 + r() * 80)}%;width:${f(s, 0)}px;height:${f(s, 0)}px;animation-duration:${f(1.4 + r() * 1.6, 2)}s;animation-delay:${f(-r() * 3, 2)}s"></span>`; }));
    case 'steam': return wrap(n(8, i => `<span style="left:${f(40 + r() * 20)}%;animation-duration:${f(3.5 + r() * 2, 2)}s;animation-delay:${f(-i * 0.8, 2)}s"></span>`));
    case 'droplets': return wrap(n(34, () => { const s = 14 + r() * 20; return `<span style="left:${f(3 + r() * 94)}%;top:${f(6 + r() * 76)}%;width:${f(s)}px;height:${f(s * 1.15)}px;animation-duration:${f(5 + r() * 4, 2)}s;animation-delay:${f(-r() * 8, 2)}s"></span>`; }));
    case 'bubbles': return wrap(n(54, () => { const s = 6 + r() * 14; return `<span style="left:${f(3 + r() * 94)}%;width:${f(s)}px;height:${f(s)}px;animation-duration:${f(2.6 + r() * 3, 2)}s;animation-delay:${f(-r() * 6, 2)}s;--sway:${f(r() * 40 - 20, 0)}px"></span>`; }));
    case 'petals': return wrap(n(30, () => { const s = 24 + r() * 18; return `<span style="left:${f(r() * 100)}%;width:${f(s)}px;height:${f(s * 0.72)}px;animation-duration:${f(6 + r() * 5, 2)}s;animation-delay:${f(-r() * 11, 2)}s;--sway:${f(-60 - r() * 160, 0)}px;--rot:${f(240 + r() * 400, 0)}deg;background:linear-gradient(135deg,${pick(['#ffc2d6', '#ffb0c8', '#ffd6e2'])},${pick(['#f0628f', '#e2557f', '#ff7aa2'])})"></span>`; }));
    case 'leaves': return wrap(n(24, () => { const s = 28 + r() * 20; return `<span style="left:${f(r() * 100)}%;width:${f(s)}px;height:${f(s * 0.62)}px;animation-duration:${f(6 + r() * 5, 2)}s;animation-delay:${f(-r() * 11, 2)}s;--sway:${f(-80 - r() * 180, 0)}px;--rot:${f(300 + r() * 420, 0)}deg;background:linear-gradient(135deg,${pick(['#f6a04d', '#e8742f', '#d9532b', '#c98b2b'])},${pick(['#9c3d1c', '#b5651d', '#8a4b16'])})"></span>`; }));
    case 'ripple': return wrap('<i></i><i></i>');
    case 'glow': return wrap('<i></i><i></i>');
    case 'bokeh': return wrap(n(16, () => { const s = 40 + r() * 80; return `<span style="left:${f(r() * 100)}%;top:${f(r() * 100)}%;width:${f(s, 0)}px;height:${f(s, 0)}px;--c:${pick(['var(--acc)', '#fff4d6', '#ffffff', '#ffd9a8'])};animation-duration:${f(5 + r() * 4, 2)}s;animation-delay:${f(-r() * 9, 2)}s;--dx:${f(r() * 60 - 30, 0)}px;--dy:${f(-20 - r() * 50, 0)}px"></span>`; }));
    case 'motes': return wrap(n(34, () => { const s = 3 + r() * 5; return `<span style="left:${f(r() * 100)}%;top:${f(10 + r() * 85)}%;width:${f(s)}px;height:${f(s)}px;animation-duration:${f(5 + r() * 4, 2)}s;animation-delay:${f(-r() * 9, 2)}s;--dx:${f(r() * 80 - 40, 0)}px;--dy:${f(-40 - r() * 90, 0)}px"></span>`; }));
    case 'sunbeam': return wrap(n(24, () => { const s = 3 + r() * 4; return `<span style="left:${f(r() * 70)}%;top:${f(r() * 80)}%;width:${f(s)}px;height:${f(s)}px;animation-duration:${f(6 + r() * 4, 2)}s;animation-delay:${f(-r() * 10, 2)}s;--dx:${f(r() * 60, 0)}px;--dy:${f(r() * 60 - 30, 0)}px"></span>`; }));
    case 'fog': return wrap('<i></i><i></i><i></i>');
    case 'wind': return wrap(n(30, () => `<span style="top:${f(6 + r() * 88)}%;width:${f(120 + r() * 200, 0)}px;animation-duration:${f(1.6 + r() * 1.6, 2)}s;animation-delay:${f(-r() * 3.2, 2)}s;opacity:${f(0.55 + r() * 0.45, 2)}"></span>`));
    case 'speed': return wrap(n(42, () => `<span style="top:${f(4 + r() * 92)}%;width:${f(180 + r() * 300, 0)}px;height:${f(2 + r() * 3)}px;animation-duration:${f(0.5 + r() * 0.6, 2)}s;animation-delay:${f(-r() * 1.1, 2)}s;opacity:${f(0.6 + r() * 0.4, 2)}"></span>`));
    case 'neon': return wrap('<i></i><i></i>');
    case 'dataflow': return wrap(n(28, i => i % 3 === 2
      ? `<span class="v" style="left:${f(4 + r() * 92)}%;animation-duration:${f(1.8 + r() * 1.6, 2)}s;animation-delay:${f(-r() * 3.4, 2)}s"></span>`
      : `<span style="top:${f(4 + r() * 92)}%;animation-duration:${f(1.6 + r() * 1.8, 2)}s;animation-delay:${f(-r() * 3.4, 2)}s"></span>`));
    case 'flare': return wrap([[0.32, 46, '#9ad7ff'], [0.5, 22, '#ffd27a'], [0.66, 90, '#b49bff'], [0.86, 34, '#8ff0c8'], [1.08, 120, '#ff9fbd']]
      .map(([t, s, c]) => `<span style="left:${f(82 - 64 * (t as number))}%;top:${f(18 + 64 * (t as number))}%;width:${s}px;height:${s}px;--c:${c}"></span>`).join('') + '<b></b>');
    case 'scan': return wrap('<b></b><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>');
    case 'confetti': return wrap(n(56, () => `<span style="left:${f(r() * 100)}%;width:${f(7 + r() * 6)}px;height:${f(10 + r() * 8)}px;background:${pick(palette)};animation-duration:${f(3.2 + r() * 2.6, 2)}s;animation-delay:${f(-r() * 6, 2)}s;--sway:${f(r() * 120 - 60, 0)}px;--rot:${f(360 + r() * 720, 0)}deg"></span>`));
    case 'hearts': return wrap(n(20, () => `<span style="left:${f(3 + r() * 94)}%;--s:${f(0.8 + r() * 1.3, 2)};background:${pick(['#ff5d8f', '#ff8fab', '#ff3b6b', 'var(--acc)', '#ffc2d4'])};animation-duration:${f(4 + r() * 3, 2)}s;animation-delay:${f(-r() * 7, 2)}s;--sway:${f(r() * 80 - 40, 0)}px"></span>`));
    case 'lights': {
      const N = 21, colors = ['#ff4d4d', '#ffd23f', '#3ddc84', '#4cc9f0', '#ff9f1c'];
      const pts = Array.from({length: N}, (_, i) => { const x = (i + 0.5) / N * 100; const y = 14 + 46 * Math.sin(Math.PI * ((x / 100 * 3) % 1)); return [x, y] as const; });
      const wire = `<svg viewBox="0 0 100 80" preserveAspectRatio="none"><path d="M0 14 ${Array.from({length: 61}, (_, i) => { const x = i / 60 * 100; return `L${f(x, 2)} ${f(14 + 46 * Math.sin(Math.PI * ((x / 100 * 3) % 1)) * 0.95, 2)}`; }).join(' ')}"/></svg>`;
      return wrap(wire + pts.map(([x, y], i) => `<span style="left:${f(x, 2)}%;top:${f(y)}px;--c:${colors[i % colors.length]};animation-delay:${f(-(i % 3) * 0.6, 2)}s"></span>`).join(''));
    }
    case 'fireworks': return wrap([[22, 30, '#ffd166', 0], [74, 24, '#ff5d73', -0.8], [50, 52, 'var(--acc)', -1.6], [86, 58, '#4cc9f0', -2.2]]
      .map(([x, y, c, d]) => `<div class="burst" style="left:${x}%;top:${y}%;--c:${c};animation-delay:${d}s">${n(16, i => `<i style="--a:${i * 22.5}deg;animation-delay:${d}s"></i>`)}</div>`).join(''));
    default: return '';
  }
}

/** 효과 층 스타일. 상세페이지 CSS 에 함께 들어간다. */
export const effectCss = `
.fx{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden;--fall:640px}
.fx.edge{-webkit-mask-image:radial-gradient(ellipse 30% 34% at 50% 55%,rgba(0,0,0,.38),#000 100%);mask-image:radial-gradient(ellipse 30% 34% at 50% 55%,rgba(0,0,0,.38),#000 100%)}
.has-fx>.fx{z-index:0;--fall:560px}
.has-fx>.fx.edge{-webkit-mask-image:radial-gradient(ellipse 44% 34% at 50% 52%,rgba(0,0,0,.12),#000 100%);mask-image:radial-gradient(ellipse 44% 34% at 50% 52%,rgba(0,0,0,.12),#000 100%)}
.has-fx>:not(.fx){position:relative;z-index:1}
.rain{inset:-200px 0 0;opacity:.55;overflow:visible}
.rain span{position:absolute;top:-120px;width:1.5px;height:90px;background:linear-gradient(rgba(220,236,255,0),rgba(220,236,255,.85));transform:rotate(14deg);animation:drop linear infinite}
@keyframes drop{to{transform:translate(-230px,1060px) rotate(14deg)}}
.snow span{position:absolute;top:-20px;border-radius:50%;background:#fff;filter:blur(1px);animation:snowfall linear infinite}
@keyframes snowfall{to{transform:translate(var(--sway),var(--fall))}}
.sweep{left:-60%;right:auto;width:60%;background:linear-gradient(105deg,transparent 0,rgba(255,255,255,0) 30%,rgba(255,255,255,.5) 50%,rgba(255,255,255,0) 70%,transparent 100%);animation:sweep 4s ease-in-out infinite}
@keyframes sweep{0%{transform:translateX(0)}70%,100%{transform:translateX(270%)}}
.sparkle span,.frost span{position:absolute;background:radial-gradient(circle,#fff 0 18%,transparent 19%),conic-gradient(from 45deg,transparent 0 10%,rgba(255,255,255,.95) 12.5%,transparent 15% 35%,rgba(255,255,255,.95) 37.5%,transparent 40% 60%,rgba(255,255,255,.95) 62.5%,transparent 65% 85%,rgba(255,255,255,.95) 87.5%,transparent 90%);-webkit-mask:radial-gradient(circle,#000 30%,transparent 72%);mask:radial-gradient(circle,#000 30%,transparent 72%);animation:twinkle ease-in-out infinite;opacity:0;filter:drop-shadow(0 0 6px rgba(255,240,200,.9))}
.frost span{filter:drop-shadow(0 0 7px rgba(150,210,255,.95))}
.frost:before{content:"";position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%,transparent 50%,rgba(170,215,255,.5) 100%)}
@keyframes twinkle{0%,100%{opacity:0;transform:scale(.3) rotate(0)}50%{opacity:1;transform:scale(1) rotate(45deg)}}
.steam span{position:absolute;bottom:30%;width:110px;height:240px;margin-left:-55px;border-radius:50%;background:radial-gradient(ellipse at 50% 60%,rgba(255,255,255,.62),rgba(255,255,255,0) 68%);filter:blur(12px);animation:steam ease-out infinite}
@keyframes steam{0%{opacity:0;transform:translate(0,40px) scale(.5,.6)}30%{opacity:1}60%{transform:translate(18px,-160px) scale(1,1.1)}100%{opacity:0;transform:translate(-14px,-320px) scale(1.5,1.4)}}
.droplets span{position:absolute;opacity:0;border-radius:50% 50% 50% 50%/58% 58% 42% 42%;background:radial-gradient(circle at 34% 28%,rgba(255,255,255,.95) 0 11%,rgba(255,255,255,.22) 22%,rgba(255,255,255,.06) 55%,rgba(255,255,255,.4) 78%,rgba(255,255,255,0) 82%);box-shadow:0 3px 4px rgba(0,0,0,.22),inset 0 -2px 3px rgba(255,255,255,.4);animation:bead ease-in infinite}
@keyframes bead{0%{opacity:0;transform:scale(.3)}15%{opacity:1;transform:scale(1)}70%{opacity:1;transform:translateY(0)}100%{opacity:0;transform:translateY(80px) scaleY(1.3)}}
.bubbles span{position:absolute;bottom:-20px;border-radius:50%;border:1.5px solid rgba(255,255,255,.8);background:radial-gradient(circle at 32% 30%,rgba(255,255,255,.7) 0 14%,rgba(255,255,255,.08) 30%,transparent 60%);animation:fizz ease-in infinite}
@keyframes fizz{0%{opacity:0;transform:translate(0,0)}12%{opacity:1}50%{transform:translate(var(--sway),calc(var(--fall) * -.5))}90%{opacity:.9}100%{opacity:0;transform:translate(0,calc(var(--fall) * -1))}}
.petals span,.leaves span{position:absolute;top:-40px;border-radius:100% 0 100% 0;opacity:.96;box-shadow:inset -2px -2px 5px rgba(0,0,0,.18);filter:drop-shadow(0 3px 4px rgba(0,0,0,.3));animation:flutter linear infinite}
.leaves span{border-radius:0 100% 0 100%}
@keyframes flutter{0%{transform:translate(0,0) rotate3d(1,.4,.2,0deg)}50%{transform:translate(calc(var(--sway) * .4),calc(var(--fall) * .5)) rotate3d(1,.4,.2,calc(var(--rot) * .5))}100%{transform:translate(var(--sway),var(--fall)) rotate3d(1,.4,.2,var(--rot))}}
.ripple i{position:absolute;inset:-10%;opacity:.8;filter:blur(2px);background:repeating-radial-gradient(ellipse 70% 32% at 30% 115%,rgba(220,240,255,0) 0 22px,rgba(230,245,255,.75) 28px,rgba(220,240,255,0) 36px);-webkit-mask-image:linear-gradient(transparent 52%,#000 82%);mask-image:linear-gradient(transparent 52%,#000 82%);animation:caustic 5s ease-in-out infinite alternate}
.ripple i+i{background:repeating-radial-gradient(ellipse 60% 28% at 75% 120%,rgba(255,255,255,0) 0 16px,rgba(255,255,255,.65) 21px,rgba(255,255,255,0) 28px);opacity:.6;animation-duration:6.5s;animation-direction:alternate-reverse}
@keyframes caustic{0%{transform:translate(0,0) scale(1)}100%{transform:translate(-30px,-18px) scale(1.06)}}
.glow i{position:absolute;width:60%;height:80%;left:-5%;top:10%;border-radius:50%;background:radial-gradient(ellipse,rgba(255,250,238,.95),rgba(255,240,215,.35) 38%,rgba(255,240,215,0) 66%);mix-blend-mode:soft-light;animation:glowdrift 6s ease-in-out infinite alternate}
.glow i+i{left:45%;top:0;width:50%;height:60%;mix-blend-mode:screen;opacity:.55;animation-duration:7s;animation-direction:alternate-reverse}
@keyframes glowdrift{0%{transform:translate(0,0) scale(1)}100%{transform:translate(28%,-6%) scale(1.15)}}
.bokeh span,.motes span,.sunbeam span{position:absolute;border-radius:50%;animation:float ease-in-out infinite}
.bokeh span{margin:-50px 0 0 -50px;background:radial-gradient(circle,color-mix(in srgb,var(--c) 55%,transparent) 0 52%,color-mix(in srgb,var(--c) 22%,transparent) 66%,transparent 70%);filter:blur(1px)}
.motes span,.sunbeam span{background:#fff3d0;box-shadow:0 0 8px 2px rgba(255,226,150,.8)}
@keyframes float{0%{opacity:0;transform:translate(0,0) scale(.7)}25%,70%{opacity:1}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(1)}}
.sunbeam:before{content:"";position:absolute;inset:0;transform-origin:6% -30%;background:repeating-conic-gradient(from 105deg at 6% -30%,rgba(255,244,214,0) 0deg 4deg,rgba(255,242,205,.8) 5.5deg 7.5deg,rgba(255,244,214,0) 9deg 15deg);-webkit-mask-image:linear-gradient(155deg,#000 5%,transparent 80%);mask-image:linear-gradient(155deg,#000 5%,transparent 85%);opacity:.75;filter:blur(3px);animation:rays 6s ease-in-out infinite alternate}
@keyframes rays{0%{opacity:.55;transform:rotate(-2deg)}100%{opacity:.85;transform:rotate(3deg)}}
.fog i{position:absolute;left:0;bottom:-10%;width:200%;height:60%;background:radial-gradient(ellipse 12% 40% at 12% 60%,rgba(255,255,255,.85),transparent 70%),radial-gradient(ellipse 16% 34% at 34% 70%,rgba(255,255,255,.75),transparent 70%);background-size:50% 100%;filter:blur(14px);animation:fogdrift 14s linear infinite}
.fog i:nth-child(2){bottom:20%;height:50%;opacity:.8;animation-duration:20s;animation-direction:reverse}
.fog i:nth-child(3){bottom:45%;height:40%;opacity:.55;animation-duration:26s}
@keyframes fogdrift{to{transform:translateX(-50%)}}
.wind span{position:absolute;left:-340px;height:3px;border-radius:3px;background:linear-gradient(90deg,transparent,#fff,transparent);filter:drop-shadow(0 0 3px rgba(255,255,255,.6));animation:gust ease-in-out infinite}
@keyframes gust{0%{transform:translate(0,0)}50%{transform:translate(620px,-12px)}100%{transform:translate(1260px,8px)}}
.speed span{position:absolute;left:100%;border-radius:3px;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--acc) 60%,#fff),transparent);filter:drop-shadow(0 0 4px color-mix(in srgb,var(--acc) 60%,transparent));animation:dash linear infinite}
@keyframes dash{to{transform:translateX(-1400px)}}
.neon i{position:absolute;inset:0;box-shadow:inset 26px 0 60px -10px rgba(255,61,242,.75),inset -26px 0 60px -10px rgba(34,225,255,.75),inset 4px 0 0 rgba(255,140,250,.95),inset -4px 0 0 rgba(140,240,255,.95);animation:flicker 3s linear infinite}
.neon i+i{inset:auto 8% 24% 8%;height:5px;border-radius:5px;background:linear-gradient(90deg,#ff3df2,#fff 50%,#22e1ff);box-shadow:0 0 14px 4px rgba(255,61,242,.7),0 0 44px 10px rgba(34,225,255,.45);animation:neonline 3s ease-in-out infinite}
@keyframes flicker{0%,18%,22%,60%,100%{opacity:1}20%,62%{opacity:.45}}
@keyframes neonline{0%,100%{opacity:.55;transform:scaleX(.7)}50%{opacity:1;transform:scaleX(1)}}
.dataflow:before{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.12) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.12) 1px,transparent 1px);background-size:44px 44px}
.dataflow span{position:absolute;left:-200px;width:200px;height:3px;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--acc) 80%,#fff));box-shadow:0 0 8px color-mix(in srgb,var(--acc) 70%,transparent);animation:flowx linear infinite}
.dataflow span.v{left:auto;top:-200px;width:3px;height:200px;background:linear-gradient(transparent,color-mix(in srgb,var(--acc) 80%,#fff));animation-name:flowy}
@keyframes flowx{to{transform:translateX(1260px)}}
@keyframes flowy{to{transform:translateY(960px)}}
.flare{animation:flarepan 6s ease-in-out infinite alternate}
.flare:before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 82% 18%,rgba(255,255,255,1) 0 2.5%,rgba(255,228,180,.7) 7%,rgba(255,210,150,0) 30%)}
.flare b{position:absolute;left:50%;top:18%;width:64%;height:4px;margin-top:-1px;background:linear-gradient(90deg,transparent,rgba(255,240,220,.8),transparent);filter:blur(1px)}
.flare span{position:absolute;border-radius:50%;transform:translate(-50%,-50%);background:radial-gradient(circle,color-mix(in srgb,var(--c) 40%,transparent) 0 55%,color-mix(in srgb,var(--c) 65%,transparent) 66%,transparent 70%);mix-blend-mode:screen}
@keyframes flarepan{0%{transform:translate(0,0);opacity:.75}100%{transform:translate(-36px,14px);opacity:1}}
.scan b{position:absolute;left:0;right:0;top:0;height:3px;background:color-mix(in srgb,var(--acc) 60%,#fff);box-shadow:0 0 18px 4px color-mix(in srgb,var(--acc) 70%,transparent);animation:scan 3s ease-in-out infinite alternate}
.scan b:after{content:"";position:absolute;left:0;right:0;bottom:3px;height:90px;background:linear-gradient(transparent,color-mix(in srgb,var(--acc) 22%,transparent))}
.scan .c{position:absolute;width:48px;height:48px;border:3px solid color-mix(in srgb,var(--acc) 75%,#fff);opacity:.9}
.scan .tl{left:14%;top:20%;border-right:0;border-bottom:0}.scan .tr{right:14%;top:20%;border-left:0;border-bottom:0}
.scan .bl{left:14%;bottom:20%;border-right:0;border-top:0}.scan .br{right:14%;bottom:20%;border-left:0;border-top:0}
@keyframes scan{from{transform:translateY(110px)}to{transform:translateY(450px)}}
.confetti span{position:absolute;top:-30px;border-radius:2px;animation:confetti linear infinite}
@keyframes confetti{0%{transform:translate(0,0) rotate3d(1,.3,.2,0deg)}100%{transform:translate(var(--sway),var(--fall)) rotate3d(1,.3,.2,var(--rot))}}
.hearts span{position:absolute;bottom:-30px;width:24px;height:22px;clip-path:path("M12 21.5C5 16.6 1 12.7 1 7.8 1 4.3 3.7 1.6 7 1.6c2 0 3.8 1 5 2.6 1.2-1.6 3-2.6 5-2.6 3.3 0 6 2.7 6 6.2 0 4.9-4 8.8-11 13.7z");animation:heartup ease-in infinite}
@keyframes heartup{0%{opacity:0;transform:translate(0,0) scale(var(--s))}15%{opacity:.95}50%{transform:translate(var(--sway),calc(var(--fall) * -.5)) scale(var(--s))}100%{opacity:0;transform:translate(0,calc(var(--fall) * -1)) scale(calc(var(--s) * 1.2))}}
.lights svg{position:absolute;left:0;top:0;width:100%;height:80px;overflow:visible}
.lights path{fill:none;stroke:rgba(255,255,255,.35);stroke-width:1.5;vector-effect:non-scaling-stroke}
.lights span{position:absolute;width:12px;height:17px;margin-left:-6px;border-radius:50% 50% 45% 45%;background:var(--c);box-shadow:0 0 12px 4px color-mix(in srgb,var(--c) 70%,transparent),0 0 36px 10px color-mix(in srgb,var(--c) 30%,transparent);animation:bulb 1.8s ease-in-out infinite}
@keyframes bulb{0%,100%{opacity:1}50%{opacity:.3}}
.fireworks .burst{position:absolute;width:0;height:0}
.fireworks i{position:absolute;width:5px;height:5px;margin:-2.5px;border-radius:50%;background:var(--c);box-shadow:0 0 8px 2px var(--c);animation:burst 2.6s ease-out infinite}
@keyframes burst{0%{opacity:0;transform:rotate(var(--a)) translateX(0)}8%{opacity:1}75%{opacity:.9}100%{opacity:0;transform:rotate(var(--a)) translateX(110px) translateY(30px)}}
`;
