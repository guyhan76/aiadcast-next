import type {Block, DetailPage} from './schema.ts';

// 미리보기에서 구역을 눌렀을 때 고칠 수 있는 글자 칸. 칸 하나 = 줄 여러 개(줄바꿈으로 구분).
// 사진·순서·테마는 바꾸지 않는다. 가격·배송·상품 정보는 판매자 값이라 따로 고친다.

export type TextField = {key: string; label: string; value: string};

const lines = (v: unknown) => (Array.isArray(v) ? v.join('\n') : typeof v === 'string' ? v : '');
const split = (v: string) => v.split('\n').map(s => s.trim()).filter(Boolean);

type Row = Record<string, unknown>;
const listOf = (b: Block): [string, Row[], [string, string][]] | undefined => {
  switch (b.type) {
    case 'empathy': return ['pains', b.pains, [['title', '고민'], ['sub', '설명']]];
    case 'glance': return ['points', b.points, [['title', '포인트'], ['sub', '설명']]];
    case 'features': return ['items', b.items, [['title', '이유'], ['body', '설명']]];
    case 'feature': return b.tiles ? ['tiles', b.tiles, [['title', '항목'], ['sub', '설명']]] : undefined;
    case 'scenes': return ['scenes', b.scenes, [['title', '장면'], ['body', '설명']]];
    case 'angles': return ['shots', b.shots, [['label', '사진 이름']]];
    case 'gallery': return ['tiles', b.tiles, [['title', '사진 이름'], ['sub', '설명']]];
    case 'stats': return ['stats', b.stats, [['label', '숫자 설명']]];
    default: return undefined;
  }
};

export function textFields(b: Block): TextField[] {
  const out: TextField[] = [];
  if (b.title) out.push({key: 'title', label: '제목', value: lines(b.title)});
  if ('lead' in b && b.lead) out.push({key: 'lead', label: '설명', value: lines(b.lead)});
  if (b.type === 'buy' && b.actionText !== undefined) out.push({key:'actionText',label:'구매 유도 문구',value:b.actionText});
  if (b.type === 'empathy') out.push({key: 'answer', label: '정리 문장', value: lines(b.answer)});
  const list = listOf(b);
  if (list) {
    const [name, rows, cols] = list;
    rows.forEach((row, i) => cols.forEach(([col, label]) => {
      if (row[col] === undefined && col !== 'title' && col !== 'label') return;
      out.push({key: `${name}.${i}.${col}`, label: `${label} ${i + 1}`, value: lines(row[col])});
    }));
  }
  return out;
}

/** 칸 값을 구역에 되돌려 넣는다. 원래 배열이던 칸은 줄 배열로, 글자 하나이던 칸은 한 줄로. */
export function applyFields(b: Block, values: Record<string, string>): Block {
  const next = structuredClone(b) as Block & Row;
  for (const [key, value] of Object.entries(values)) {
    const [name, index, col] = key.split('.');
    if (index === undefined) {
      if (name === 'actionText' && next.type === 'buy') next.actionText = value.trim();
      if (name === 'title' || name === 'lead' || name === 'answer') next[name] = split(value);
      continue;
    }
    const rows = next[name] as Row[] | undefined;
    const row = rows?.[Number(index)];
    if (!row) continue;
    row[col] = Array.isArray(row[col]) ? split(value) : split(value).join(' ');
  }
  return next;
}

/** 첫 화면과 구매 안내는 빼지 않는다. */
export const removable = (b: Block) => b.type !== 'hero' && b.type !== 'buy';

export function removeBlock(page: DetailPage, id: string): DetailPage {
  return {...page, blocks: page.blocks.filter(b => b.id !== id || !removable(b))};
}

export const blockLabel = (b: Block): string => b.type==='spec' && b.sizeGuide ? '사이즈 가이드' : ({
  hero: '첫 화면', empathy: '고민', glance: '한눈에 보기', features: '선택 이유', feature: '특징', demo: '시연',
  scenes: '사용 장면', angles: '여러 각도', gallery: '사진 모음', swatches: '색상', stats: '숫자',
  spec: '상품 정보', reviews: '후기', buy: '구매 안내', outro: '마무리',
} as Record<Block['type'], string>)[b.type];

// Only change the selected image pointer. Text, other sections and the
// original image assets remain untouched, even on a project restored from v1.
export function pictureFields(block: Block): {image: string; originalOnly: boolean}[] {
  if (block.type === 'buy' && block.image) return [{image:block.image, originalOnly:true}];
  if ((block.type === 'spec' || block.type === 'empathy' || block.type === 'stats') && block.image) return [{image:block.image, originalOnly:false}];
  if (block.type === 'hero') return [{image:block.image, originalOnly:false}];
  if (block.type === 'feature') return [{image:block.image, originalOnly:true}];
  const rows = block.type === 'features' ? block.items : block.type === 'scenes' ? block.scenes
    : block.type === 'angles' ? block.shots : block.type === 'gallery' ? block.tiles : [];
  return rows.map(r => ({image:r.image, originalOnly:block.type === 'angles' || block.type === 'gallery'}));
}
export function replacePictures(block: Block, pics: string[], page: DetailPage): Block {
  const b = structuredClone(block);
  pictureFields(b).forEach((field, i) => {
    if (field.image === pics[i]) return;
    const photo = page.images.find(p => p.id === pics[i] && !p.text);
    if (!photo || (field.originalOnly && photo.role === 'scene')) return;
    switch (b.type) {
      case 'buy':
      case 'empathy':
      case 'stats':
      case 'spec': b.image = photo.id; break;
      case 'hero': b.image = photo.id; b.variant = photo.role === 'scene' ? 'scene' : 'studio'; break;
      case 'feature': b.image = photo.id; delete b.callouts; break;
      case 'features': b.items[i].image = photo.id; break;
      case 'scenes': b.scenes[i].image = photo.id; break;
      case 'angles': b.shots[i].image = photo.id; break;
      case 'gallery': b.tiles[i].image = photo.id; break;
    }
  });
  return b;
}

export function editedPhoto(block:Block, index:number, image:string) {
  const edit=block.photoEdits?.[index];
  return edit?.image===image && /^data:image\/(?:png|jpeg|webp);base64,/.test(edit.src) ? edit.src : undefined;
}

// A repeated image can occur in two slots of one section. The angle viewer
// also renders a second pass for the static grid. Resolve only local slots.
export function localPhotoSource(block:Block) {
  const slots=new Map<string,number[]>();
  pictureFields(block).forEach(({image},i)=>{
    const list=slots.get(image)??[];
    list.push(i);
    slots.set(image,list);
  });
  const cursor=new Map<string,number>();
  return (id:string)=>{
    const list=slots.get(id);
    if(!list)return;
    const i=cursor.get(id)??0;
    cursor.set(id,i+1);
    return editedPhoto(block,list[i%list.length],id);
  };
}

// Verify the signed original images before calling this. Only carry over a
// confirmed edit of the corresponding shot, never an unrelated replacement.
export function continuedPhoto(page:DetailPage,index:number){
  const original=page.images[index];
  if(!original)return;
  const block=page.blocks.find(b=>b.id===(index===0?'hero':'detail-'+index));
  return block && pictureFields(block)[0]?.image===original.id
    ? editedPhoto(block,0,original.id)??original.src : original.src;
}
