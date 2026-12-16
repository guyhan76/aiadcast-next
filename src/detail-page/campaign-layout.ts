import type {CampaignDirection} from './campaign.ts';
import type {Block, Category, DetailPage, Fact} from './schema.ts';

export const stories = ['portrait','silhouette','craft','movement','routine','setting','method','taste'] as const;
export type Story = typeof stories[number];
export const treatments = ['auto','spread','margin','rail','plate','band','journal','sequence'] as const;
type Panel = Exclude<typeof treatments[number],'auto'>;
type Shot = CampaignDirection['shots'][number];
export type Edition = {story:Story; panels:Panel[]};

// The subject is a product, not a concatenation of the seller's requests:
// a coat worn with sunglasses must not become an eyewear campaign.
export function storyFor(category:Category, item:string, suggestion?:Story):Story {
  const name = item.toLowerCase().replace(/\s+/g,'');
  if (/(선글라스|썬글라스|선그라스|안경|아이웨어|sunglasses|eyewear)/.test(name)) return 'portrait';
  if (/(코트|재킷|자켓|트렌치|원피스|팬츠|드레스|블레이저|니트|스커트|청바지|블라우스|overcoat|trench|blazer)/.test(name)) return 'silhouette';
  if (/(러닝화|런닝화|운동화|스니커즈|트레일화|runningshoes|sneaker)/.test(name)) return 'movement';
  if (suggestion && stories.includes(suggestion)) return suggestion;
  if (/(핸드백|토트백|숄더백|백팩|가방|시계|주얼리|목걸이|반지|handbag|watch)/.test(name)) return 'craft';
  if (/(립스틱|색조|파운데이션|섀도우|블러셔)/.test(name)) return 'portrait';
  return ({fashion:'craft',sports:'movement',beauty:'routine',living:'setting',tech:'method',food:'taste'} as const)[category] ?? 'setting';
}

// Only redirect a conventional sequence BEFORE photography. Respect an
// authored sequence, the cover and the association between shots and views.
export function orderShots<T extends Pick<Shot,'role'>>(shots:T[],story:Story):T[] {
  if (shots.length<4 || shots[1].role!=='detail' || shots[2].role!=='use') return shots;
  if (story==='silhouette' || story==='movement') {
    const offset = shots[3].role==='alternate' && story==='silhouette' ? 4 : 3;
    return [shots[0], ...shots.slice(2,offset), shots[1], ...shots.slice(offset)];
  }
  if (story==='setting' && shots[3].role==='context') return [shots[0],shots[3],shots[2],shots[1],...shots.slice(4)];
  return shots;
}

// The leading composition answers the main buying question. Other sections
// can be art-directed individually, without permitting arbitrary HTML or CSS.
const layouts:Record<Story,Record<Exclude<Shot['role'],'cover'>,Panel>>={
  portrait:   {detail:'spread',use:'rail',alternate:'plate',context:'band',finish:'margin'},
  silhouette: {detail:'rail',use:'journal',alternate:'margin',context:'spread',finish:'plate'},
  craft:      {detail:'plate',use:'margin',alternate:'spread',context:'journal',finish:'band'},
  movement:   {detail:'rail',use:'spread',alternate:'band',context:'margin',finish:'journal'},
  routine:    {detail:'margin',use:'sequence',alternate:'plate',context:'band',finish:'spread'},
  setting:    {detail:'rail',use:'margin',alternate:'journal',context:'spread',finish:'plate'},
  method:     {detail:'sequence',use:'rail',alternate:'plate',context:'margin',finish:'spread'},
  taste:      {detail:'spread',use:'journal',alternate:'rail',context:'plate',finish:'band'},
};

export function planEdition(story:Story, shots:Pick<Shot,'role'|'treatment'>[]):Edition {
  const panels:Panel[]=[];
  for(const [index,shot] of shots.entries()) {
    const role=shot.role;
    if(role==='cover'){panels.push('spread');continue;}
    const preferred=layouts[story][role] ?? 'spread';
    const wide=role==='context'||role==='finish';
    const suggestion=shot.treatment;
    const candidates:Panel[]=[preferred,'margin','journal','spread','plate','band','rail'];
    if(index>1 && suggestion && suggestion!=='auto' && treatments.includes(suggestion)) candidates.unshift(suggestion);
    // Avoid tightly repeating the same composition, including long 7–10 shot stories.
    const ok=(v:Panel)=>!(wide && (v==='rail'||v==='sequence')) && (v!=='sequence'||story==='method'||story==='routine');
    panels.push(candidates.find(v=>ok(v) && !panels.slice(Math.max(1,index-2)).includes(v)) ?? preferred);
  }
  return {story,panels};
}

export function highlightFacts(story:Story, facts:Fact[]) {
  const pattern={
    portrait:/브릿지|브리지|렌즈\s*(지름|너비|폭|가로)|전체\s*(폭|너비)|다리\s*길이|팔\s*길이|템플\s*길이|색상|컬러/,
    silhouette:/겉감|안감|소재|혼용률|기장|총장/,
    craft:/소재|크기|사이즈|치수|스트랩|길이|중량|지름|직경|케이스|다이얼/,
    movement:/무게|중량|굽|소재|갑피|밑창|드롭|드랍|스택|높이|오프셋/,
    routine:/제형|용량|피부\s*타입|사용\s*순서/,
    setting:/가로|세로|높이|크기|소재|치수/,
    method:/호환|크기|용량|무게|전력|해상도|시간/,
    taste:/중량|용량|내용량|원산지|보관|구성/,
  }[story];
  return facts.filter(f=>f.value && f.showInSpec!==false && f.value.length<=18 && pattern.test(f.label))
    .sort((a,b)=>Number(/색상|컬러/.test(a.label))-Number(/색상|컬러/.test(b.label))).slice(0,4);
}

export function photoId(b:Block) {
  if (b.type==='features' && b.items.length===1) return b.items[0].image;
  if (b.type==='hero' || b.type==='empathy') return b.image;
}

// Derive the preview from the stored project without rewriting its history.
// IDs keep explicit layout overrides, edits and downloads bound to each photo.
export function automaticLayout(source:DetailPage):DetailPage {
  const page=previewEdition(source);
  const c=page.campaign;
  // New projects carry AI-selected shot purposes, tones and safe margins.
  // Avoid rendering invented frames for snapshots that predate this data.
  if(!c?.frames || !c.edition || c.editorial || c.frames.length!==page.images.length)return page;
  return {...page,campaign:{...c,editorial:true}};
}

export function previewEdition(page:DetailPage):DetailPage {
  const c=page.campaign;
  if(!c || c.edition) return page;
  const story=storyFor(page.product.category,page.product.name);
  const shots=c.roles.map((role,i)=>({role,id:page.images[i]?.id}));
  const ordered=orderShots(shots,story);
  const cards=page.blocks.filter(b=>photoId(b));
  const byImage=new Map(cards.map(b=>[photoId(b),b]));
  const sortable=cards.length===shots.length && byImage.size===cards.length &&
    shots.every(s=>s.id && byImage.has(s.id)) && cards.every((b,i)=>b===page.blocks[i]);
  const blocks=sortable ? [...ordered.map(s=>byImage.get(s.id)!),...page.blocks.slice(cards.length)] : page.blocks;
  const sequence=sortable ? ordered : shots;
  const plan=planEdition(story,sequence);
  const panels=shots.map(s=>plan.panels[sequence.indexOf(s)]);
  return {...page,blocks,campaign:{...c,edition:{story,panels}}};
}
