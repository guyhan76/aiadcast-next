import type {DetailPage, SpecBlock} from './schema.ts';

export type SizeGuide = {columns:string[]; rows:string[][]};
export type PhotoDocument = {photoId:string; kind:'screen'|'unreadable'|'size'; guide?:SizeGuide};

// Only accept the complete rectangular transcription. Never derive a country's
// sizes by incrementing a previous row or fill blanks from an adjacent column.
export function validGuide(raw:unknown): SizeGuide|undefined {
  if(!raw || typeof raw!=='object') return;
  const {columns,rows}=raw as SizeGuide;
  const clean=(s:unknown,max:number)=>typeof s==='string' && s.trim().length>0 && s.length<=max &&
    /^[\p{L}\p{N} .()\[\]·,㎝㎜㎏/＋+~–—\-±″"′']+$/u.test(s) &&
    !/(?:가격|배송|로그인|구매|확대|돋보기|장바구니|주문|쿠폰|원산지|상단|스크롤|화살표|https?|미확인|불명|판독|알수없음)/i.test(s);
  if(!Array.isArray(columns) || columns.length<2 || columns.length>8 ||
    !columns.every(s=>clean(s,26)) || new Set(columns.map(s=>s.trim())).size!==columns.length ||
    !Array.isArray(rows) || !rows.length || rows.length>32 ||
    !rows.every(row=>Array.isArray(row) && row.length===columns.length &&
      row.every(v=>clean(v,18)) && row.some(v=>/\d|^(?:[2-9]?X{0,4}[SL]|M|F|FREE|프리)$/i.test(v.trim())))) return;
  return {columns:columns.map(s=>s.trim()),rows:rows.map(r=>r.map(s=>s.trim()))};
}

// A document remains quarantined even if extraction fails. Only IDs from
// the current batch can be marked by the vision response.
export function photoDocuments(raw:unknown, ids:ReadonlySet<string>): PhotoDocument[] {
  if(!Array.isArray(raw)) return [];
  const seen=new Set<string>(), docs:PhotoDocument[]=[];
  for(const d of raw.slice(0,10)){
    if(!d || !ids.has(d.photoId) || seen.has(d.photoId)) continue;
    seen.add(d.photoId);
    const guide=d.kind==='size' ? validGuide(d.guide) : undefined;
    docs.push(guide ? {photoId:d.photoId,kind:'size',guide} :
      {photoId:d.photoId,kind:d.kind==='screen'?'screen':'unreadable'});
  }
  return docs;
}

export function withSizeGuides(page:DetailPage, docs:PhotoDocument[]=[]):DetailPage {
  if(page.blocks.some(b=>b.type==='spec' && b.sizeGuide)) return page;
  const seen=new Set<string>(), tables:SpecBlock[]=[];
  for(const doc of docs) {
    const g=doc.kind==='size' && validGuide(doc.guide);
    if(!g || seen.has(JSON.stringify(g))) continue;
    seen.add(JSON.stringify(g));
    tables.push({type:'spec',id:'size-guide-'+(tables.length+1),title:['사이즈 가이드'],sizeGuide:g});
  }
  if(!tables.length) return page;
  const blocks=page.blocks.slice(), i=blocks.findIndex(b=>b.type==='buy'||b.type==='outro');
  blocks.splice(i<0?blocks.length:i,0,...tables);
  return {...page,blocks};
}
