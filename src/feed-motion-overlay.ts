import {loadVideoScene} from './video-compose';
import {splitPrice,type FeedCopy} from './feed-motion-copy';
import type {MotionGroup} from './motion-recipes';
import {shortformOutputSize} from './shortform';

export type FeedFormat='9:16'|'4:5';
/** 등장 순서가 있는 자막 조각. 서버는 이 조각을 시작 시간에 맞춰 얹기만 한다. */
export type FeedCue={canvas:HTMLCanvasElement;x:number;y:number;start:number};
export type FeedOverlay={base:HTMLCanvasElement;cues:FeedCue[];full:HTMLCanvasElement};
type Ctx=CanvasRenderingContext2D;
type Block={x:number;y:number;w:number;h:number;start:number;draw:(ctx:Ctx)=>void};

const family='"Aiadcast Ad","Noto Sans KR Variable",sans-serif';
const accents:Record<MotionGroup,string>={food:'#ffd84a',beauty:'#ffc9d6',fashion:'#f3e3c3',tech:'#7fe0ff',home:'#d9f28b',outdoor:'#ffd98a',service:'#a9e6ff',basic:'#ffe066'};

let fonts:Promise<unknown>|undefined;
export function adFonts(){
 return fonts??=Promise.all(([['700','Bold'],['900','Black']] as const).map(async([weight,name])=>{
  const face=new FontFace('Aiadcast Ad',`url(${import.meta.env.BASE_URL}fonts/pretendard/Pretendard-${name}.subset.woff2)`,{weight});
  document.fonts.add(await face.load());
 })).catch(()=>{fonts=undefined;});// 글꼴을 못 받으면 앱 기본 글꼴로 그린다.
}
function wrap(ctx:Ctx,text:string,width:number){
 const lines:string[]=[];
 for(const paragraph of text.split('\n')){
  let line='';
  for(const word of paragraph.trim().split(/\s+/)){
   const next=line?line+' '+word:word;
   if(ctx.measureText(next).width<=width){line=next;continue;}
   if(line)lines.push(line);
   line=word;
   // 띄어쓰기 없는 긴 낱말만 글자 단위로 나눈다.
   while(ctx.measureText(line).width>width){let n=line.length;while(n>1&&ctx.measureText(line.slice(0,n)).width>width)n--;lines.push(line.slice(0,n));line=line.slice(n);}
  }
  if(line)lines.push(line);
 }
 return lines;
}
function fit(ctx:Ctx,text:string,width:number,max:number,min:number,maxLines:number,weight:number){
 for(let size=max;size>=min;size-=2){
  ctx.font=`${weight} ${size}px ${family}`;
  const lines=wrap(ctx,text,width);
  if(lines.length<=maxLines)return {size,lines:lines.length>1&&!text.includes('\n')?balance(ctx,text,lines,width):lines};
 }
 throw Error('SHORTFORM_TEXT_OVERFLOW');
}
/** 마지막 줄에 낱말 하나만 남지 않도록 줄 폭을 고르게 맞춘다. */
function balance(ctx:Ctx,text:string,lines:string[],width:number){
 let best=lines;
 for(let w=width-10;w>width*.4;w-=10){const next=wrap(ctx,text,w);if(next.length!==lines.length)break;best=next;}
 return best;
}
function shadow(ctx:Ctx,on:boolean){ctx.shadowColor=on?'rgba(0,0,0,.65)':'transparent';ctx.shadowBlur=on?14:0;ctx.shadowOffsetY=on?2:0;}

