import {shortformMediaRect} from './shortform';
import type {FeedMotionLayout} from './feed-motion-plan';
import {loadVideoScene} from './video-compose';

function write(ctx:CanvasRenderingContext2D,value:string,box:{x:number;y:number;w:number;h:number},max:number,min:number,color:string,weight:number){
 if(!value.trim())return;
 let size=max,lines:string[]=[];
 for(;size>=min;size--){
  ctx.font=weight+' '+size+'px "Noto Sans KR Variable", sans-serif';lines=[];
  for(const paragraph of value.trim().split('\n')){
   let line='';
   for(const c of paragraph){if(line&&ctx.measureText(line+c).width>box.w){lines.push(line);line='';}line+=c;}
   if(line)lines.push(line);
  }
  if(lines.length*size*1.36<=box.h&&lines.every(s=>ctx.measureText(s).width<=box.w))break;
 }
 if(size<min)throw Error('SHORTFORM_TEXT_OVERFLOW');
 ctx.fillStyle=color;ctx.textAlign='left';ctx.textBaseline='middle';
 lines.forEach((line,i)=>ctx.fillText(line,box.x,box.y+(i+.5)*size*1.36));
}
export async function createFeedMotionOverlay({layout,title,subtitle,logo,signal}:{layout:FeedMotionLayout;title:string;subtitle:string;logo?:File;signal:AbortSignal}){
 signal.throwIfAborted();
 await Promise.all([500,700].map(weight=>document.fonts.load(weight+' 36px "Noto Sans KR Variable"',title+' '+subtitle)));
 signal.throwIfAborted();
 const canvas=document.createElement('canvas');canvas.width=720;canvas.height=900;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');
 const dark=layout.endsWith('-dark'),side=layout.startsWith('feed-side-'),bg=dark?'#11151d':'#faf8f4',ink=dark?'#fff':'#1c2325',secondary=dark?'#d5dbe3':'#505a58',accent=dark?'#70c7d4':'#547a72';
 // The same transparent media aperture is used by the production MP4 renderer.
 ctx.fillStyle=bg;ctx.fillRect(0,0,720,900);
 const media=shortformMediaRect(layout,'4:5',true);
 ctx.clearRect(media.x,media.y,media.width,media.height);
 let resource:Awaited<ReturnType<typeof loadVideoScene>>|undefined;
 try{
  if(logo){
   resource=await loadVideoScene({kind:'image',name:logo.name,media:logo},signal);
   const visual=resource.visual;
   if(!(visual instanceof HTMLImageElement))throw Error('SHORTFORM_UNREADABLE');
   const w=side?214:220,h=60,scale=Math.min(w/visual.naturalWidth,h/visual.naturalHeight);
   if(dark){ctx.fillStyle='#fff';ctx.beginPath();ctx.roundRect(30,24,w+12,h+12,10);ctx.fill();}
   ctx.drawImage(visual,36,30,visual.naturalWidth*scale,visual.naturalHeight*scale);
  }
  if(side){
   write(ctx,title,{x:34,y:logo?122:80,w:224,h:350},44,21,ink,700);
   ctx.fillStyle=accent;ctx.fillRect(34,494,44,4);
   write(ctx,subtitle,{x:34,y:526,w:224,h:288},28,18,secondary,500);
  }else{
   write(ctx,title,{x:34,y:logo?104:48,w:652,h:logo?108:164},52,25,ink,700);
   ctx.fillStyle=accent;ctx.fillRect(34,751,50,4);
   write(ctx,subtitle,{x:34,y:772,w:652,h:106},32,18,secondary,500);
  }
  signal.throwIfAborted();return canvas;
 }finally{resource?.dispose();}
}
