import type {Block, DetailPage, RichText} from './schema.ts';
import {flowIssues} from './flow.ts';
import {drawsLayer, effectInfo, isActionEffect, isHeroEffect} from './effects.ts';

// 생성 결과를 고객에게 보여주기 전에 거치는 자동 검수.
// error 가 하나라도 있으면 화면에 내보내지 않고 기획 단계로 돌려보낸다.
// warn 은 판매자가 채워야 할 빈칸 등으로, 미리보기는 되지만 다운로드 전에 안내한다.

export type Issue = {level: 'error' | 'warn'; block: string; code: string; message: string};

/** 의약품 오인, 근거 없는 최상급, 과장 표현 */
export const bannedPatterns: {re: RegExp; why: string; plain: string; tip: string}[] = [
  {re: /치료|완치|특효|예방(?:효과|합니다|해)/, why: '의약품 오인 표현', plain: '약처럼 병을 고친다는 뜻이라 일반 상품에는 쓸 수 없어요.', tip: '‘편안하게’, ‘산뜻하게’처럼 사용감으로 바꿔 보세요.'},
  {re: /최고의?|최상의?|1위|넘버\s?원|No\.?\s?1/i, why: '근거 없는 최상급', plain: '수상·조사 결과 같은 증명 자료가 없으면 쓸 수 없어요.', tip: '‘자신 있게 권하는’, ‘꼼꼼하게 만든’처럼 바꿔 보세요.'},
  {re: /100\s?%|완벽(?:한|하게)?|완전\s?방수|유일(?:한)?|최초/, why: '근거 없는 단정 표현', plain: '100%·완벽·유일처럼 딱 잘라 말하면 증명하기 어려워요.', tip: '‘생활 방수’, ‘꼼꼼하게’처럼 실제 범위로 바꿔 보세요.'},
  {re: /부작용\s?없|누구나\s?효과/, why: '효과 보장 표현', plain: '누구에게나 효과가 있다고 약속하는 말은 쓸 수 없어요.', tip: '‘이런 분께 추천해요’처럼 바꿔 보세요.'},
];

/** 화장품: 기능성 심사 사실이 없으면 의료 시술·기능성 오인 표현 금지 (화장품 표시·광고 관리 지침) */
export const beautyFunctionalPatterns: {re: RegExp; why: string; plain: string; tip: string}[] = [
  {re: /실\s?리프팅|안면\s?거상|V\s?라인|윤곽\s?개선/, why: '의료 시술 연상 표현', plain: '시술처럼 보이는 말은 화장품 광고에 쓸 수 없어요.', tip: '‘탄력 있어 보이게’처럼 바꿔 보세요.'},
  {re: /주름\s?개선|미백|자외선\s?차단/, why: '기능성 화장품 효능 표현 (심사 사실 필요)', plain: '식약처 기능성 심사를 받은 제품만 쓸 수 있어요.', tip: '기능성 심사를 받은 제품이면 그대로 진행해 주세요.'},
];

const plain = (t: RichText) => t.replace(/\[\[|\]\]|\*\*/g, '');

export type AdClaim = {phrase: string; why: string; plain: string; tip: string};
/** 광고법에 걸릴 수 있는 표현을 찾는다. 만들기 전에 판매자에게 알리고 진행 여부를 묻는 데 쓴다(대표 지시 2026-12-13: 빼지 말고 알린다). */
export function findAdClaims(text: string, category?: string): AdClaim[] {
  const t = plain(text);
  const out: AdClaim[] = [];
  for (const {re, why, plain: easy, tip} of [...bannedPatterns, ...(category === 'beauty' ? beautyFunctionalPatterns : [])]) {
    const m = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const hit of t.matchAll(m)) if (!out.some(o => o.phrase === hit[0])) out.push({phrase: hit[0], why, plain: easy, tip});
  }
  return out;
}

// Only a complete production instruction in the seller's notes may be
// skipped. Quoted copy, catalogue fields and generated text still use the
// normal advertising review. Never mutate the instructions sent to the AI.
export function findInputClaims(text:string,category:string,where:string) {
  if(where!=='추가요청')return findAdClaims(text,category);
  const copy=text.split(/[\r\n\t]+|(?<=[.!?。])\s+/u).filter(part=>
    !/^(?:최고|최상)의?\s*이미지\s*스킬을?\s*(?:적용|활용|사용)(?:해(?:서)?\s*(?:만들어|제작해))?\s*(?:해\s*)?(?:줘|주세요|주십시오)[.!?。]*$/u.test(part.trim()));
  return findAdClaims(copy.join('\n'),category);
}