/** 릴스·숏츠·틱톡의 버튼이 가리는 위 9%, 아래 20%, 오른쪽 11%에는 글자를 두지 않는다. */
export async function createFeedMotionOverlay({copy,group,format,logo,signal}:{copy:FeedCopy;group:MotionGroup;format:FeedFormat;logo?:File;signal:AbortSignal}):Promise<FeedOverlay>{
 signal.throwIfAborted();
 const all=[copy.hook,...copy.benefits,copy.price,copy.cta].join(' ');
 await Promise.all([adFonts(),...[700,900].map(w=>document.fonts.load(`${w} 40px "Noto Sans KR Variable"`,all))]);
 signal.throwIfAborted();
 const {width:W,height:H}=shortformOutputSize(format),tall=format==='9:16';
 const left=44,width=tall?W-left-80:W-left*2,top=tall?116:40,bottom=tall?H-276:H-44,accent=accents[group];
 const sheet=()=>{const c=document.createElement('canvas');c.width=W;c.height=H;const ctx=c.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');return {c,ctx};};
 const base=sheet(),ctx=base.ctx;
 // 어떤 영상 위에서도 읽히도록 위아래만 어둡게 한다.
 const shade=(y0:number,y1:number,strength:number)=>{const g=ctx.createLinearGradient(0,y0,0,y1);g.addColorStop(0,`rgba(0,0,0,${strength})`);g.addColorStop(.55,`rgba(0,0,0,${strength*.62})`);g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,Math.min(y0,y1),W,Math.abs(y1-y0));};
 shade(0,tall?500:340,.58);
 const hasFooter=copy.benefits.length>0||!!copy.price||!!copy.cta;
 if(hasFooter)shade(H,tall?590:390,.5);
 let y=top,resource:Awaited<ReturnType<typeof loadVideoScene>>|undefined;
 try{
  if(logo){
   resource=await loadVideoScene({kind:'image',name:logo.name,media:logo},signal);
   const v=resource.visual;if(!(v instanceof HTMLImageElement))throw Error('SHORTFORM_UNREADABLE');
   const s=Math.min(190/v.naturalWidth,44/v.naturalHeight),w=v.naturalWidth*s,h=v.naturalHeight*s;
   ctx.fillStyle='#fff';ctx.beginPath();ctx.roundRect(left,y,w+24,h+16,10);ctx.fill();
   ctx.drawImage(v,left+12,y+8,w,h);y+=h+34;
  }
 }finally{resource?.dispose();}
 const title=fit(ctx,copy.hook,width,tall?92:76,tall?46:40,3,900);
 ctx.textBaseline='middle';ctx.textAlign='left';shadow(ctx,true);
 title.lines.forEach((line,i)=>{ctx.fillStyle=title.lines.length>1&&i===title.lines.length-1?accent:'#fff';ctx.fillText(line,left,y+(i+.5)*title.size*1.16);});
 shadow(ctx,false);

 // 아래에서 위로 쌓는다: 버튼, 가격, 혜택.
 const blocks:Block[]=[];let floor=bottom;
 if(copy.cta){
  const h=72;ctx.font=`900 34px ${family}`;const w=Math.min(width,ctx.measureText(copy.cta).width+118),x=left,at=floor-h;
  blocks.push({x,y:at,w,h,start:3.4,draw:c=>{
   c.fillStyle='#fff';c.beginPath();c.roundRect(x,at,w,h,36);c.fill();
   c.fillStyle='#111';c.font=`900 34px ${family}`;c.textBaseline='middle';c.fillText(copy.cta,x+34,at+h/2+1);
   c.strokeStyle='#111';c.lineWidth=5;c.lineCap='round';c.lineJoin='round';const ax=x+w-44,ay=at+h/2;c.beginPath();c.moveTo(ax-8,ay-11);c.lineTo(ax+4,ay);c.lineTo(ax-8,ay+11);c.stroke();}});
  floor=at-18;
 }
 if(copy.price){
  const {before,main,after}=splitPrice(copy.price),small=[before,after].filter(Boolean).join(' · ');
  const big=fit(ctx,main,width-44,72,34,1,900);const bw=ctx.measureText(big.lines[0]).width;
  const note=small?fit(ctx,small,width-44,30,20,2,700):undefined;
  const h=big.size*1.2+16+(note?note.lines.length*note.size*1.3:0),noteWidth=note?Math.max(...note.lines.map(l=>{ctx.font=`700 ${note.size}px ${family}`;return ctx.measureText(l).width;})):0;
  const w=Math.max(bw,noteWidth)+44,x=left,at=floor-h;
  blocks.push({x,y:at,w,h,start:2.6,draw:c=>{
   c.fillStyle=accent;c.beginPath();c.roundRect(x,at,w,h,14);c.fill();c.fillStyle='#111';c.textBaseline='middle';
   let ty=at+8;if(note){c.font=`700 ${note.size}px ${family}`;for(const l of note.lines){c.fillText(l,x+22,ty+note.size*.68);ty+=note.size*1.3;}}
   c.font=`900 ${big.size}px ${family}`;c.fillText(big.lines[0],x+22,ty+big.size*.62);}});
  floor=at-20;
 }
 const row=54,rows=copy.benefits.length;
 copy.benefits.forEach((text,i)=>{
  const f=fit(ctx,text,width-66,34,22,1,700),at=floor-(rows-i)*row;
  ctx.font=`700 ${f.size}px ${family}`;const pill=ctx.measureText(f.lines[0]).width+66;
  blocks.push({x:left-6,y:at-4,w:pill,h:row,start:.8+i*.6,draw:c=>{
   c.fillStyle='rgba(12,14,18,.62)';c.beginPath();c.roundRect(left-6,at-1,pill,row-7,24);c.fill();
   c.fillStyle=accent;c.beginPath();c.arc(left+15,at+row/2-4,15,0,Math.PI*2);c.fill();
   c.strokeStyle='#111';c.lineWidth=4;c.lineCap='round';c.lineJoin='round';c.beginPath();c.moveTo(left+8,at+row/2-4);c.lineTo(left+13,at+row/2+1);c.lineTo(left+22,at+row/2-10);c.stroke();
   c.font=`700 ${f.size}px ${family}`;c.fillStyle='#fff';c.textBaseline='middle';c.fillText(f.lines[0],left+42,at+row/2-3);}});
 });
 blocks.sort((a,b)=>a.start-b.start);
 const full=sheet();full.ctx.drawImage(base.c,0,0);
 const cues=blocks.map(b=>{
  b.draw(full.ctx);
  // 영상 합성이 가볍도록 글자가 있는 부분만 잘라 보낸다.
  const x=Math.max(0,Math.floor(b.x)-2),y=Math.max(0,Math.floor(b.y)-2),w=Math.min(W-x,Math.ceil(b.w)+6),h=Math.min(H-y,Math.ceil(b.h)+6);
  const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d')!;g.translate(-x,-y);b.draw(g);
  return {canvas:c,x,y,start:b.start};
 });
 signal.throwIfAborted();
 return {base:base.c,cues,full:full.c};
}
