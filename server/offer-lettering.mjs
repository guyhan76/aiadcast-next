import sharp from 'sharp';
import {offerLine,allowsAutomaticOfferCopy,singleSalePrice} from '../src/carousel-offers.ts';

export function carouselLettering(request){
  const slot=request.batchDirection;
  if(slot?.role!=='story'||slot.storyVersion!==3||slot.position!==slot.count||request.output?.locale!=='ko'||
     slot.protectedRegions?.length||request.output.exactText||request.output.showDimensionLines||request.output.coordinateDimensionLayout)return [];
  const instructions=[request.productProfile?.material,request.creativeDirection?.additionalInstructions,request.creativeDirection?.carouselIntent?.action].filter(Boolean).join('\n');
  if(!allowsAutomaticOfferCopy(instructions)||/(?:상단|왼쪽|좌측|우측|오른쪽|중앙).*(?:가격|전화|상담)|(?:가격|전화|상담).*(?:상단|왼쪽|좌측|우측|오른쪽|중앙)/.test(instructions))return [];
  const lines=(slot.body??'').split(/\r?\n/).map(line=>line.trim()).filter(line=>offerLine(line)&&(!/\d[\d,]*\s*원/u.test(line)||singleSalePrice.test(line)||/부터$/.test(line)));
  return lines.length<=3?[...new Set(lines)]:[];
}
const escapeMarkup=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export async function letteringPanel(lines,width,plainInk,outline=false){
  const pad=Math.round(width*.019),gap=Math.max(3,Math.round(width*.007)),maxWidth=Math.floor(width*.80);
  const words=[];
  for(const line of lines){
    const rendered=await sharp({text:{text:'<span foreground="'+(plainInk??'white')+'">'+escapeMarkup(line)+'</span>',font:'Noto Sans CJK KR Bold '+Math.max(16,Math.round(width*.039)),rgba:true}}).png().toBuffer({resolveWithObject:true});
    const data=rendered.info.width>maxWidth?await sharp(rendered.data).resize({width:maxWidth}).png().toBuffer({resolveWithObject:true}):rendered;
    words.push(data);
  }
  const panelWidth=Math.max(...words.map(word=>word.info.width))+pad*2;
  const panelHeight=words.reduce((sum,word)=>sum+word.info.height,2*pad+gap*(words.length-1));
  let top=pad;
  const text=words.map(word=>{
    const at={input:word.data,top,left:Math.round((panelWidth-word.info.width)/2)};
    top+=word.info.height+gap;
    return at;
  });
  const layers=[];
  if(outline){
    const glyph=text[0];
    const dark=await sharp(glyph.input).linear([0,0,0,1],[32,32,32,0]).png().toBuffer();
    const radius=Math.max(1,Math.round(width*.0015));
    for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]){
      layers.push({input:dark,left:glyph.left+dx*radius,top:glyph.top+dy*radius});
    }
  }
  const data=await sharp({create:{width:panelWidth,height:panelHeight,channels:4,background:plainInk?'#00000000':'#132645'}}).composite([...layers,...text]).png().toBuffer();
  return {data,width:panelWidth,height:panelHeight};
}
export async function typesetCarouselOffers(request,bytes){
  const lines=carouselLettering(request);
  if(!lines.length)return bytes;
  const {width,height}=await sharp(bytes).metadata();
  const inset=Math.round(width*.012);
  const safeBottom=request.output.format==='9:16'?Math.round(height*.12):inset;
  // Put a lone retail price directly on the reserved photographic margin.
  // Mixed backgrounds need contrast at the glyph edges while the photo stays visible.
  let plainInk,outline=false;
  if(request.batchDirection.reserveOfferSpace&&lines.length===1&&singleSalePrice.test(lines[0])){
    const stripHeight=Math.max(1,Math.min(height-safeBottom,Math.ceil(width*.10)));
    const strip=sharp(bytes).extract({left:Math.floor(width*.10),top:height-safeBottom-stripHeight,width:Math.max(1,Math.floor(width*.80)),height:stripHeight}).greyscale();
    const {channels}=await sharp(await strip.png().toBuffer()).stats();
    plainInk=channels[0].min>150?'#27211e':'#ffffff';
    outline=channels[0].min<=150&&channels[0].max>=100;
  }
  const panel=await letteringPanel(lines,width,plainInk,outline);
  // A previously queued card has no reserved text area. Keep all original
  // pixels visible when recovering those older requests.
  if(!request.batchDirection.reserveOfferSpace){
    const artHeight=height-panel.height-inset-safeBottom;
    const artwork=await sharp(bytes).resize({width,height:artHeight,fit:'contain',background:'#ffffff'}).png().toBuffer();
    return sharp({create:{width,height,channels:4,background:'#132645'}}).composite([
      {input:artwork,top:0,left:0},
      {input:panel.data,top:artHeight+inset,left:Math.round((width-panel.width)/2)}
    ]).png().toBuffer();
  }
  return sharp(bytes).composite([
    {input:panel.data,top:height-safeBottom-panel.height,left:Math.round((width-panel.width)/2)}
  ]).png().toBuffer();
}