/** 화면 폭 기준 글자 폭. 한글 1, 숫자·대문자 0.62, 소문자 0.55, 공백 0.3 */
export function textUnits(t: RichText): number {
  let u = 0;
  for (const ch of plain(t)) {
    if (/[가-힣ㄱ-ㆎ]/.test(ch)) u += 1;
    else if (ch === ' ') u += 0.3;
    else if (/[A-Z0-9]/.test(ch)) u += 0.62;
    else if (/[a-z]/.test(ch)) u += 0.55;
    else if (/[×·°%~\-/]/.test(ch)) u += 0.5;
    else u += 0.35;
  }
  return Math.round(u * 10) / 10;
}

/** 한 줄 최대 폭. 860px 페이지, 좌우 여백 64px 기준 */
export const lineLimit = {hero: 10.2, h2: 14, outro: 12, lead: 30, small: 22} as const;

/** 360px 큰 글자(m360)에서 글자 크기가 커진 만큼 한 줄 폭을 줄인다 (기본 크기 ÷ 큰 크기). */
const mobileFactor = (type: Block['type'], field: string) =>
  field === 'title' ? (type === 'hero' ? 76 / 82 : 52 / 64) : field === 'lead' ? 23 / 34 : field === 'badge' ? 17 / 30
  : field === 'item' ? 36 / 50 : field === 'item.body' ? 21 / 34 : field === 'callout' ? 16 / 32 : field === 'callout.sub' ? 13 / 28 : 1;

function blockCopy(b: Block, mobile = false): {field: string; text: string; limit?: number; maxLines?: number; lines?: number}[] {
  const all = blockCopyBase(b);
  return mobile ? all.map(c => (c.limit ? {...c, limit: Math.round(c.limit * mobileFactor(b.type, c.field) * 10) / 10} : c)) : all;
}

function blockCopyBase(b: Block): {field: string; text: string; limit?: number; maxLines?: number; lines?: number}[] {
  const out: {field: string; text: string; limit?: number; maxLines?: number; lines?: number}[] = [];
  const lines = (field: string, arr: RichText[] | undefined, limit: number, maxLines: number) => {
    if (!arr) return;
    arr.forEach(text => out.push({field, text, limit, maxLines, lines: arr.length}));
  };
  if (b.eyebrow) out.push({field: 'eyebrow', text: b.eyebrow});
  const titleLimit = b.type === 'hero' ? lineLimit.hero : b.type === 'outro' ? lineLimit.outro : lineLimit.h2;
  lines('title', b.title, titleLimit, 3);
  switch (b.type) {
    case 'hero': lines('lead', b.lead, lineLimit.lead, 2); b.badges?.forEach(t => out.push({field: 'badge', text: t, limit: 12})); break;
    case 'empathy': b.pains.forEach(p => { out.push({field: 'pain', text: p.title, limit: 17}); out.push({field: 'pain.sub', text: p.sub, limit: 30}); }); lines('answer', b.answer, 20, 2); break;
    case 'glance': b.points.forEach(p => { out.push({field: 'point', text: p.title, limit: 8}); lines('point.sub', p.sub, 12, 2); }); break;
    case 'features': b.items.forEach(i => { out.push({field: 'item', text: i.title, limit: 12}); lines('item.body', i.body, 30, 2); }); b.icons?.forEach(i => lines('icon', i.label, 6, 2)); break;
    case 'feature': lines('lead', b.lead, lineLimit.lead, 2); b.callouts?.forEach(c => { out.push({field: 'callout', text: c.title, limit: 12}); if (c.sub) out.push({field: 'callout.sub', text: c.sub, limit: 16}); }); b.tiles?.forEach(t => { out.push({field: 'tile', text: t.title, limit: 9}); if (t.sub) out.push({field: 'tile.sub', text: t.sub, limit: 11}); }); break;
    case 'demo': case 'buy': lines('lead', b.lead, lineLimit.lead, 2); if (b.type === 'demo') b.callouts?.forEach(c => { out.push({field: 'callout', text: c.title, limit: 12}); if (c.sub) out.push({field: 'callout.sub', text: c.sub, limit: 16}); }); break;
    case 'scenes': b.scenes.forEach(s => { out.push({field: 'scene', text: s.title, limit: 14}); out.push({field: 'scene.body', text: s.body, limit: 30}); }); break;
    case 'angles': b.shots.forEach(s => out.push({field: 'shot', text: s.label, limit: 10})); break;
    case 'gallery': b.tiles.forEach(t => { out.push({field: 'tile', text: t.title, limit: 10}); if (t.sub) out.push({field: 'tile.sub', text: t.sub, limit: 15}); }); break;
    case 'swatches': b.colors.forEach(c => out.push({field: 'color', text: c.name, limit: 6})); break;
    case 'stats': lines('lead', b.lead, lineLimit.lead, 2); b.stats.forEach(s => { out.push({field: 'stat', text: s.value, limit: 7}); out.push({field: 'stat.label', text: s.label, limit: 8}); }); break;
    default: break;
  }
  return out;
}

