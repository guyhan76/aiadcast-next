import {looksLikeCapture} from './capture-check.ts';
import type {Block,DetailPage} from './schema.ts';

// Prior releases could put a sparse guide in a gallery or by the purchase
// button. Keep the upload available for planning, without exporting it again.
// No network calls, new generation, or writes to an existing project on open.
export function separateTables(page:DetailPage, hidden:Set<string>):DetailPage {
  if(!hidden.size) return page;
  const banned=new Set(page.images.filter(im=>hidden.has(im.id)).map(im=>im.src));
  const images=page.images.filter(im=>!banned.has(im.src));
  const clean=(id:string)=>images.some(im=>im.id===id);
  const blocks:Block[]=[];
  for(const b of page.blocks) {
    switch (b.type) {
      case 'gallery': {
        const tiles=b.tiles.filter(v=>clean(v.image));
        if(tiles.length) blocks.push({...b,tiles});
        break;
      }
      case 'features': {
        const items=b.items.filter(v=>clean(v.image));
        if(items.length) blocks.push({...b,items});
        break;
      }
      case 'hero':
        blocks.push(b.image && !clean(b.image)?{...b,image:'',motion:'none'}:b);
        break;
      case 'buy': case 'empathy': case 'spec': case 'stats':
        blocks.push(b.image && !clean(b.image)?{...b,image:undefined}:b);
        break;
      case 'angles': if(b.shots.every(s=>clean(s.image))) blocks.push(b); break;
      case 'scenes': if(b.scenes.every(s=>clean(s.image))) blocks.push(b); break;
      case 'demo': case 'feature': if(clean(b.image)) blocks.push(b); break;
      default: blocks.push(b);
    }
  }
  const before=page.input ?? {description:page.sourceDescription ?? '',request:''};
  const sources=before.photos ?? page.images.filter(im=>im.role==='original').map(im=>({id:im.id,imageId:im.id,src:im.src}));
  const photos=sources.map(p=>{
    const src=p.src ?? page.images.find(im=>im.id===p.imageId)?.src;
    return src && banned.has(src) ? {...p,src,capture:true,imageId:undefined} : p;
  });
  return {...page,blocks,images,input:{...before,photos}};
}

export async function checkStoredTables(page:DetailPage) {
  if(!page.productCampaign || page.campaign || page.blocks.some(b=>b.type==='spec' && b.sizeGuide)) return page;
  const hidden=new Set<string>();
  for(const photo of page.images) {
    if(photo.role!=='original' || !photo.src.startsWith('data:image/')) continue;
    const image=new Image();
    image.src=photo.src;
    try {
      await image.decode();
      if(looksLikeCapture(image,image.naturalWidth,image.naturalHeight,true)) hidden.add(photo.id);
    } catch { /* A decode failure is not evidence of a table. */ }
  }
  return separateTables(page,hidden);
}
