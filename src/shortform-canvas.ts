import {normalizeShortformUrl,shortformMediaRect,shortformSceneHighlights,shortformOutputSize,shortformBackground,type ShortformDraft} from './shortform';

const logos=new WeakMap<NonNullable<ShortformDraft['logo']>,HTMLImageElement>();
async function prepareLogo(draft:ShortformDraft,signal?:AbortSignal){
  const logo=draft.logo;if(!draft.feedKind||!logo||logos.has(logo))return;
  if(logo.dataUrl.length>600000||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(logo.dataUrl))throw Error('INVALID_FEED_LOGO');
  const image=new Image();
  await new Promise<void>((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);image.onload=null;image.onerror=null;signal?.removeEventListener('abort',abort);};
    const abort=()=>{cleanup();image.src='';reject(new DOMException('Cancelled','AbortError'));};
    const fail=()=>{cleanup();reject(Error('INVALID_FEED_LOGO'));};
    const timer=setTimeout(fail,8000);
    image.onload=()=>{cleanup();resolve();};image.onerror=fail;signal?.addEventListener('abort',abort,{once:true});image.src=logo.dataUrl;
    if(signal?.aborted)abort();
  });
  if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth>320||image.naturalHeight>320)throw Error('INVALID_FEED_LOGO');
  logos.set(logo,image);
}
function drawLogo(ctx:CanvasRenderingContext2D,draft:ShortformDraft,box:{x:number;y:number;width:number;height:number}){
  if(!draft.feedKind||!draft.logo)return false;
  const image=logos.get(draft.logo);if(!image)throw Error('INVALID_FEED_LOGO');
  const scale=Math.min(box.width/image.naturalWidth,box.height/image.naturalHeight);
  ctx.drawImage(image,box.x,box.y+(box.height-image.naturalHeight*scale)/2,image.naturalWidth*scale,image.naturalHeight*scale);
  return true;
}
export async function shortformFonts(draft:ShortformDraft,signal?:AbortSignal) {
  signal?.throwIfAborted();
  // Load the actual Korean unicode subsets before measuring or baking copy.
  // FontFaceSet.load without the text argument would load only the space glyph.
  const copy=[draft.title,draft.highlights,...(draft.feedKind?[]:draft.cta.map(cta=>cta.label)),'사진 · 영상'].join(' ');
  const ready=Promise.all([500,600,700].map(weight=>document.fonts.load(weight+' 36px "Noto Sans KR Variable"',copy))).then(()=>document.fonts.ready);
  await new Promise<void>((resolve,reject)=>{
    const cleanup=()=>signal?.removeEventListener('abort',abort);
    const abort=()=>{cleanup();reject(signal?.reason??new DOMException('Cancelled','AbortError'));};
    signal?.addEventListener('abort',abort,{once:true});
    ready.then(()=>{cleanup();if(signal?.aborted)abort();else resolve();},error=>{cleanup();reject(error);});
  });
  await prepareLogo(draft,signal);
}
function wrap(ctx:CanvasRenderingContext2D,text:string,width:number,preferWords=false) {
  const lines:string[]=[];
  for(const paragraph of text.split('\n')){
    let line='';
    for(const char of Array.from(paragraph)){
      if(line&&ctx.measureText(line+char).width>width){
        const breakAt=preferWords?line.lastIndexOf(' '):-1;
        if(breakAt>0){lines.push(line.slice(0,breakAt));line=line.slice(breakAt+1);}
        else{lines.push(line);line='';}
      }
      line+=char;
    }
    lines.push(line);
  }
  return lines;
}
function drawText(ctx:CanvasRenderingContext2D,text:string,box:{x:number;y:number;width:number;height:number},max:number,min:number,weight:number,color:string,align:'center'|'left'='center',anchor:'middle'|'top'='middle') {
  if(!text.trim())return;
  let size=max,lines:string[]=[];
  for(;size>=min;size--){
    ctx.font=weight+' '+size+'px "Noto Sans KR Variable", sans-serif';
    lines=wrap(ctx,text,box.width,align==='left');
    if(lines.length*size*1.35<=box.height&&lines.every(line=>ctx.measureText(line).width<=box.width))break;
  }
  if(size<min)throw Error('SHORTFORM_TEXT_OVERFLOW');
  ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color;
  const lineHeight=size*1.35,y=box.y+(anchor==='top'?0:(box.height-lines.length*lineHeight)/2);
  lines.forEach((line,index)=>ctx.fillText(line,box.x+(align==='left'?0:box.width/2),y+(index+.5)*lineHeight));
}
export function drawShortformOverlay(ctx:CanvasRenderingContext2D,draft:ShortformDraft,sceneIndex:number) {
  const {width:canvasWidth,height}=shortformOutputSize(draft.format);
  ctx.clearRect(0,0,canvasWidth,height);
  // Imported finished adverts already contain their approved copy. No new
  // lettering, gradient or CTA may be baked over those source-only cards.
  if(draft.showText===false)return;
  const highlights=shortformSceneHighlights(draft,sceneIndex),ctaButtons=draft.feedKind?[]:draft.cta;
  if(draft.layout==='editorial'){
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,336,height);
    const count=Math.min(2,ctaButtons.length),ctaTop=height-40-count*70-Math.max(0,count-1)*12;
    const logo=drawLogo(ctx,draft,{x:32,y:28,width:180,height:52});
    drawText(ctx,draft.title,{x:32,y:logo?100:76,width:272,height:logo?172:196},38,24,700,'#181b1e','left','top');
    drawText(ctx,highlights,{x:32,y:312,width:272,height:(count?ctaTop-32:height-40)-312},28,draft.feedKind?16:22,500,'#3e4348','left','top');
    ctaButtons.slice(0,2).forEach((cta,index)=>{
      const y=ctaTop+index*82;
      ctx.fillStyle=index===count-1?'#171b21':'#eff1f3';
      ctx.beginPath();ctx.roundRect(32,y,272,70,14);ctx.fill();
      drawText(ctx,cta.label,{x:44,y:y+8,width:248,height:54},25,18,600,index===count-1?'#ffffff':'#171b21');
    });
    return;
  }
  if(draft.layout==='immersive'){
    const count=Math.min(2,ctaButtons.length),bodyHeight=highlights.trim()?168:0,ctaHeight=count?88:0;
    const titleTop=height-40-148-(bodyHeight?bodyHeight+16:0)-ctaHeight;
    const gradient=ctx.createLinearGradient(0,Math.max(0,titleTop-160),0,height);
    gradient.addColorStop(0,'rgba(8,10,14,0)');gradient.addColorStop(.42,'rgba(8,10,14,.76)');gradient.addColorStop(1,'rgba(8,10,14,.98)');
    ctx.fillStyle=gradient;ctx.fillRect(0,Math.max(0,titleTop-160),canvasWidth,height-Math.max(0,titleTop-160));
    drawText(ctx,draft.title,{x:44,y:titleTop,width:632,height:148},48,26,700,'#ffffff','left');
    if(bodyHeight)drawText(ctx,highlights,{x:44,y:titleTop+164,width:632,height:bodyHeight},30,22,500,'#f0f1f3','left');
    if(count){
      const buttonWidth=(632-16*(count-1))/count,y=height-110;
      ctaButtons.slice(0,2).forEach((cta,index)=>{
        const x=44+index*(buttonWidth+16);
        ctx.fillStyle=index===count-1?'#ffffff':'#333841';ctx.beginPath();ctx.roundRect(x,y,buttonWidth,70,14);ctx.fill();
        drawText(ctx,cta.label,{x:x+14,y:y+8,width:buttonWidth-28,height:54},26,18,600,index===count-1?'#171b21':'#ffffff');
      });
    }
    return;
  }
  const poster=draft.layout==='poster';
  const ratio=height/1280;
  const logo=drawLogo(ctx,draft,{x:44,y:14,width:180,height:42});
  drawText(ctx,draft.title,{x:44,y:logo?62:(poster?48:28)*ratio,width:632,height:logo?Math.round(236*ratio)-72:(poster?160:112)*ratio},poster?44:38,20,700,'#181b1e');
  const bodyY=(poster?860:940)*ratio;
  const bodyHeight=draft.feedKind?(ctaButtons.length?1080*ratio-bodyY-12:height-bodyY-24):(poster?164:112)*ratio;
  drawText(ctx,highlights,{x:44,y:bodyY,width:632,height:bodyHeight},poster?30:32,16,500,'#3e4348');
  if(ctaButtons.length){
    const gap=16,count=Math.min(2,ctaButtons.length),width=(632-gap*(count-1))/count;
    ctaButtons.slice(0,2).forEach((cta,index)=>{
      const x=44+index*(width+gap),y=1080*ratio;
      ctx.fillStyle=index===count-1?'#171b21':'#eff1f3';
      ctx.beginPath();ctx.roundRect(x,y,width,78*ratio,18);ctx.fill();
      drawText(ctx,cta.label,{x:x+14,y:y+8,width:width-28,height:78*ratio-16},26,16,600,index===count-1?'#ffffff':'#171b21');
    });
  }
}
export function createShortformOverlay(draft:ShortformDraft,index:number) {
  const size=shortformOutputSize(draft.format),canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');
  drawShortformOverlay(ctx,draft,index);return canvas;
}
export function drawShortformFrame(ctx:CanvasRenderingContext2D,draft:ShortformDraft,index:number,visual:HTMLImageElement|HTMLVideoElement|undefined,progress:number,overlay?:HTMLCanvasElement) {
  const size=shortformOutputSize(draft.format);
  ctx.fillStyle=shortformBackground(draft.layout,draft.showText!==false);ctx.fillRect(0,0,size.width,size.height);
  const box=shortformMediaRect(draft.layout,draft.format,draft.showText!==false),video=visual instanceof HTMLVideoElement;
  const width=video?visual.videoWidth:visual?.naturalWidth,height=video?visual.videoHeight:visual?.naturalHeight;
  if(visual&&width&&height){
    const fraction=Math.max(0,Math.min(1,progress)),motion=draft.sources[index]?.motion??draft.motion;
    const factor=video||motion==='still'?1:motion==='zoom'?.92+.08*fraction:.9;
    const scale=Math.min(box.width/width,box.height/height)*factor;
    const w=width*scale,h=height*scale;
    const x=box.x+(box.width-w)*(motion==='pan'&&!video?fraction:.5),y=box.y+(box.height-h)/2;
    ctx.drawImage(visual,x,y,w,h);
  }else{
    ctx.fillStyle='#f2f3f5';ctx.fillRect(box.x,box.y,box.width,box.height);
    drawText(ctx,'사진 · 영상',{x:box.x,y:box.y,width:box.width,height:box.height},32,24,500,'#818791');
  }
  const layer=overlay??createShortformOverlay(draft,index);ctx.drawImage(layer,0,0);
}
export function shortformPreviewLinks(draft:ShortformDraft) {
  return (draft.feedKind?[]:draft.cta).flatMap(cta=>{const url=normalizeShortformUrl(cta.url);return url&&cta.label.trim()?[{label:cta.label,url}]:[];});
}
