// 완성 광고의 글자·버튼을 고객이 직접 고친 내용. 사진은 그대로 두고 글자 층만 다시 그리므로 크레딧이 들지 않는다.
import type {MotionCopy} from './motion-ad-create';
import type {PosterBlock,PosterLayer} from './motion-poster';
import {typeFonts,writeLike} from './poster-type';

/** dx·dy 는 화면 크기에 대한 비율. text 가 있으면 앱 글꼴로 다시 쓴다. */
export type PosterEdit={/** 이미지에 없던 버튼을 새로 얹는다. x·y 는 버튼 가운데 자리. 번호는 마지막 덩어리 다음이다. */add?:{x:number;y:number;fill:string;/** 버튼 자리를 내려고 옮긴 글자의 전과 후. 버튼을 빼면 되돌린다. */room?:Record<number,{from?:PosterEdit;to:PosterEdit}>};dx?:number;dy?:number;scale?:number;color?:string;text?:string;hide?:boolean};
/** 글자 덩어리 번호(still.blocks 순서)별 수정. */
export type PosterEdits=Record<number,PosterEdit>;
export const editScale={min:.6,max:1.6} as const;
export const emptyEdit=(e?:PosterEdit)=>!e||!e.hide&&!e.color&&e.text===undefined&&!e.dx&&!e.dy&&(e.scale??1)===1;
/** 숨겼거나 내용을 모두 지운 글자. */
export const gone=(e?:PosterEdit)=>!!e?.hide||e?.text!==undefined&&!e.text.trim();
export const hasEdits=(edits?:PosterEdits)=>Object.values(edits??{}).some(e=>!emptyEdit(e));
/** 새로 얹은 버튼의 번호. */
export const addedAt=(edits?:PosterEdits)=>{const at=Object.entries(edits??{}).find(([,e])=>e.add)?.[0];return at===undefined?undefined:Number(at);};
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));

/** 옮기고 키운 뒤의 자리. 화면 밖으로 나가지 않게 한다. */
export function editedBox<T extends {x:number;y:number;w:number;h:number}>(b:T,e?:PosterEdit):T{
 const k=Math.min(clamp(e?.scale??1,editScale.min,editScale.max),.98/b.w,.98/b.h),w=b.w*k,h=b.h*k;
 return {...b,w,h,x:clamp(b.x+(b.w-w)/2+(e?.dx??0),.01,.99-w),y:clamp(b.y+(b.h-h)/2+(e?.dy??0),.01,.99-h)};
}

type RGB=[number,number,number];
const rgb=(hex:string):RGB=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)) as RGB;
const far=(a:ArrayLike<number>,b:ArrayLike<number>)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const light=(c:RGB)=>(c[0]*.299+c[1]*.587+c[2]*.114)>160;
/** 색이 채워진 판(버튼·스티커)의 바탕색과 그 위 글자색. 가장 넓은 색이 바탕이다. */
function plateColors(d:Uint8ClampedArray):{fill:RGB;ink:RGB}{
 const count=new Map<number,number[]>();
 for(let p=0;p<d.length;p+=4)if(d[p+3]>220){const key=(d[p]>>4)<<8|(d[p+1]>>4)<<4|d[p+2]>>4,v=count.get(key)??[0,0,0,0];v[0]++;v[1]+=d[p];v[2]+=d[p+1];v[3]+=d[p+2];count.set(key,v);}
 const top=[...count.values()].sort((a,b)=>b[0]-a[0]).map(v=>({n:v[0],c:[v[1]/v[0],v[2]/v[0],v[3]/v[0]] as RGB})),fill=top[0]?.c??[0,0,0];
 return {fill,ink:top.find(t=>far(t.c,fill)>110)?.c??(light(fill)?[17,17,17]:[255,255,255])};
}
const plated=(l:PosterLayer)=>l.role==='cta'||l.role==='badge';
function inkBox(d:Uint8ClampedArray,w:number,h:number){
 let x0=w,y0=h,x1=0,y1=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(d[(y*w+x)*4+3]>90){x0=Math.min(x0,x);x1=Math.max(x1,x+1);y0=Math.min(y0,y);y1=Math.max(y1,y+1);}
 return x1>x0?{x:x0,y:y0,w:x1-x0,h:y1-y0}:{x:0,y:0,w,h};
}
function copyOf(l:PosterLayer){const c=document.createElement('canvas');c.width=l.canvas.width;c.height=l.canvas.height;const g=c.getContext('2d',{willReadFrequently:true})!;g.drawImage(l.canvas,0,0);return {c,g,data:g.getImageData(0,0,c.width,c.height)};}
const css=(c:RGB)=>`rgb(${c.map(Math.round).join(',')})`;
const family='"Aiadcast Ad","Noto Sans KR Variable",sans-serif';