const maxItems: Partial<Record<Block['type'], [string, number, number]>> = {
  empathy: ['pains', 1, 3],
  glance: ['points', 3, 3],
  features: ['items', 1, 3],
  scenes: ['scenes', 2, 4],
  angles: ['shots', 3, 6],
  gallery: ['tiles', 2, 6],
  swatches: ['colors', 2, 5],
  stats: ['stats', 2, 4],
};

const normNum = (s: string) => s.replace(/,/g, '');

// Keep a quantity together with its unit (and a resolution or dimension tuple
// in its original order). A price, a year and a frequency are not interchangeable.
function quantities(value: string): string[] {
  const src = normNum(value.normalize('NFKC')).toLowerCase().replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1×');
  const aliases: Record<string, string> = {'인치': 'inch', inches: 'inch', '″':'inch', '′′':'inch', '"':'inch', '헤르츠':'hz', '밀리리터':'ml', '그램':'g', '개입':'개', '퍼센트':'%'};
  const result: string[] = [];
  const measurements = /(\d+(?:\.\d+)?(?:×\d+(?:\.\d+)?)*)[ \t]*(인치|인치형|″|′′|"|헤르츠|밀리리터|그램|개입|개|년|원|퍼센트|%|(?:inches|inch|ghz|mhz|khz|hz|mm|cm|ml|kg|mg|mah|ms|ppm|gb|tb|g|w|r|m|l)(?![a-z]))/g;
  for (const [, num, unit] of src.matchAll(measurements)) result.push(num + ':' + (aliases[unit] ?? unit));
  for (const [tuple] of src.matchAll(/\d+(?:\.\d+)?(?:×\d+(?:\.\d+)?)+/g)) result.push(tuple);
  return result;
}

export function validatePage(page: DetailPage): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], block: string, code: string, message: string) => issues.push({level, block, code, message});
  const ids = new Set(page.images.map(i => i.id));
  const byId = new Map(page.images.map(i => [i.id, i]));

  // 1. 구성: 첫 구역은 후킹, 마지막은 구매 유도·마무리
  const types = page.blocks.map(b => b.type);
  if (types[0] !== 'hero') add('error', page.blocks[0]?.id ?? '-', 'order.hero', '첫 구역은 후킹(hero)이어야 합니다.');
  if (!types.includes('buy')) add('error', '-', 'order.buy', '구매 안내(buy) 구역이 없습니다.');
  const last = types[types.length - 1];
  if (last !== 'buy' && last !== 'outro') add('error', page.blocks[page.blocks.length - 1]?.id ?? '-', 'order.last', '마지막 구역은 구매 안내나 마무리여야 합니다.');
  for (const f of flowIssues(page.blocks, !page.campaign && (page.beautyCampaign || page.productCampaign))) add(f.level, '-', f.code, f.message);
  if (page.product.offer.url != null && !/^https:\/\/[^\s"'<>]+$/.test(page.product.offer.url)) add('error', 'buy', 'offer.url', '구매 링크는 https 주소여야 합니다.');
  // 1-1. 분위기 효과: 알려진 효과만, 한 페이지 최대 2개, 이어진 구역에 겹치지 않게
  const fxUsed: {id: string; fx: string; at: number}[] = [];
  page.blocks.forEach((b, at) => {
    if (b.type === 'hero') {
      if (b.motion != null && !isHeroEffect(b.motion)) add('error', b.id, 'fx.unknown', `첫 화면에 쓸 수 없는 효과입니다: ${b.motion}`);
      else if (b.variant === 'scene' && drawsLayer(b.motion)) fxUsed.push({id: b.id, fx: b.motion, at});
    }
    if (b.type === 'buy' || b.type === 'outro') {
      if (b.fx != null && b.fx !== 'none' && !isActionEffect(b.fx)) add('error', b.id, 'fx.unknown', `구매 유도 구역에 쓸 수 없는 효과입니다: ${b.fx}`);
      else if (drawsLayer(b.fx)) fxUsed.push({id: b.id, fx: b.fx, at});
    }
  });
  if (fxUsed.length > 2) add('error', fxUsed[2].id, 'fx.count', `분위기 효과는 한 페이지에 2개까지입니다(지금 ${fxUsed.length}개). 페이지가 산만해집니다.`);
  for (let i = 1; i < fxUsed.length; i++) if (fxUsed[i].at - fxUsed[i - 1].at === 1) add('error', fxUsed[i].id, 'fx.adjacent', '분위기 효과가 이어진 두 구역에 연달아 들어갔습니다. 하나만 남겨 주세요.');
  for (const u of fxUsed) if (effectInfo[u.fx as keyof typeof effectInfo]?.seasonal) add('warn', u.id, 'fx.season', `시즌 효과(${effectInfo[u.fx as keyof typeof effectInfo].label})입니다. 행사가 끝나면 바꿔 주세요.`);
  const seen = new Set<string>();
  for (const b of page.blocks) {
    if (seen.has(b.id)) add('error', b.id, 'id.duplicate', '구역 ID가 겹칩니다.');
    seen.add(b.id);
  }

  // 2. 사실 근거: 문구 속 숫자는 확인된 사양·가격·상품명에 있어야 한다
  const haystack = normNum([
    page.product.name, page.product.brandLine ?? '', page.sourceDescription ?? '',
    ...page.product.facts.map(f => f.value ?? ''),
    page.product.offer.price != null ? String(page.product.offer.price) : '',
    page.product.offer.delivery ?? '', page.product.offer.badge ?? '',
    ...page.product.offer.policies.map(p => p.value ?? ''),
  ].join(' '));
  const functionalCertified = page.product.facts.some(f => /기능성/.test(f.label) && !!f.value && !/없음|해당\s?없/.test(f.value));
  if (page.product.category === 'beauty' && !functionalCertified) for (const {re, why} of beautyFunctionalPatterns) if (re.test(page.product.name)) add('warn', 'product', 'name.beauty', `상품명에 ${why}이 있습니다. 광고 문구에서는 반복하지 않습니다: "${page.product.name}"`);
  const evidence = [page.product.name, page.product.brandLine ?? '', page.sourceDescription ?? '',
    ...page.product.facts.map(f => f.value ?? ''), ...page.product.offer.policies.map(p => p.value ?? ''),
    page.product.offer.badge ?? '', page.product.offer.delivery ?? '',
    page.product.offer.price == null ? '' : page.product.offer.price + '원'];
  const supported = new Set(evidence.flatMap(quantities));
  const factNumbers = new Set(haystack.match(/\d+(?:\.\d+)?/g) ?? []);

  for (const b of page.blocks) {
    // 3. 정보 밀도
    const rule = maxItems[b.type];
    if (rule && !(page.productCampaign && b.type==='empathy' && !b.pains.length && b.title?.length && b.answer.length)) {
      const n = ((b as unknown as Record<string, unknown[]>)[rule[0]] ?? []).length;
      if (n < rule[1] || n > rule[2]) add('error', b.id, 'density', `${rule[0]} 항목은 ${rule[1]}~${rule[2]}개여야 합니다 (현재 ${n}개).`);
    }
    if (b.type === 'feature' && (b.callouts?.length ?? 0) > 3) add('error', b.id, 'density', '콜아웃은 3개 이하로 둡니다.');
    if (b.type === 'feature' && (b.tiles?.length ?? 0) > 3) add('error', b.id, 'density', '상황 타일은 3개 이하로 둡니다.');
    if (b.type === 'features' && (b.icons?.length ?? 0) > 5) add('error', b.id, 'density', '아이콘 줄은 5개 이하로 둡니다.');

    if (b.type === 'demo') {
      if ((b.callouts?.length ?? 0) > 2) add('error', b.id, 'density', '기능 시연의 설명 표시는 2개 이하로 둡니다.');
      if (!(b.zoom >= 1.2 && b.zoom <= 2.5)) add('error', b.id, 'demo.zoom', '확대 배율은 1.2~2.5배로 둡니다.');
      if ([b.focus.x, b.focus.y].some(v => !(v >= 0 && v <= 100))) add('error', b.id, 'demo.focus', '확대할 위치는 사진 안(0~100%)이어야 합니다.');
      if (b.seconds != null && !(b.seconds >= 4 && b.seconds <= 6)) add('error', b.id, 'demo.seconds', '시연 길이는 4~6초입니다.');
      b.callouts?.forEach(c => { for (const v of [c.x, c.y, c.lx, c.ly]) if (v < 0 || v > 100) add('error', b.id, 'callout.range', '설명 표시 위치는 0~100% 안이어야 합니다.'); });
    }
    for (const c of blockCopy(b, page.typeScale === 'mobile')) {
      // 4. 금지 표현
      for (const {re, why} of bannedPatterns) if (re.test(plain(c.text))) add('error', b.id, 'banned', `${why}: "${plain(c.text)}"`);
      if (page.product.category === 'beauty' && !functionalCertified) for (const {re, why} of beautyFunctionalPatterns) if (re.test(plain(c.text))) add('error', b.id, 'banned.beauty', `${why}: "${plain(c.text)}"`);
      // 5. 줄 길이·줄 수
      if (c.limit && textUnits(c.text) > c.limit) add('error', b.id, 'line.long', `${c.field} 한 줄이 깁니다 (${textUnits(c.text)} > ${c.limit}): "${plain(c.text)}"`);
      if (c.maxLines && (c.lines ?? 0) > c.maxLines) add('error', b.id, 'line.count', `${c.field}는 ${c.maxLines}줄 이하로 씁니다.`);
      // 6. 숫자 근거 (각도 전환 구역의 '360°' 같은 연출 표기는 제외)
      if (!(b.type === 'angles' && c.field === 'eyebrow')) for (const n of normNum(plain(c.text)).match(/\d+(?:\.\d+)?/g) ?? []) {
        if (!factNumbers.has(n)) add('error', b.id, 'fact.unsupported', `확인되지 않은 수치 "${n}": "${plain(c.text)}"`);
      }
      for (const amount of quantities(plain(c.text))) {
        if (!supported.has(amount)) add('error', b.id, 'fact.unit', `사양의 값과 단위를 확인해 주세요. "${plain(c.text)}"`);
      }
      // 7. 강조 표기 짝
      if ((c.text.match(/\[\[/g) ?? []).length !== (c.text.match(/\]\]/g) ?? []).length) add('error', b.id, 'markup', `강조 표기 짝이 맞지 않습니다: "${c.text}"`);
    }

    // 8. 이미지: 존재, 용도별 원본 사용
    const refs: {id: string; needOriginal: boolean}[] = [];
    if (b.type === 'hero' && b.image) refs.push({id: b.image, needOriginal: b.variant === 'studio'});
    if (b.type === 'features') b.items.forEach(i => refs.push({id: i.image, needOriginal: false}));
    if (b.type === 'feature' || b.type === 'demo') refs.push({id: b.image, needOriginal: true});
    if (b.type === 'scenes') b.scenes.forEach(s => refs.push({id: s.image, needOriginal: false}));
    if (b.type === 'angles') b.shots.forEach(s => refs.push({id: s.image, needOriginal: true}));
    if (b.type === 'gallery') b.tiles.forEach(t => refs.push({id: t.image, needOriginal: true}));
    if (b.type === 'buy' && b.image) refs.push({id: b.image, needOriginal:true});
    if (b.type === 'empathy' && b.image) refs.push({id: b.image, needOriginal:false});
    if (b.type === 'stats' && b.image) refs.push({id: b.image, needOriginal: false});
    for (const r of refs) {
      if (!ids.has(r.id)) { add('error', b.id, 'image.missing', `이미지 "${r.id}"가 없습니다.`); continue; }
      const role = byId.get(r.id)!.role;
      if (r.needOriginal && role === 'scene') add('error', b.id, 'image.original', `디테일·각도·콜아웃에는 원본 사진만 씁니다: "${r.id}"`);
    }
    if (b.type === 'feature') b.callouts?.forEach(c => {
      for (const v of [c.x, c.y, c.lx, c.ly]) if (v < 0 || v > 100) add('error', b.id, 'callout.range', '콜아웃 위치는 0~100% 안이어야 합니다.');
    });
  }

  // 9. 후기: 실제 주문과 연결된 후기만
  for (const r of page.product.reviews) {
    if (!r.orderId || !r.body) add('error', 'reviews', 'review.unverified', '주문 번호가 없는 후기는 넣을 수 없습니다.');
  }

  // 10. 판매자 빈칸 (미리보기는 되지만 다운로드 전에 채워야 함)
  for (const f of page.product.facts) if (f.showInSpec !== false && f.value == null) add('warn', 'spec', 'slot.fact', `${f.label}: 판매자 입력 필요`);
  if (page.product.offer.price == null) add('warn', 'buy', 'slot.price', '판매가: 판매자 입력 필요');
  for (const p of page.product.offer.policies) if (p.value == null) add('warn', 'buy', 'slot.policy', `${p.label}: 판매자 입력 필요`);

  return issues;
}

export const hasErrors = (issues: Issue[]) => issues.some(i => i.level === 'error');
export const readyToPublish = (issues: Issue[]) => issues.length === 0;
