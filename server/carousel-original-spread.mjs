import sharp from 'sharp';
import {carouselLettering,typesetCarouselOffers} from './offer-lettering.mjs';

// Original-product spreads have no layer where a generated object, altered
// warranty card or phantom bag can survive. Retain the campaign's light and palette.
export function isOriginalSpread(slot,prepared){
  return slot?.photoLayout==='type'||slot?.photoLayout==='silent'||
    slot?.photoLayout==='original'&&(slot.position===slot.count || prepared?.regions.some(region=>region.fromRetailPage));
}
export async function spreadBackground(input,width,height,region){
  const palette=await sharp(input).flatten({background:'#fff'}).resize(3,3,{fit:'fill'}).png().toBuffer();
  const base=await sharp(palette).resize(width,height,{fit:'fill',kernel:'cubic'}).png().toBuffer();
  if(!region)return base;
  // Studio packshots and warranty paperwork often share a white paper ground.
  // Match that ground around their entire gallery instead of boxing each photo.
  const {data,info}=await sharp(region.bytes).flatten({background:'#fff'}).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  const corners=[0,info.width-1,(info.height-1)*info.width,info.width*info.height-1];
  const white=corners.every(pixel=>[0,1,2].every(channel=>data[pixel*info.channels+channel]>=245));
  if(!white)return base;
  const paper=Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="paper" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop offset="0" stop-color="white"/><stop offset=".67" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity=".8"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#paper)"/></svg>`);
  return sharp(base).composite([{input:paper}]).png().toBuffer();
}
const escapeMarkup=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
async function lineArt(text,font,size,width,height,ink){
  if(!text?.trim())return;
  const layer=await sharp({text:{text:'<span foreground="'+ink+'">'+escapeMarkup(text.trim())+'</span>',
    font:font+' '+size,rgba:true,width,wrap:'word-char',spacing:Math.round(size*.15)}}).png().toBuffer({resolveWithObject:true});
  if(layer.info.height<=height)return layer.data;
  return sharp(layer.data).resize({height,withoutEnlargement:true}).png().toBuffer();
}
export function omitsCarouselLettering(request){
  const slot=request.batchDirection;
  const notes=[request.creativeDirection?.additionalInstructions,request.productProfile?.material,request.creativeDirection?.carouselIntent?.action].filter(Boolean).join('\n');
  return slot.photoLayout==='silent'||/(?:모든\s*)?(?:글씨|텍스트|문구|글자)(?:를|는)?\s*(?:없이|금지|전부\s*제외|넣지|쓰지)|\b(?:without|no|omit all)\s+(?:any\s+)?(?:text|lettering)\b/iu.test(notes);
}
export async function spreadLettering(request,bytes,width,height){
  if(omitsCarouselLettering(request))return bytes;
  const slot=request.batchDirection;
  const left=Math.round(width*.065),lineWidth=width-2*left;
  const closing=slot.position===slot.count;
  const footer=closing?[...new Set(['company','contact','email','website'].map(key=>request.copy?.[key]?.trim()).filter(Boolean))].filter(value=>!(slot.body??'').includes(value)).join('  ·  '):'';
  const portrait=request.output?.format==='9:16';
  const offerLines=slot.photoLayout==='original' && !closing && slot.reserveOfferSpace?carouselLettering(request):[];
  const body=(slot.body??'').split(/\r?\n/).filter(line=>!offerLines.includes(line.trim())).join('\n');
  const rows=[
    {text:body,top:.68,height:.097,size:.038,font:'Noto Sans CJK KR'},
    {text:slot.caption,top:portrait?.78:.79,height:.082,size:.062,font:'Noto Serif CJK KR Bold'},
    {text:footer,top:portrait?.89:.92,height:portrait?.045:.055,size:.025,font:'Noto Sans CJK KR'}
  ];
  if(slot.photoLayout==='type'){
    rows[0].top=.47;rows[0].height=.15;rows[1].top=.28;rows[1].height=.16;
  }
  if(slot.photoLayout==='original' && !closing){
    rows[1].top=.135;rows[1].height=.115;
    rows[0].top=offerLines.length?.255:.765;
    rows[0].height=offerLines.length?.05:(portrait?.115:.16);
  }
  const layers=[];
  for(const row of rows){
    if(!row.text?.trim())continue;
    const top=Math.round(height*row.top),h=Math.max(1,Math.round(height*row.height));
    const patch=await sharp(bytes).extract({left,top,width:lineWidth,height:h}).resize(1,1).removeAlpha().toColourspace('srgb').raw().toBuffer();
    const luminance=.2126*patch[0]+.7152*patch[1]+.0722*patch[2];
    const ink=luminance<140?'#ffffff':'#171717';
    const input=await lineArt(row.text,row.font,Math.max(12,Math.round(width*row.size)),lineWidth,h,ink);
    layers.push({input,left,top});
    if(row===rows[1]&&slot.purpose==='cta'){
      const rule=await sharp({create:{width:lineWidth,height:Math.max(1,Math.round(width*.0015)),channels:4,background:ink}}).png().toBuffer();
      layers.push({input:rule,left,top:top-Math.max(2,Math.round(height*.018))});
    }
  }
  const composed=layers.length?await sharp(bytes).composite(layers).png().toBuffer():bytes;
  return offerLines.length?typesetCarouselOffers(request,composed):composed;
}
