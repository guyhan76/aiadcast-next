import {omitsCarouselLettering} from './carousel-original-spread.mjs';
import sharp from 'sharp';
import {createHash} from 'node:crypto';

const digest=value=>createHash('sha256').update(value).digest('hex');
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const ink='#181d22';
function tint(color,fraction){
  const channels=color.slice(1).match(/../g).map(c=>Math.round(255*(1-fraction)+parseInt(c,16)*fraction));
  return '#'+channels.map(c=>c.toString(16).padStart(2,'0')).join('');
}
function darkInk(color){
  const [r,g,b]=color.slice(1).match(/../g).map(c=>parseInt(c,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b<=.17?color:ink;
}
export function isRetailPhotoCard(request){
  const slot=request.batchDirection;
  return request.subjectType==='physical-product' && slot?.storyVersion===3 &&
    slot.referenceRoles?.some(ref=>ref.photoUse) && ['original','silent'].includes(slot.photoLayout);
}
// Never send the brand, pack, screenshot, ad copy or sales sheet to a background
// generator. Only art-direction choices can affect this single background call.
export function retailBackdropTransport(fetchImpl,request,selection){
  return (url,init)=>{
    if(!['https://api.openai.com/v1/images/edits','https://api.openai.com/v1/images/generations'].includes(url))throw Error('INVALID_RETAIL_IMAGE_ENDPOINT');
    const fields=init.body instanceof FormData?Object.fromEntries(init.body):JSON.parse(init.body);
    const slot=request.batchDirection;
    const accent=/^#[0-9a-f]{6}$/i.test(slot.photoTheme?.accent)?slot.photoTheme.accent:'#c4b68d';
    const surface=slot.style==='seasonal'?'soft winter light across a seamless pale cyclorama':slot.photoTheme?.typeface==='serif'?'pale limestone studio with soft window light':'warm ivory matte photographic sweep with natural daylight';
    const light=slot.position%2?'from the upper left':'from the right';
    const treatments=selection?[selection.primary,...selection.accents].join(', '):'studio daylight';
    const framing=slot.purpose==='hook'?'Create a dramatic arc of window light lifting from the lower edge.'
      :slot.purpose==='cta'?'Create a bright pool of light in the upper half, with an unobtrusive ground shadow.'
      :slot.composition==='detail'?'Use a raking softbox to reveal very fine surface grain.':'Use an oblique wash of light with a wide area for editorial copy.';
    const prompt='Photograph an EMPTY professional studio set: '+surface+'. Interpret these chosen art treatments in the lighting, texture and camera only: '+treatments+'. '+framing+' One uninterrupted pale backdrop and floor with subtle '+accent+' reflected color and broad diffuse shadows '+light+'. A continuous, full-bleed photographic lighting plate for compositing. Entire frame is unoccupied. No products, packages, props, people, animals, letters, marks, logos, borders or graphics.';
    const headers=new Headers(init.headers);headers.set('Content-Type','application/json');
    return fetchImpl('https://api.openai.com/v1/images/generations',{...init,headers,body:JSON.stringify({model:fields.model,prompt,size:fields.size,quality:fields.quality,n:1,output_format:'png'})});
  };
}

// Studio shadows can be dark. Judge structure independently of brightness.
// Render the inspected plate itself so high-resolution print cannot reappear.
async function studioPlate(bytes){
  if(!bytes)return null;
  const sample=await sharp(bytes).resize(192,192,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  const {data,info}=sample;
  for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
    const i=(y*info.width+x)*info.channels;
    for(let c=0;c<3;c++){
      const value=data[i+c];
      if((x&&Math.abs(value-data[i-info.channels+c])>15)||
        (y&&Math.abs(value-data[i-info.width*info.channels+c])>15))return null;
    }
  }
  return sharp(data,{raw:info}).png().toBuffer();
}
function rect(width,height,x,y,w,h){
  return {left:Math.round(width*x),top:Math.round(height*y),width:Math.round(width*w),height:Math.round(height*h)};
}
async function typeLayer(value,box,size,{bold=false,color=ink,serif=false}={}){
  if(!value?.trim())return;
  const font=(serif?'Noto Serif CJK KR':'Noto Sans CJK KR')+(bold?' Bold ':' ');
  // Pango otherwise permits Korean line breaks between any two syllables.
  const display=value.trim().replace(/(\S+) (\d[\d.,]*\s?(?:%|mm|cm|kg|ml|g|원))(?=\s|$)/giu,'$1\u00a0$2');
  const words=display.split(/([ \t\r\n]+)/u).map(word=>word.trim()?'<span allow_breaks="false">'+escape(word)+'</span>':word).join('');
  const text='<span foreground="'+color+'">'+words+'</span>';
  for(let fs=size;fs>=10;fs-=2){
    const layer=await sharp({text:{text,font:font+fs,width:box.width,wrap:'word',rgba:true,spacing:Math.round(fs*.12)}}).png().toBuffer({resolveWithObject:true});
    if(layer.info.height<=box.height&&layer.info.width<=box.width)return {input:layer.data,left:box.left,top:box.top};
  }
  throw Error('RETAIL_COPY_DOES_NOT_FIT');
}
// A source-only proof must still have a deliberate photographic ground. Keep
// an item's contact shadow outside its footprint and text in the reserved area.
function studioGround(width,height,picture,accent,purpose) {
  const x=picture.left+picture.width*.5, y=picture.top+picture.height*.99;
  const backdrop=tint(accent,purpose==='hook'?.17:.055);
  const depth=tint(accent,purpose==='hook'?.40:.21);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="light" x1="0" y1="0" x2=".85" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#ffffff"/><stop offset=".55" stop-color="${backdrop}"/><stop offset="1" stop-color="${depth}"/>
      </linearGradient>
      <radialGradient id="shadow"><stop stop-color="#615344" stop-opacity=".21"/><stop offset=".62" stop-color="#73655b" stop-opacity=".08"/><stop offset="1" stop-color="#73655b" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#light)"/>
    <ellipse cx="${x}" cy="${y}" rx="${picture.width*.35}" ry="${Math.max(4,picture.height*.038)}" fill="url(#shadow)"/>
  </svg>`);
}
function area(bounds,n,index){
  if(n===1)return bounds;
  const gap=Math.max(6,Math.round(bounds.width*.022)),leftWidth=Math.round(bounds.width*.60);
  if(!index)return {...bounds,width:leftWidth};
  const height=Math.floor((bounds.height-(n-2)*gap)/(n-1));
  return {left:bounds.left+leftWidth+gap,top:bounds.top+(index-1)*(height+gap),width:bounds.width-leftWidth-gap,height};
}

// Use only source pixels for merchandise. Border-connected paper may be cropped
// off for scale; selecting contain on the resulting rectangle preserves the item.
async function removeStudioPaper(image){
  const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const {width,height}=info;
  const paper=i=>data[i]===255&&data[i+1]===255&&data[i+2]===255;
  if(![0,width-1,width*(height-1),width*height-1].every(p=>paper(p*4)))return image;
  // Only exterior white runs are made transparent. White print and highlights
  // enclosed by the subject on the same scanline retain their original RGB.
  for(let y=0;y<height;y++){
    let a=4*y*width,b=a+4*(width-1);
    while(a<=b&&paper(a)){data[a+3]=0;a+=4;}
    while(b>=a&&paper(b)){data[b+3]=0;b-=4;}
  }
  return sharp(data,{raw:{width,height,channels:4}}).png().toBuffer();
}
async function photoLayer(region,box,keepPhotoGround=false){
  if(digest(region.bytes)!==region.patchHash)throw Error('INVALID_CAROUSEL_EVIDENCE');
  const {data,info}=await sharp(region.bytes).flatten({background:'#fff'}).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
  let x0=info.width,y0=info.height,x1=-1,y1=-1;
  for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
    const offset=(y*info.width+x)*info.channels;
    if(Math.min(data[offset],data[offset+1],data[offset+2])>=248)continue;
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  if(x1<=x0||y1<=y0)throw Error('EMPTY_RETAIL_PHOTO');
  // Even a nearly white cap, stopper or seam needs breathing room.
  const padding=Math.ceil(Math.max(info.width,info.height)*.035);
  const left=Math.max(0,x0-padding),top=Math.max(0,y0-padding);
  const crop={left,top,width:Math.min(info.width,x1+padding+1)-left,height:Math.min(info.height,y1+padding+1)-top};
  const image=await sharp(region.bytes).extract(crop).resize(box.width,box.height,{fit:'inside'}).png().toBuffer({resolveWithObject:true});
  const placedRect={left:box.left+Math.floor((box.width-image.info.width)/2),top:box.top+Math.floor((box.height-image.info.height)/2),width:image.info.width,height:image.info.height};
  const input=keepPhotoGround?image.data:await removeStudioPaper(image.data);
  return {input,placedRect,report:{referenceId:region.referenceId,kind:region.kind,
    sourceRect:{...crop,left:region.sourceRect.left+left,top:region.sourceRect.top+top},
    sourceSize:{width:region.sourceWidth,height:region.sourceHeight},sourceCropHash:digest(await sharp(region.bytes).extract(crop).png().toBuffer()),
    reservedRect:box,placedRect,renderedCropHash:digest(input),method:'original-crop-contain'}};
}

export async function retailPhotoArtwork(request,prepared,width,height,backdrop){
  const slot=request.batchDirection,regions=prepared?.regions;
  if(!regions?.length||regions.length!==slot.protectedRegions.length)throw Error('MISSING_RETAIL_PHOTO');
  const theme=slot.photoTheme,accent=theme?.accent??'#526d70',dark=darkInk(theme?.ink??ink);
  const box=(x,y,w,h)=>rect(width,height,x,y,w,h);
  const silent=omitsCarouselLettering(request),closing=slot.purpose==='cta';
  const contents=slot.referenceRoles.some(ref=>ref.referenceId===regions[0].referenceId&&ref.photoUse==='contents');
  const detail=contents||slot.composition==='detail';
  const split=!detail&&slot.purpose!=='hook'&&(slot.purpose==='benefit'||slot.composition==='editorial');
  const r=(x,y,w,h)=>box(x,y,w,h);
  let picture,headline,body,band,button;
  if(silent){picture=r(.03,.035,.94,.93);}
  else if(closing){
    picture=r(.04,.035,.92,.59);band=r(0,.66,1,.34);body=r(.066,.69,.87,.105);button=r(.066,.813,.868,.115);
    headline=r(.096,.84,.80,.065);
  }else if(detail && slot.purpose!=='hook'){
    picture=r(.045,.045,.91,.59);band=r(0,.68,1,.32);
    headline=r(.055,.714,.89,.12);body=r(.058,.85,.878,.10);
  }else if(split && width/height>.66){
    picture=r(.475,.08,.505,.82);band=r(0,0,.465,1);
    headline=r(.055,.235,.355,.33);body=r(.055,.61,.36,.26);
  }else{
    const first=slot.purpose==='hook';
    headline=r(.055,.045,.89,.148);
    const multiline=first&&(slot.body??'').split('\n').length>1;
    body=multiline?r(.058,.197,.88,.132):r(.058,.205,.88,.09);
    picture=multiline?r(.025,.342,.95,.63):r(.025,.32,.95,.65);
    if(!first)band=r(0,0,1,.302);
  }
  const plate=await studioPlate(backdrop);
  const layers=[];
  const fill=(b,color)=>layers.push({input:{create:{width:b.width,height:b.height,channels:4,background:color}},left:b.left,top:b.top});
  if(plate&&!band&&!silent){
    const topLight=await sharp(plate).extract({left:0,top:0,width:192,height:60}).stats();
    if(topLight.channels.slice(0,3).some(channel=>channel.min<150))band=r(0,0,1,picture.top/height);
  }
  // Ingredient photography includes soft shadows between pieces. Preserve
  // the original paper ground as a full-width photographic spread.
  const photoSpread=contents&&detail&&!silent&&!closing&&slot.purpose!=='hook';
  if(photoSpread)fill(r(0,0,1,.68),'#ffffff');
  if(band)fill(band,closing?dark:tint(accent,.13));
  if(button)fill(button,'#ffffff');
  const premium=theme?theme.typeface==='serif':['jewelry','accessories'].includes(request.productProfile?.category)||slot.style==='editorial';
  if(!silent){
    const scale=(split&&!closing&&width/height>.66)?.065:.078;
    const title=await typeLayer(slot.caption,headline,Math.round(width*(closing?.05:scale)),{bold:true,color:dark,serif:premium&&!closing});
    if(title)layers.push(title);
    const footer=slot.position===slot.count?[...new Set(['company','contact','email','website'].map(k=>request.copy?.[k]?.trim()).filter(v=>v&&!slot.body?.includes(v)))].join(' · '):'';
    const detail=await typeLayer([slot.body,footer].filter(Boolean).join('\n'),body,Math.round(width*.034),{color:closing?'#ffffff':'#333b40'});
    if(detail)layers.push(detail);
  }
  const photos=[];
  for(const [i,region] of regions.entries()){
    const spec=slot.protectedRegions[i];
    if(spec.referenceId!==region.referenceId||spec.kind!==region.kind)throw Error('INVALID_CAROUSEL_EVIDENCE');
    const photo=await photoLayer(region,area(picture,regions.length,i),photoSpread);
    photos.push(photo);
    layers.push({input:photo.input,left:photo.placedRect.left,top:photo.placedRect.top});
  }
  if(prepared.logoPixels&&!silent){
    const logo=await sharp(prepared.logoPixels).resize(Math.round(width*.18),Math.round(height*.045),{fit:'inside'}).png().toBuffer({resolveWithObject:true});
    layers.push({input:logo.data,left:Math.round(width*.055),top:closing?Math.round(height*.63)-logo.info.height:Math.round(height*.304)-logo.info.height});
  }
  const base=plate?sharp(plate).resize(width,height,{fit:'fill'}):sharp(studioGround(width,height,photos[0].placedRect,accent,slot.purpose));
  const bytes=await base.composite(layers).png().toBuffer();
  // Verify the final decoded canvas, including contacts and brand marks, before delivery.
  for(const photo of photos){
    const actual=await sharp(bytes).extract(photo.placedRect).ensureAlpha().raw().toBuffer();
    const expected=await sharp(photo.input).ensureAlpha().raw().toBuffer();
    for(let i=0;i<expected.length;i+=4){
      if(expected[i+3]===255 && (expected[i]!==actual[i]||expected[i+1]!==actual[i+1]||expected[i+2]!==actual[i+2]||actual[i+3]!==255))throw Error('RETAIL_SOURCE_PIXELS_CHANGED');
    }
  }
  return {bytes,width,height,report:{version:1,backdrop:plate?'studio':'source-studio',method:'original-crop-contain',binding:prepared.binding,regions:photos.map(p=>p.report),outputHash:digest(bytes),review:'source-crop-and-labels-require-human-review'}};
}