/** 색만 바꾼다. 버튼·스티커는 바탕색을 바꾸고, 밝기가 뒤집히면 글자도 읽히는 색으로 바꾼다. */
function recolor(l:PosterLayer,color:string):PosterLayer{
 const {c,g,data}=copyOf(l),d=data.data,next=rgb(color);
 if(plated(l)){
  const {fill,ink}=plateColors(d),span=Math.max(1,far(fill,ink)),letter:RGB=light(next)===light(ink)?light(next)?[17,17,17]:[255,255,255]:ink;
  for(let p=0;p<d.length;p+=4){const k=clamp(((d[p]-fill[0])*(ink[0]-fill[0])+(d[p+1]-fill[1])*(ink[1]-fill[1])+(d[p+2]-fill[2])*(ink[2]-fill[2]))/(span*span),0,1);for(let i=0;i<3;i++)d[p+i]=next[i]*(1-k)+letter[i]*k;}
 }else for(let p=0;p<d.length;p+=4)for(let i=0;i<3;i++)d[p+i]=next[i];
 g.putImageData(data,0,0);return {...l,canvas:c};
}
/** 내용을 바꾼다. 원래 글자를 알면 기울기·굵기·색 나눔·글꼴을 재서 따라 쓰고, 알아보지 못한 글자만 앱 글꼴로 쓴다. */
function rewrite(l:PosterLayer,text:string,W:number,H:number,printed:string|undefined,others:PosterLayer[]):PosterLayer{
 // 길어진 글자가 옆 글자를 덮지 않게, 같은 높이에 있는 이웃 앞에서 멈춘다.
 const beside=others.filter(o=>o!==l&&Math.min(o.y+o.h,l.y+l.h)-Math.max(o.y,l.y)>.25*Math.min(o.h,l.h)),right=Math.min(.97,...beside.filter(o=>o.x+o.w/2>l.x+l.w).map(o=>o.x-.008)),left=Math.max(.03,...beside.filter(o=>o.x+o.w/2<l.x).map(o=>o.x+o.w+.008));
 const own=(l.x+l.w/2),px=(l.role==='headline'?.02:.014)*W,py=(l.role==='headline'?.008:.006)*H,like=printed?.trim()?writeLike(l.canvas,printed,text,{left:(left-l.x)*W,right:(right-l.x)*W,middle:Math.abs(own-.5)<.035,core:{x:px*.6,y:py*.6,w:l.w*W-px*1.2,h:l.h*H-py*1.2}}):undefined;
 return like?{...l,canvas:like.canvas,x:l.x+like.dx/W,y:l.y+like.dy/H,w:like.canvas.width/W,h:like.canvas.height/H}:retype(l,text,W,H);
}
/** 앱 글꼴로 다시 쓴다. 원래 글자의 높이·색·자리를 따르고, 버튼·스티커는 판을 그대로 두고 안의 글자만 다시 쓴다. */
function retype(l:PosterLayer,text:string,W:number,H:number):PosterLayer{
 const {c,g,data}=copyOf(l),d=data.data,box=inkBox(d,c.width,c.height),lines=text.split('\n').map(s=>s.trim()).filter(Boolean);
 if(!lines.length)return l;
 const weight=l.role==='headline'||l.role==='price'||plated(l)?900:700,font=(px:number)=>`${weight} ${px}px ${family}`;
 if(plated(l)){
  const {fill,ink}=plateColors(d);for(let p=0;p<d.length;p+=4)for(let i=0;i<3;i++)d[p+i]=fill[i];g.putImageData(data,0,0);
  const round=box.w<box.h*1.6,rows=lines.length===1&&round&&lines[0].includes(' ')?lines[0].split(/\s+/):lines;
  let px=box.h*(rows.length>1?.62/rows.length:.5);g.font=font(px);px*=Math.min(1,box.w*(round?.74:.84)/Math.max(...rows.map(r=>g.measureText(r).width)));
  g.font=font(px);g.fillStyle=css(ink);g.textAlign='center';g.textBaseline='middle';rows.forEach((r,i)=>g.fillText(r,box.x+box.w/2,box.y+box.h/2+(i-(rows.length-1)/2)*px*1.18));
  return {...l,canvas:c};
 }
 const seen=new Map<number,number[]>();for(let p=0;p<d.length;p+=4)if(d[p+3]>230){const key=(d[p]>>5)<<6|(d[p+1]>>5)<<3|d[p+2]>>5,v=seen.get(key)??[0,0,0,0];v[0]++;v[1]+=d[p];v[2]+=d[p+1];v[3]+=d[p+2];seen.set(key,v);}
 const main=[...seen.values()].sort((a,b)=>b[0]-a[0])[0],color:RGB=main?[main[1]/main[0],main[2]/main[0],main[3]/main[0]]:[17,17,17];
 // 한글 한 줄의 잉크 높이는 글자 크기의 약 0.92배다. 화면 폭을 넘으면 줄인다.
 const left=l.x*W+box.x,center=(left+box.w/2)/W,middle=Math.abs(center-.5)<.035;let px=box.h/.92;
 g.font=font(px);px*=Math.min(1,W*(middle?.9:.95-left/W)/Math.max(...lines.map(r=>g.measureText(r).width)));g.font=font(px);
 const wide=Math.max(...lines.map(r=>g.measureText(r).width)),pad=Math.ceil(px*.12),out=document.createElement('canvas');out.width=Math.ceil(wide)+pad*2;out.height=Math.ceil(px*(1.05+(lines.length-1)*1.2))+pad*2;
 const o=out.getContext('2d')!;o.font=font(px);o.fillStyle=css(color);o.textAlign=middle?'center':'left';o.textBaseline='middle';lines.forEach((r,i)=>o.fillText(r,middle?out.width/2:pad,pad+px*(.54+i*1.2)));
 const x=middle?center*W-out.width/2:left-pad,y=l.y*H+box.y+box.h/2-(pad+px*.525);
 return {...l,solid:undefined,canvas:out,x:x/W,y:y/H,w:out.width/W,h:out.height/H};
}
/** 고객이 새로 얹은 버튼. 글자 길이에 맞춰 판의 폭을 정한다. */
function newButton(e:PosterEdit,block:number,W:number,H:number):PosterLayer{
 const c=document.createElement('canvas'),g=c.getContext('2d')!,text=e.text!.replace(/\s+/g,' ').trim(),fill=e.color??e.add!.fill,font=(px:number)=>`900 ${px}px ${family}`;
 let px=W*.045;g.font=font(px);px*=Math.min(1,W*.74/g.measureText(text).width);g.font=font(px);
 c.width=Math.ceil(Math.max(W*.3,g.measureText(text).width+px*2.4));c.height=Math.ceil(px*2.3);
 g.fillStyle=fill;g.beginPath();g.roundRect(0,0,c.width,c.height,c.height/2);g.fill();
 g.font=font(px);g.fillStyle=light(rgb(fill))?'#171717':'#ffffff';g.textAlign='center';g.textBaseline='middle';g.fillText(text,c.width/2,c.height*.52);
 const w=c.width/W,h=c.height/H;return {role:'cta',index:0,block,solid:true,canvas:c,x:e.add!.x-w/2,y:e.add!.y-h/2,w,h};
}
/**
 * 버튼을 새로 얹은 수정 내용. 아래쪽에 빈 바닥이 있으면 그대로 놓고, 없으면 맨 아래 글자(보통 가격)를 조금 줄여 올려 자리를 낸다.
 * 어느 쪽이든 사진 속 상품 위에는 놓지 않는다. placed 는 지금 보이는 글자 자리다.
 */
