import {motionDirection,type MotionPoint,type MotionProposal} from './motion-directions';
import type {MotionLayer} from './motion-layers';

// 원페이지 모션을 앱이 직접 그린다. 이미지는 그대로 두고 카메라·층·글자만 움직이므로 상품 모양과 글자가 변하지 않는다.
// 좌표는 720×1280 기준이며, 릴스·숏츠 버튼이 가리는 아래 20%에는 글자를 두지 않는다.
export const motionAdSize={width:1080,height:1920,fps:30,seconds:8} as const;
const W=720,H=1280,S=motionAdSize.width/W,SEC=motionAdSize.seconds,font='"Aiadcast Ad","Noto Sans KR Variable",sans-serif';
export type MotionBox={x:number;y:number;w:number;h:number};
export type MotionStill={images:string[];width:number;height:number;subject:MotionBox|null;spots:(MotionBox|null)[];review:boolean};
export type MotionCopy={title:[string,string];points:MotionPoint[];price:string;cta:string};
export type MotionAssets={photos:HTMLImageElement[];layers?:MotionLayer[];logo?:HTMLImageElement};
export type MotionAd={proposal:MotionProposal;copy:MotionCopy;still:MotionStill;wet?:boolean;labels:{before:string;after:string;staged:string;review:string}};
type Ctx=CanvasRenderingContext2D;

const cl=(x:number)=>Math.max(0,Math.min(1,x)),sm=(x:number)=>{x=cl(x);return x*x*(3-2*x);},out=(x:number)=>1-Math.pow(1-cl(x),3);
const rnd=(s:number)=>{const x=Math.sin(s*127.1)*43758.5453;return x-Math.floor(x);};
const show=(t:number,a:number,b:number)=>sm((t-a)/.28)*(1-sm((t-b)/.25));

let fonts:Promise<unknown>|undefined;
export function motionFonts(text:string){
 fonts??=Promise.all(([['700','Bold'],['800','ExtraBold'],['900','Black']] as const).map(async([weight,name])=>{
  const face=new FontFace('Aiadcast Ad',`url(${import.meta.env.BASE_URL}fonts/pretendard/Pretendard-${name}.subset.woff2)`,{weight});
  document.fonts.add(await face.load());
 })).catch(()=>{fonts=undefined;});// 글꼴을 못 받으면 앱 기본 글꼴로 그린다.
 return Promise.all([fonts,...[700,800,900].map(w=>document.fonts.load(`${w} 40px "Noto Sans KR Variable"`,text))]);
}

