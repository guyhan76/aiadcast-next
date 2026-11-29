import {normalizeShortformUrl,shortformMediaRect,shortformSceneHighlights,shortformSize,type ShortformDraft} from './shortform';

export async function shortformFonts(draft:ShortformDraft,signal?:AbortSignal) {
  signal?.throwIfAborted();
  // Load the actual Korean unicode subsets before measuring or baking copy.
  // FontFaceSet.load without the text argument would load only the space glyph.
  const copy=[draft.title,draft.highlights,...draft.cta.map(cta=>cta.label),'사진 · 영상'].join(' ');
  const ready=Promise.all([500,600,700].map(weight=>document.fonts.load(weight+' 36px "Noto Sans KR Variable"',copy))).then(()=>document.fonts.ready);
  await new Promise<void>((resolve,reject)=>{
    const cleanup=()=>signal?.removeEventListener('abort',abort);
    const abort=()=>{cleanup();reject(signal?.reason??new DOMException('Cancelled','AbortError'));};
    signal?.addEventListener('abort',abort,{once:true});
    ready.then(()=>{cleanup();if(signal?.aborted)abort();else resolve();},error=>{cleanup();reject(error);});
  });
}
function wrap(ctx:CanvasRenderingContext2D,text:string,width:number) {
  const lines:string[]=[];
  for(const paragraph of text.split('\n')){
    let line='';
    for(const char of Array.from(paragraph)){
      if(line&&ctx.measureText(line+char).width>width){lines.push(line);line='';}
      line+=char;
    }
    lines.push(line);
  }
  return lines;
}
function drawText(ctx:CanvasRenderingContext2D,text:string,box:{x:number;y:number;width:number;height:number},max:number,min:number,weight:number,color:string) {
  if(!text.trim())return;
  let size=max,lines:string[]=[];
  for(;size>=min;size--){
    ctx.font=weight+' '+size+'px "Noto Sans KR Variable", sans-serif';
    lines=wrap(ctx,text,box.width);
    if(lines.length*size*1.35<=box.height)break;
  }
  if(size<min)throw Error('SHORTFORM_TEXT_OVERFLOW');
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;
  const lineHeight=size*1.35,y=box.y+(box.height-lines.length*lineHeight)/2;
  lines.forEach((line,index)=>ctx.fillText(line,box.x+box.width/2,y+(index+.5)*lineHeight));
}
export function drawShortformOverlay(ctx:CanvasRenderingContext2D,draft:ShortformDraft,sceneIndex:number) {
  const poster=draft.layout==='poster';
  ctx.clearRect(0,0,shortformSize.width,shortformSize.height);
  drawText(ctx,draft.title,{x:44,y:poster?48:28,width:632,height:poster?160:112},poster?44:38,20,700,'#181b1e');
  const highlights=shortformSceneHighlights(draft,sceneIndex);
  drawText(ctx,highlights,{x:44,y:poster?860:940,width:632,height:poster?164:112},poster?30:32,16,500,'#3e4348');
  if(draft.cta.length){
    const gap=16,count=Math.min(2,draft.cta.length),width=(632-gap*(count-1))/count;
    draft.cta.slice(0,2).forEach((cta,index)=>{
      const x=44+index*(width+gap),y=1080;
      ctx.fillStyle=index===count-1?'#171b21':'#eff1f3';
      ctx.beginPath();ctx.roundRect(x,y,width,78,18);ctx.fill();
      drawText(ctx,cta.label,{x:x+14,y:y+8,width:width-28,height:62},26,16,600,index===count-1?'#ffffff':'#171b21');
    });
  }
}
export function createShortformOverlay(draft:ShortformDraft,index:number) {
  const canvas=document.createElement('canvas');canvas.width=shortformSize.width;canvas.height=shortformSize.height;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');
  drawShortformOverlay(ctx,draft,index);return canvas;
}
export function drawShortformFrame(ctx:CanvasRenderingContext2D,draft:ShortformDraft,index:number,visual:HTMLImageElement|HTMLVideoElement|undefined,progress:number,overlay?:HTMLCanvasElement) {
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,720,1280);
  const box=shortformMediaRect(draft.layout),video=visual instanceof HTMLVideoElement;
  const width=video?visual.videoWidth:visual?.naturalWidth,height=video?visual.videoHeight:visual?.naturalHeight;
  if(visual&&width&&height){
    const fraction=Math.max(0,Math.min(1,progress));
    const factor=video||draft.motion==='still'?1:draft.motion==='zoom'?.92+.08*fraction:.9;
    const scale=Math.min(box.width/width,box.height/height)*factor;
    const w=width*scale,h=height*scale;
    const x=box.x+(box.width-w)*(draft.motion==='pan'&&!video?fraction:.5),y=box.y+(box.height-h)/2;
    ctx.drawImage(visual,x,y,w,h);
  }else{
    ctx.fillStyle='#f2f3f5';ctx.fillRect(box.x,box.y,box.width,box.height);
    drawText(ctx,'사진 · 영상',{x:box.x,y:box.y,width:box.width,height:box.height},32,24,500,'#818791');
  }
  const layer=overlay??createShortformOverlay(draft,index);ctx.drawImage(layer,0,0);
}
export function shortformPreviewLinks(draft:ShortformDraft) {
  return draft.cta.flatMap(cta=>{const url=normalizeShortformUrl(cta.url);return url&&cta.label.trim()?[{label:cta.label,url}]:[];});
}