export function addButton(edits:PosterEdits,at:number,text:string,plate:CanvasImageSource,placed:{block?:number;x:number;y:number;w:number;h:number}[],W:number,H:number):PosterEdits{
 const c=document.createElement('canvas');c.width=60;c.height=Math.round(60*H/W);const g=c.getContext('2d',{willReadFrequently:true})!;g.drawImage(plate,0,0,c.width,c.height);
 const h=.1035*W/H,w=.36,gap=.012,low=.985-h/2;
 const look=(x:number,y:number)=>{const d=g.getImageData(Math.round((x-w/2)*c.width),Math.round((y-h/2)*c.height),Math.round(w*c.width),Math.max(1,Math.round(h*c.height))).data,n=d.length/4;let sum=0,square=0;for(let p=0;p<d.length;p+=4){const v=d[p]*.299+d[p+1]*.587+d[p+2]*.114;sum+=v;square+=v*v;}return {tone:sum/n,rough:Math.sqrt(Math.max(0,square/n-(sum/n)**2))};};
 const free=(x:number,y:number)=>placed.every(q=>q.x+q.w<x-w/2-gap||q.x>x+w/2+gap||q.y+q.h<y-h/2-gap||q.y>y+h/2+gap);
 const spot=[low,low-.02,low-.04].flatMap(y=>[.5,.26,.74].map(x=>({x,y}))).filter(q=>free(q.x,q.y)).map(q=>({...q,...look(q.x,q.y)})).sort((a,b)=>a.rough+(low-a.y)*300+Math.abs(a.x-.5)*60-b.rough-(low-b.y)*300-Math.abs(b.x-.5)*60)[0]??{x:.5,y:low,...look(.5,low)};
 const next={...edits},floor=low-h/2-gap,room:NonNullable<PosterEdit['add']>['room']={};
 if(!free(spot.x,spot.y)){
  const group=placed.filter(q=>q.block!==undefined&&q.y+q.h>floor),left=Math.min(...group.map(q=>q.x)),right=Math.max(...group.map(q=>q.x+q.w)),top=Math.min(...group.map(q=>q.y)),bottom=Math.max(...group.map(q=>q.y+q.h));
  // 위에 있는 글자에 닿지 않는 만큼만 올린다.
  const above=Math.max(top-.055,...placed.filter(q=>!group.includes(q)&&q.y+q.h<=top+.02&&q.x<right&&q.x+q.w>left).map(q=>q.y+q.h+.004)),k=clamp((floor-above)/(bottom-top),editScale.min,.9),middle=(left+right)/2,start=floor-(bottom-top)*k;
  for(const q of group){const from=edits[q.block!],cx=q.x+q.w/2,cy=q.y+q.h/2,to:PosterEdit={...from,scale:(from?.scale??1)*k,dx:(from?.dx??0)+(middle-cx)*(1-k),dy:(from?.dy??0)+start+(cy-top)*k-cy};next[q.block!]=to;room[q.block!]={...(from?{from}:{}),to};}
 }
 next[at]={add:{x:spot.x,y:spot.y,fill:spot.tone>110?'#171717':'#ffffff',...(Object.keys(room).length?{room}:{})},text};return next;
}
/** 얹은 버튼을 빼고, 자리를 내려고 옮긴 글자를 되돌린다. 그 뒤에 고객이 직접 고친 글자는 그대로 둔다. */
export function removeButton(edits:PosterEdits):PosterEdits{
 const at=addedAt(edits);if(at===undefined)return edits;const next={...edits};delete next[at];
 for(const [i,{from,to}] of Object.entries(edits[at].add!.room??{}))if(JSON.stringify(next[Number(i)])===JSON.stringify(to)){if(from)next[Number(i)]=from;else delete next[Number(i)];}
 return next;
}
/** 층마다 수정 내용을 입힌다. 층 순서는 blocks 순서를 따른다. */
export async function applyEdits(layers:PosterLayer[],edits:PosterEdits|undefined,width:number,height:number,/** blocks 순서의 원래 글자 */printed?:(string|undefined)[]):Promise<PosterLayer[]>{
 if(!hasEdits(edits))return layers;
 if(Object.values(edits!).some(e=>e.text!==undefined))await typeFonts(Object.values(edits!).map(e=>e.text??'').concat(printed?.map(t=>t??'')??[]).join(''));
 const at=addedAt(edits),all=at===undefined||gone(edits![at])?layers:[...layers,newButton(edits![at],at,width,height)];
 return all.flatMap(l=>{
  const e=l.block===undefined?undefined:edits![l.block];if(emptyEdit(e))return [l];if(gone(e))return [];if(e!.add)return [editedBox(l,e)];
  let next=e!.text!==undefined?rewrite(l,e!.text,width,height,printed?.[l.block!],layers):l;if(e!.color)next=recolor(next,e!.color);
  return [editedBox(next,e)];
 });
}