// ───────────── 색 ─────────────
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const light=(c:number[])=>{const [r,g,b]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
const contrast=(a:number[],b:number[])=>{const x=light(a),y=light(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
/** 강조색이 배경에서 읽히지 않으면 읽힐 때까지 밝히거나 어둡게 한다. */
export function readableAccent(accent:string,dark:boolean){
 let c=rgb(accent);const ground=dark?[16,17,20]:[247,245,241];
 for(let i=0;i<24&&contrast(c,ground)<4.6;i++)c=c.map(v=>Math.round(dark?v+(255-v)*.1:v*.9));
 return '#'+c.map(v=>v.toString(16).padStart(2,'0')).join('');
}
type Look={ink:string;soft:string;accent:string;onAccent:string;ground:string;card:string};
export function motionLook(p:MotionProposal):Look{
 // 분해·재료 모임은 검은 배경 위에서만 부품을 오려 낼 수 있다.
 const dark=p.theme.dark||motionDirection(p.direction)?.scene==='layers',accent=readableAccent(p.theme.accent,dark),on=contrast(rgb(accent),[17,17,17])>=contrast(rgb(accent),[255,255,255])?'#111111':'#ffffff';
 return dark?{ink:'#ffffff',soft:'#e8e9ec',accent,onAccent:on,ground:'8,9,12',card:'rgba(12,14,18,.86)'}:{ink:'#17130f',soft:'#3b3631',accent,onAccent:on,ground:'250,248,244',card:'rgba(255,255,255,.95)'};
}

// ───────────── 글자 ─────────────
function setFont(c:Ctx,size:number,weight:number){c.font=`${weight} ${size}px ${font}`;}
function fitSize(c:Ctx,s:string,width:number,max:number,min:number,weight:number){
 let size=max;setFont(c,size,weight);
 while(size>min&&c.measureText(s).width>width){size-=2;setFont(c,size,weight);}
 return size;
}
function text(c:Ctx,s:string,x:number,y:number,size:number,weight:number,color:string,alpha=1,align:CanvasTextAlign='left',width=Infinity){
 if(alpha<=0||!s)return 0;
 c.save();c.globalAlpha*=alpha;const fitted=Number.isFinite(width)?fitSize(c,s,width,size,14,weight):size;setFont(c,fitted,weight);c.textAlign=align;c.fillStyle=color;c.fillText(s,x,y);const w=c.measureText(s).width;c.restore();return w;
}
const measure=(c:Ctx,s:string,size:number,weight:number)=>{setFont(c,size,weight);return c.measureText(s).width;};
function box(c:Ctx,x:number,y:number,w:number,h:number,r:number,color:string,alpha=1){if(alpha<=0)return;c.save();c.globalAlpha*=alpha;c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();c.restore();}
function shade(c:Ctx,y0:number,y1:number,ground:string,a:number){const g=c.createLinearGradient(0,y0,0,y1);g.addColorStop(0,`rgba(${ground},${a})`);g.addColorStop(.55,`rgba(${ground},${a*.72})`);g.addColorStop(1,`rgba(${ground},0)`);c.fillStyle=g;c.fillRect(0,Math.min(y0,y1),W,Math.abs(y1-y0));}
function sparkle(c:Ctx,x:number,y:number,v:number){
 if(v<=0)return;c.save();c.translate(x,y);c.rotate(.3*v);c.globalAlpha=v;c.fillStyle='#fff';c.shadowColor='#fff';c.shadowBlur=20;const r=32*v;c.beginPath();
 for(let i=0;i<8;i++){const R=i%2?r*.16:r,q=i*Math.PI/4;c.lineTo(Math.cos(q)*R,Math.sin(q)*R);}c.fill();c.restore();
}

// ───────────── 사진 ─────────────
/** 화면을 꽉 채운다. cx·cy(0~1)가 화면 가운데(높이 at)에 오도록 하되 사진 밖은 보이지 않는다. */
function photo(c:Ctx,im:HTMLImageElement,zoom=1,cx=.5,cy=.5,at=H/2){
 const k=Math.max(W/im.naturalWidth,H/im.naturalHeight)*zoom,w=im.naturalWidth*k,h=im.naturalHeight*k;
 const x=Math.min(0,Math.max(W-w,W/2-cx*w)),y=Math.min(0,Math.max(H-h,at-cy*h));
 c.drawImage(im,x,y,w,h);
}
function dust(c:Ctx,t:number,color:string){
 for(let k=0;k<20;k++){const ph=(t/SEC*Math.ceil(1+rnd(k)*2)+rnd(k+9))%1;c.globalAlpha=Math.sin(ph*Math.PI)*.45;c.fillStyle=color;c.beginPath();c.arc(rnd(k+4)*W+ph*40,920-ph*680,1+rnd(k+2)*2,0,7);c.fill();}
 c.globalAlpha=1;
}
/** 장점이 차례로 나오는 시간. 1.1초에 시작해 6.2초에 끝난다. */
export function pointWindow(i:number,count:number):[number,number]{const step=5.1/Math.max(1,count);return [1.1+i*step,1.1+(i+1)*step];}

function layersScene(c:Ctx,ad:MotionAd,assets:MotionAssets,look:Look,t:number){
 c.fillStyle='#000';c.fillRect(0,0,W,H);
 const list=assets.layers;if(!list?.length)return;
 const gather=ad.proposal.direction==='gather',top=300,bottom=846,left=26,wide=304,n=list.length;
 const span=Math.max(...list.map(l=>l.w)),total=list.reduce((a,l)=>a+l.h,0);
 const s=Math.min(wide/span,(bottom-top-(n-1)*20)/total),gap=Math.min(46,(bottom-top-total*s)/Math.max(1,n-1));
 const open=out((t-.1)/.85)*(1-sm((t-6.45)/.75));
 let y=top+(bottom-top-total*s-gap*(n-1))/2;
 const place=list.map(l=>{const r={x:left+(wide-l.w*s)/2,y,w:l.w*s,h:l.h*s};y+=r.h+gap;return r;});
 // 닫힌 자리: 분해형은 서로 겹쳐 하나로, 재료형은 맨 아래 그릇 위로 모인다.
 const last=place[n-1],mid=(top+bottom)/2;let stack=0;
 const shut=place.map((p,i)=>{if(gather)return i===n-1?p.y:last.y+last.h*.12;const at=stack;stack+=p.h*.5;return at;});
 const size=stack+last.h*.5;
 const pos=place.map((p,i)=>{const target=gather?shut[i]:mid-size/2+shut[i],k=gather&&i<n-1?.55+.45*open:1;return {...p,x:p.x+p.w*(1-k)/2,w:p.w*k,h:p.h*k,y:target+(p.y-target)*open+Math.sin(t*Math.PI/2+i*.9)*2.5*open,a:gather&&i<n-1?sm(open*1.6):1};});
 const act=place.map((_,i)=>{const [a,b]=pointWindow(i,n);return show(t,a,b);}),any=Math.max(...act);
 pos.forEach((p,i)=>{if(!act[i])return;const cx=p.x+p.w/2,cy=p.y+p.h/2,g=c.createRadialGradient(cx,cy,10,cx,cy,p.w*.66);const [r,gg,b]=rgb(look.accent);g.addColorStop(0,`rgba(${r},${gg},${b},${.42*act[i]})`);g.addColorStop(1,`rgba(${r},${gg},${b},0)`);c.fillStyle=g;c.fillRect(0,0,W,H);});
 for(let i=n-1;i>=0;i--){const p=pos[i];c.save();c.globalAlpha=p.a*(1-.52*any*(1-act[i]));if(act[i]>.02)c.filter=`brightness(${1+.28*act[i]})`;c.drawImage(list[i].canvas,p.x,p.y,p.w,p.h);c.restore();}
 if(gather){const p=pos[n-1];c.save();c.globalCompositeOperation='lighter';for(let k=0;k<26;k++){const ph=(t*.375+rnd(k+200))%1,x=p.x+p.w*(.22+.56*rnd(k+11))+Math.sin(ph*5+k)*16*ph,yy=p.y+p.h*.25-ph*190,r=12+ph*34,a=Math.sin(ph*Math.PI)*.075*(1.5-open*.7);const g=c.createRadialGradient(x,yy,0,x,yy,r);g.addColorStop(0,`rgba(255,240,220,${a})`);g.addColorStop(1,'rgba(255,240,220,0)');c.fillStyle=g;c.fillRect(x-r,yy-r,2*r,2*r);}c.restore();}
 // 이름표는 부품 높이에 맞추되 서로 겹치지 않게 위아래로 민다.
 const lx=372,lh=92,ly=place.map(p=>p.y+p.h/2);for(let i=1;i<n;i++)ly[i]=Math.max(ly[i],ly[i-1]+lh);const over=ly[n-1]-(bottom-30);if(over>0)for(let i=n-1;i>=0;i--)ly[i]=Math.min(ly[i],bottom-30-(n-1-i)*lh);
 ad.copy.points.slice(0,n).forEach((q,i)=>{
  const p=pos[i],on=any>.02?.62+.38*act[i]:1,yy=ly[i]-18;c.save();c.globalAlpha=on*open;c.strokeStyle=look.accent;c.lineWidth=2;c.beginPath();c.moveTo(p.x+p.w-6,p.y+p.h/2);c.lineTo(lx-20,yy);c.lineTo(lx,yy);c.stroke();c.fillStyle=look.accent;c.beginPath();c.arc(p.x+p.w-6,p.y+p.h/2,4.5,0,7);c.fill();c.restore();
  const z=fitSize(c,q.label,268,33,22,800),w=measure(c,q.label,z,800);box(c,lx,yy-24,w+32,48,24,look.accent,on);text(c,q.label,lx+16,yy+1,z,800,look.onAccent,on);text(c,[q.value,q.text].filter(Boolean).join(' '),lx+2,yy+48,29,700,'#fff',on,'left',306);
 });
}

/** 카메라가 다가갈 곳과 배율. 상자가 너무 크면 가운데 질감을 보여 준다. */
export function cameraStop(b:MotionBox|null|undefined,subject:MotionBox|null){
 if(!b){const s=subject??{x:.2,y:.3,w:.6,h:.36};return {x:s.x+s.w/2,y:s.y+s.h/2,z:1.22};}
 const big=b.w>.62,z=big?2.3:Math.max(1.35,Math.min(3.1,.7/b.w,.36/b.h));
 return {x:b.x+b.w/2,y:b.y+b.h*(big?.62:.5),z};
}
function cameraScene(c:Ctx,ad:MotionAd,assets:MotionAssets,t:number){
 const n=ad.copy.points.length,stops=ad.copy.points.map((_,i)=>cameraStop(ad.still.spots[i],ad.still.subject)),home={x:.5,y:.5,z:1};
 // 전체 → 부위 → 부위 → 전체. 다음 자리로 옮기는 데 0.7초.
 let at={...home};
 const move=(to:typeof home,k:number)=>{at={x:at.x+(to.x-at.x)*k,y:at.y+(to.y-at.y)*k,z:at.z+(to.z-at.z)*k};};
 for(let i=0;i<n;i++)move(stops[i],sm((t-pointWindow(i,n)[0]+.25)/.7));
 move(home,sm((t-6.1)/.8));
 const drift=1+.022*(1-Math.cos(t*Math.PI/4));
 photo(c,assets.photos[0],at.z*drift,at.x,at.y,H/2-(at.z>1.01?70*Math.min(1,at.z-1):0));
}
const wiped=(t:number)=>t<7.35?sm((t-.55)/2.5):1-sm((t-7.35)/.55);
function wipeScene(c:Ctx,ad:MotionAd,assets:MotionAssets,t:number){
 const [after,before]=assets.photos,z=1+.018*(1-Math.cos(t*Math.PI/4)),pr=wiped(t),e=pr*(W+340)-170,slope=(y:number)=>e+130-(y/H)*260;
 photo(c,before??after,z);
 c.save();c.beginPath();c.moveTo(-50,-50);c.lineTo(slope(0),-50);for(let y=-50;y<=H+50;y+=24)c.lineTo(slope(y)+(ad.wet?Math.sin(y*.035+t*7)*13:0),y);c.lineTo(-50,H+50);c.closePath();c.clip();photo(c,after,z);c.restore();
 if(pr>.01&&pr<.99){
  if(ad.wet){
   for(let k=0;k<300;k++){const y=310+rnd(k)*560,x=slope(y)+(rnd(k+500)-.62)*95+Math.sin(t*9+k)*4,r=4+rnd(k+90)*17,g=c.createRadialGradient(x-r*.3,y-r*.3,0,x,y,r);g.addColorStop(0,'rgba(255,255,255,.98)');g.addColorStop(.7,'rgba(238,248,255,.85)');g.addColorStop(1,'rgba(200,228,250,.12)');c.fillStyle=g;c.beginPath();c.arc(x,y,r,0,7);c.fill();}
  }else{c.save();c.strokeStyle='#fff';c.lineWidth=7;c.shadowColor='#fff';c.shadowBlur=26;c.beginPath();c.moveTo(slope(0),0);c.lineTo(slope(H),H);c.stroke();c.restore();}
 }
 const s=ad.still.subject??{x:.12,y:.32,w:.76,h:.34};
 ([[.25,.25,3.2],[.68,.35,3.8],[.4,.72,4.5],[.85,.5,5.2]] as const).forEach(([x,y,a])=>sparkle(c,(s.x+x*s.w)*W,(s.y+y*s.h)*H,Math.sin(cl((t-a)/.8)*Math.PI)));
}
function wipeTags(c:Ctx,ad:MotionAd,look:Look,t:number){
 const was=wiped(t)<.5;box(c,W-190,292,150,66,12,was?'rgba(30,24,18,.9)':look.accent);text(c,was?ad.labels.before:ad.labels.after,W-115,326,38,900,was?'#fff':look.onAccent,1,'center',130);
 const lw=measure(c,ad.labels.staged,22,700);box(c,W-40-lw-24,370,lw+24,36,18,'rgba(12,14,18,.72)');text(c,ad.labels.staged,W-52-lw,389,22,700,'#fff');
}

// ───────────── 아래쪽 글자 ─────────────
const panelY=828,panelH=104;
/** 장점 하나를 크게 보여 주는 카드 */
function pointCard(c:Ctx,q:MotionPoint,look:Look,v:number,mark?:string){
 if(v<=0)return;const x=36-(1-v)*30,main=[q.label,q.value].filter(Boolean).join(' '),tx=x+(mark?84:28),w=Math.min(W-80,Math.max(measure(c,main,38,900),measure(c,q.text,27,700))+(mark?112:58));
 box(c,x,panelY,w,q.text?panelH:78,18,look.card,v);box(c,x,panelY,8,q.text?panelH:78,4,look.accent,v);
 if(mark)text(c,mark,x+32,panelY+(q.text?54:41),50,900,look.accent,v);
 text(c,main,tx,panelY+(q.text?37:41),38,900,look.ink,v,'left',W-80-(tx-x)-20);text(c,q.text,tx,panelY+78,27,700,look.soft,v,'left',W-80-(tx-x)-20);
}
/** 마지막에 장점을 한 줄로 모아 준다. */
function summary(c:Ctx,points:MotionPoint[],look:Look,v:number){
 if(v<=0)return;const list=points.slice(0,3),w=(W-80-(list.length-1)*10)/list.length;
 list.forEach((q,i)=>{const x=40+i*(w+10),two=!!q.value;box(c,x,panelY+6,w,two?90:72,14,look.card,v);if(two){text(c,q.label,x+w/2,panelY+30,23,700,look.soft,v,'center',w-16);text(c,q.value,x+w/2,panelY+68,38,900,look.accent,v,'center',w-16);}else text(c,q.label,x+w/2,panelY+43,30,900,look.ink,v,'center',w-18);});
}
function cards(c:Ctx,ad:MotionAd,look:Look,t:number){
 const {direction}=ad.proposal,points=ad.copy.points,n=points.length,end=sm((t-6.35)/.3)*(1-sm((t-7.7)/.25)),start=1-sm((t-.95)/.2);
 if(direction==='number'){
  points.forEach((q,i)=>{const [a,b]=pointWindow(i,n),v=show(t,a,b);if(v<=0)return;const m=/^(\D*)([\d,]+(?:\.\d+)?)(.*)$/.exec(q.value),p=out((t-a)/.6);let big=q.value;
   // 32:9 같은 비율이나 모델 번호는 세지 않고, 단위가 붙은 양만 올라간다.
   if(m&&!/[:/~\-]/.test(q.value)){const num=Number(m[2].replace(/,/g,'')),dp=m[2].split('.')[1]?.length??0;big=m[1]+(p>=1?m[2]:(num*(.4+.6*p)).toLocaleString('en-US',{minimumFractionDigits:dp,maximumFractionDigits:dp,useGrouping:m[2].includes(',')}))+m[3];}
   const y=748+(1-v)*20;text(c,q.label,40,y,32,800,look.soft,v,'left',W-80);text(c,big||q.label,36,y+72,big?108:64,900,look.accent,v,'left',W-80);text(c,q.text,40,y+146,32,700,look.ink,v,'left',W-80);});
  summary(c,points.filter(q=>q.value),look,Math.max(start,end));return;
 }
 if(direction==='steps'||direction==='concern'){
  const ask=direction==='concern',rows=ask?points.slice(1):points,h=62,top=panelY+panelH-rows.length*h;
  if(ask){const q=points[0],v=sm((t-.1)/.3),w=Math.min(W-80,measure(c,q.label,42,900)+64);box(c,40,top-104,w,78,24,look.accent,v);text(c,q.label,72,top-64,42,900,look.onAccent,v,'left',w-64);c.save();c.globalAlpha=v;c.fillStyle=look.accent;c.beginPath();c.moveTo(84,top-30);c.lineTo(84,top-8);c.lineTo(116,top-30);c.fill();c.restore();}
  rows.forEach((q,i)=>{const a=pointWindow(i,rows.length)[0]-.3,v=sm((t-a)/.3)*(1-sm((t-7.7)/.25)),hot=show(t,a,a+5.1/rows.length),y=top+i*h,s=[q.value,q.text].filter(Boolean).join(' ');
   box(c,40-(1-v)*24,y,W-80,h-8,14,look.card,v);box(c,52,y+8,38,38,19,look.accent,v);text(c,ask?'✓':String(i+1),71,y+28,26,900,look.onAccent,v,'center');
   const w=text(c,q.label,106,y+28,33,900,hot>.3?look.accent:look.ink,v,'left',s?300:530);text(c,s,122+Math.min(w,300),y+29,26,700,look.soft,v,'left',W-80-(122+Math.min(w,300))+22);});
  return;
 }
 if(direction==='review'){
  points.forEach((q,i)=>{const [a,b]=pointWindow(i,n),v=Math.max(show(t,a,i===n-1?7.7:b),i===0?start:0);if(v<=0)return;const y=728;box(c,40,y,W-80,216,22,look.card,v);text(c,'“',62,y+74,110,900,look.accent,v);text(c,q.label,W/2,y+104,50,900,look.ink,v,'center',W-140);text(c,[q.value,q.text].filter(Boolean).join(' '),W/2,y+152,29,700,look.soft,v,'center',W-150);text(c,ad.labels.review,W-62,y+192,22,700,look.soft,v,'right');});
  return;
 }
 if(direction==='offer'){
  const main=points.find(q=>q.value)??points[0],rest=points.filter(q=>q!==main),pop=1+.05*Math.sin(cl((t-1)/.5)*Math.PI)+.03*Math.sin(cl((t-6.4)/.5)*Math.PI),big=main.value||main.label;
  c.save();c.translate(40,752);c.scale(pop,pop);const z=fitSize(c,big,W-150,128,60,900),w=measure(c,big,z,900);box(c,-6,-z*.62,w+52,z*1.22,20,look.accent);text(c,big,20,2,z,900,look.onAccent);c.restore();
  if(main.value){const lw=Math.min(W-120,measure(c,main.label,32,900));box(c,34,752-z*.62-58,lw+36,50,14,look.card);text(c,main.label,52,752-z*.62-32,32,900,look.ink,1,'left',W-120);}
  rest.forEach((q,i)=>{const [a,b]=pointWindow(i,rest.length);pointCard(c,q,look,show(t,a,i===rest.length-1?7.7:b));});
  return;
 }
 // 확대·구성·옵션·비교·전후: 카드가 차례로 나오고 마지막에 모아 준다.
 const marks=['set','options','compare'].includes(direction);
 points.forEach((q,i)=>{const [a,b]=pointWindow(i,n);pointCard(c,q,look,show(t,a,b),marks?String(i+1):undefined);});
 summary(c,points,look,Math.max(start,end));
}

export function drawMotionAd(c:Ctx,ad:MotionAd,assets:MotionAssets,t:number){
 const look=motionLook(ad.proposal),scene=motionDirection(ad.proposal.direction)!.scene;
 c.setTransform(S,0,0,S,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.textBaseline='middle';c.imageSmoothingQuality='high';c.fillStyle='#000';c.fillRect(0,0,W,H);
 if(scene==='layers')layersScene(c,ad,assets,look,t);
 else{
  if(scene==='wipe')wipeScene(c,ad,assets,t);
  else if(scene==='camera')cameraScene(c,ad,assets,t);
  else{const s=ad.still.subject,x=s?s.x+s.w/2:.5,y=s?s.y+s.h/2:.5;photo(c,assets.photos[0],1.1+.08*(1-Math.cos(t*Math.PI/4))/2,x,y,y*H-40);}
  dust(c,t,'#fff6e0');
  shade(c,0,430,look.ground,.86);shade(c,H,scene==='cards'?600:820,look.ground,.94);
  if(scene==='wipe')wipeTags(c,ad,look,t);
 }
 // 로고와 제목
 let y=104;
 if(assets.logo){const k=Math.min(180/assets.logo.naturalWidth,42/assets.logo.naturalHeight),w=assets.logo.naturalWidth*k,h=assets.logo.naturalHeight*k;box(c,40,y-22,w+20,h+12,8,'#fff');c.drawImage(assets.logo,50,y-16,w,h);y+=h+26;}
 const lines=ad.copy.title.filter(Boolean),size=Math.min(...lines.map(s=>fitSize(c,s,W-84,76,34,900)));
 lines.forEach((s,i)=>text(c,s,40,y+size*.6+i*size*1.18,size,900,i===lines.length-1&&lines.length>1?look.accent:look.ink));
 if(scene!=='layers')cards(c,ad,look,t);
 // 가격과 버튼. 마지막에 버튼이 두 번 살짝 커진다.
 const by=986,pw=ad.copy.price?text(c,ad.copy.price,40,by,46,900,look.ink,1,'left',ad.copy.cta?330:640)+26:0;
 if(ad.copy.cta){const w=Math.min(300,measure(c,ad.copy.cta,31,900)+74),pulse=1+.04*Math.max(0,Math.sin((t-6.2)*Math.PI*2/.75))*(t>6.2&&t<7.7?1:0);c.save();c.translate(40+pw+w/2,by);c.scale(pulse,pulse);box(c,-w/2,-34,w,68,34,look.accent);text(c,ad.copy.cta+' ›',0,1,31,900,look.onAccent,1,'center',w-34);c.restore();}
 c.setTransform(1,0,0,1,0,0);
}