/** 고친 글자만 바꿔 그린다. 손대지 않은 곳은 원본 픽셀 그대로다. layers 는 배경 조각을 가진 원래 층, placed 는 수정한 층. */
export function drawEdited(c:CanvasRenderingContext2D,base:CanvasImageSource,layers:PosterLayer[],placed:PosterLayer[],edits:PosterEdits){
 const W=c.canvas.width,H=c.canvas.height,touched=(l:PosterLayer)=>!emptyEdit(edits[l.block!]);
 c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.imageSmoothingQuality='high';c.drawImage(base,0,0,W,H);
 for(const l of layers)if(l.ground&&touched(l))c.drawImage(l.ground,l.x*W,l.y*H,l.w*W,l.h*H);
 for(const l of placed)if(touched(l))c.drawImage(l.canvas,l.x*W,l.y*H,l.w*W,l.h*H);
}
/** 광고에 인쇄된 글자를 blocks 순서로. */
export function blockTexts(blocks:PosterBlock[],copy:MotionCopy){
 const seen:Record<string,number>={},points=copy.points.filter(p=>p.label.trim()),title=copy.title.filter(s=>s.trim());
 return blocks.map(b=>{if(b.text!==undefined)return b.text;const i=seen[b.role]??0;seen[b.role]=i+1;const p=points[i];
  return b.role==='headline'?title[i]??'':b.role==='benefit'?p?[p.label,p.value,p.text].filter(Boolean).join(' '):'':copy[b.role];});
}
/** AI에게 이미지를 고쳐 달라고 할 때, 화면에서 고친 글자가 옛 글자로 돌아가지 않게 문구에 반영한다. */
export function editedCopy(blocks:PosterBlock[],copy:MotionCopy,edits?:PosterEdits):MotionCopy{
 const seen:Record<string,number>={},points=copy.points.filter(p=>p.label.trim()).map(p=>({...p})),title=copy.title.filter(s=>s.trim()),next={...copy},removed=new Set<number>();
 blocks.forEach((b,at)=>{const i=seen[b.role]??0;seen[b.role]=i+1;const e=edits?.[at],text=gone(e)?'':e?.text?.replace(/\s+/g,' ').trim();if(text===undefined)return;
  if(b.role==='headline')title[i]=text.slice(0,24);
  else if(b.role==='benefit'){if(!text)removed.add(i);else if(points[i]){const words=text.split(' ');let label=words.shift()!;while(words.length&&(label+' '+words[0]).length<=8&&words.length>1)label+=' '+words.shift();points[i]={label:label.slice(0,18),value:'',text:words.join(' ').slice(0,30)};}}
  else next[b.role]=text.slice(0,{eyebrow:20,sub:32,price:40,badge:12,cta:20}[b.role]);
 });
 const at=addedAt(edits);if(at!==undefined&&!gone(edits![at]))next.cta=edits![at].text!.replace(/\s+/g,' ').trim().slice(0,20);
 const kept=title.filter(Boolean);
 return {...next,title:[kept[0]??copy.title[0],kept[1]??''],points:points.filter((_,i)=>!removed.has(i))};
}
