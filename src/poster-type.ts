// 고객이 바꾼 글자를 원래 광고 글자의 기울기·굵기·색 나눔·글꼴에 맞춰 다시 쓴다.
// 원래 글자의 픽셀에서 모양을 재므로 AI를 다시 부르지 않고 크레딧도 들지 않는다.
import {adFonts} from './feed-motion-overlay';

type RGB=[number,number,number];
type Box={x:number;y:number;w:number;h:number};
type Face={family:string;weight:number};
/** 앱 글꼴에 없는 광고체. 글자를 바꿀 때만 받는다. */
const display=[['Aiadcast Han','black-han-sans'],['Aiadcast Hyeon','do-hyeon'],['Aiadcast Jua','jua']] as const;
const faces:Face[]=[{family:'Aiadcast Ad',weight:900},{family:'Aiadcast Ad',weight:700},{family:'Noto Sans KR Variable',weight:500},...display.map(([family])=>({family,weight:400})),{family:'Noto Serif KR Variable',weight:900},{family:'Noto Serif KR Variable',weight:600}];
const font=(f:Face,px:number)=>`${f.weight} ${px}px "${f.family}","Aiadcast Ad","Noto Sans KR Variable",sans-serif`;
let extra:Promise<unknown>|undefined;
export async function typeFonts(text:string){
 extra??=Promise.all(display.map(async([family,file])=>{document.fonts.add(await new FontFace(family,`url(${import.meta.env.BASE_URL}fonts/ad/${file}.woff2)`).load());})).catch(()=>{extra=undefined;});// 못 받은 글꼴은 후보에서 빠지고 앱 글꼴로 쓴다.
 await Promise.all([adFonts(),extra,...faces.filter(f=>f.family.startsWith('Noto')).map(f=>document.fonts.load(`${f.weight} 40px "${f.family}"`,text).catch(()=>[]))]);
}
const board=(w:number,h:number)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.ceil(w));c.height=Math.max(1,Math.ceil(h));return c.getContext('2d',{willReadFrequently:true})!;};
const far=(a:ArrayLike<number>,b:ArrayLike<number>)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const css=(c:RGB)=>`rgb(${c.map(Math.round).join(',')})`;
/** 가장 넓은 색. */
const main=(v:number[][]):RGB=>{const bins=new Map<number,number[]>();for(const q of v){const k=(q[0]>>5)<<6|(q[1]>>5)<<3|q[2]>>5,b=bins.get(k)??[0,0,0,0];b[0]++;for(let c=0;c<3;c++)b[c+1]+=q[c];bins.set(k,b);}const t=[...bins.values()].sort((a,b)=>b[0]-a[0])[0];return t?[t[1]/t[0],t[2]/t[0],t[3]/t[0]]:[17,17,17];};
const median=(v:number[])=>v.sort((a,b)=>a-b)[v.length>>1]??0;

/** 획을 b 만큼 두껍게 쓸 때의 잉크 네모. */
const swell=(b:Box,by:number):Box=>({x:b.x-by/2,y:b.y-by/2,w:b.w+by,h:b.h+by});
/** 투명도만 가진 그림에서 잉크가 있는 네모. */
function bounds(a:Uint8Array,w:number,h:number,r:Box={x:0,y:0,w,h}):Box|undefined{
 let x0=w,y0=h,x1=-1,y1=-1;for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++)if(a[y*w+x]>110){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
 return x1<x0?undefined:{x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};
}
const alphaOf=(g:CanvasRenderingContext2D)=>{const d=g.getImageData(0,0,g.canvas.width,g.canvas.height).data,a=new Uint8Array(d.length/4);for(let i=0;i<a.length;i++)a[i]=d[i*4+3];return a;};

/** 획이 곧게 서는 기울기를 찾는다. 세로획(가로획)이 한 줄로 모일수록 막대가 뾰족해진다. */
function lean(points:number[][],from:number,to:number){
 const size=Math.max(3,points.reduce((m,q)=>Math.max(m,q[1]),0)/70),sharp=(k:number)=>{const bins=new Map<number,number>();for(const [a,b] of points){const v=(a+k*b)/size,i=Math.floor(v),f=v-i;bins.set(i,(bins.get(i)??0)+1-f);bins.set(i+1,(bins.get(i+1)??0)+f);}let s=0;for(const [i,v] of bins)s+=(v-(bins.get(i-1)??0))**2;return s;};
 let best=0,top=sharp(0)*1.04;// 뚜렷하게 나을 때만 기울었다고 본다.
 for(let k=from;k<=to;k+=.02){const s=sharp(k);if(s>top){top=s;best=k;}}
 if(best)for(let k=best-.016;k<=best+.016;k+=.004){const s=sharp(k);if(s>top){top=s;best=k;}}
 return best;
}

type Natural={box:Box;x:number[]};
const natural=new Map<string,Natural|undefined>();
/** 100px 로 썼을 때의 잉크 네모(기준선 기준)와 글자마다의 시작 자리. */
function measure(f:Face,text:string):Natural|undefined{
 const key=font(f,100)+text;if(natural.has(key))return natural.get(key);
 const g=board(text.length*130+80,220);g.font=font(f,100);g.fillText(text,40,150);const b=bounds(alphaOf(g),g.canvas.width,g.canvas.height),x=[...text].map((_,i)=>g.measureText([...text].slice(0,i).join('')).width);x.push(g.measureText(text).width);
 const out=b&&{box:{...b,x:b.x-40,y:b.y-150},x};if(natural.size>400)natural.clear();natural.set(key,out);return out;
}

const gaps=new Map<string,number>();
/** 100px 로 쓴 글자에서 획과 획 사이가 가장 좁은 곳의 너비. 이보다 두껍게 쓰면 'ㄹ' 같은 글자의 속이 막힌다. */
function gapOf(f:Face,char:string){
 const key=f.family+f.weight+char;let v=gaps.get(key);if(v!==undefined)return v;
 const g=board(150,170);g.font=font(f,100);g.fillText(char,20,120);const a=alphaOf(g),w=g.canvas.width,h=g.canvas.height,runs:number[]=[];
 for(const [n,lines,step,jump] of [[h,w,w,1],[w,h,1,w]])for(let k=0;k<lines;k++){let last=-1;for(let i=0;i<n;i++)if(a[k*jump+i*step]>110){if(last>=0&&i-last>1)runs.push(i-last-1);last=i;}}
 v=runs.length?runs.sort((x,y)=>x-y)[Math.floor(runs.length*.12)]:99;gaps.set(key,v);return v;
}
type Ink={fill:string|RGB[]};
type Line={/** 낱말마다의 양 끝. 낱말 사이가 뚜렷이 비지 않으면 없다. */words?:number[][];face:Face;/** 100px 기준 배율 */sx:number;sy:number;bold:number;box:Box;/** 기준선 */base:number;score:number;/** 글자마다 원본에서의 자리와 색 */chars:{x0:number;x1:number;ink:Ink}[]};
const tall=56;
/** 두 그림이 닮은 정도(-1~1). 꽉 찬 색판은 어떤 글자와도 닮지 않은 것으로 나온다. */
const alike=([pq,p2,q2,p,q,n]:number[])=>(pq*n-p*q)/Math.max(1,Math.sqrt(Math.max(0,p2*n-p*p)*Math.max(0,q2*n-q*q)));
const drawn=new WeakMap<Uint8Array,CanvasRenderingContext2D>();
/** 원래 글자와 가장 닮은 글꼴을 찾고, 글자마다 색을 읽는다. mask·colour 는 바로 세운 그림이다. */
function fit(mask:Uint8Array,colour:Uint8ClampedArray,w:number,h:number,box:Box,text:string,among=faces):Line|undefined{
 if(box.w>box.h*24)return;
 const chars=[...text],W=Math.max(8,Math.round(tall*box.w/box.h)),pad=20,small=board(W+pad*2,tall),src=drawn.get(mask)??board(w,h);
 if(!drawn.has(mask)){const img=src.createImageData(w,h);for(let i=0;i<mask.length;i++)img.data[i*4+3]=mask[i];src.putImageData(img,0,0);drawn.set(mask,src);}
 small.imageSmoothingQuality='high';small.drawImage(src.canvas,box.x,box.y,box.w,box.h,pad,0,W,tall);
 const real=alphaOf(small),RW=W+pad*2,sums=new Float64Array(RW+1),sums2=new Float64Array(RW+1);
 for(let x=0;x<RW;x++){let q=0,q2=0;for(let y=0;y<tall;y++){const v=real[y*RW+x];q+=v;q2+=v*v;}sums[x+1]=sums[x]+q;sums2[x+1]=sums2[x]+q2;}
 const draw=(f:Face,bold:number)=>{
  const m=measure(f,text);if(!m)return;const n={box:swell(m.box,bold),x:m.x},kx=W/n.box.w,ky=tall/n.box.h,g=board(RW,tall);g.setTransform(kx,0,0,ky,pad-n.box.x*kx,-n.box.y*ky);g.font=font(f,100);g.fillText(text,0,0);
  if(bold){g.lineWidth=bold;g.lineJoin='miter';g.miterLimit=3;g.strokeText(text,0,0);}
  const a=alphaOf(g),at:number[]=[];let same=0,pp=0,qq=0,p1=0,q1=0,cells=0;
  chars.forEach((_,i)=>{
   if(!chars[i].trim()){at.push(0);return;}
   const l=Math.max(0,Math.floor(pad+(n.x[i]-n.box.x)*kx)),r=Math.min(RW,Math.ceil(pad+(n.x[i+1]-n.box.x)*kx));let top=-9,shift=0,won:number[]=[],p2=0,ps=0;
   // 글자가 있는 점만 모아 두고, 원래 그림 쪽 합은 세로줄 누적값으로 구한다.
   const dots:number[]=[];for(let y=0;y<tall;y++)for(let x=l;x<r;x++){const p=a[y*RW+x];if(p){dots.push(y*RW+x);p2+=p*p;ps+=p;}}
   for(let d=-9;d<=9;d++){let pq=0;for(const i of dots)pq+=a[i]*real[i+d];const lo=Math.max(0,l+d),hi=Math.max(lo,Math.min(RW,r+d)),v=[pq,p2,sums2[hi]-sums2[lo],ps,sums[hi]-sums[lo],tall*(r-l)],s=alike(v)-Math.abs(d)*.002;if(s>top){top=s;shift=d;won=v;}}
   at.push(shift);same+=won[0];pp+=won[1];qq+=won[2];p1+=won[3];q1+=won[4];cells+=won[5];
  });
  return {n,a,at,score:alike([same,pp,qq,p1,q1,cells])-.35*Math.max(0,Math.abs(Math.log(kx/ky))-.18),kx,ky};
 };
 let face=among[0],bold=0,best=draw(face,0);if(!best)return;
 for(const f of among.slice(1)){if(!document.fonts.check(`${f.weight} 20px "${f.family}"`))continue;const v=draw(f,0);if(!v)continue;/* 뚜렷이 닮지 않았으면 광고에 가장 흔한 굵은 고딕으로 둔다. */v.score-=f.weight===700?.01:f.family.startsWith('Noto Serif')&&v.score<.62?1:f.family.startsWith('Noto Serif')?.06:.035;if(v.score>best.score){best=v;face=f;}}
 // 원래 글자의 획 두께를 잉크 넓이로 재서, 앱 글꼴이 더 가늘면 그만큼 두껍게 쓴다.
 const heavy=(v:Uint8Array)=>{let n=0;for(const q of v)n+=q;return n;},aim=heavy(real);
 if(among.length>1&&best.score>.45)for(let lo=0,hi=14;hi-lo>1;){const b=(lo+hi)>>1,v=draw(face,b);if(v&&heavy(v.a)<=aim){lo=b;if(v.score>best.score-.05){best=v;bold=b;}}else hi=b;}
 const k=box.w/W,ky=box.h/tall,{n,a,at}=best;
 const wordsOf=()=>{
  const cuts=[pad];for(let i=0;i<chars.length;i++)if(chars[i]===' '){
   const mid=pad+((n.x[i]+n.x[i+1])/2-n.box.x)*best!.kx,ends:number[]=[];let open=-1;
   for(let x=Math.max(pad,Math.round(mid-tall*.6));x<=Math.min(pad+W-1,mid+tall*.6);x++){if(sums[x+1]-sums[x]<tall*6){if(open<0)open=x;}else if(open>=0){ends.push(open,x);open=-1;}}
   let wide=2,cut=-1;for(let j=0;j<ends.length;j+=2)if(ends[j+1]-ends[j]>wide){wide=ends[j+1]-ends[j];cut=(ends[j]+ends[j+1])/2;}
   if(cut<0||wide<tall*.09||cut<=cuts.at(-1)!)return;cuts.push(Math.round(cut));
  }
  cuts.push(pad+W);
  return cuts.slice(1).map((to,i)=>{let l=cuts[i],q=to;while(l<q&&sums[l+1]-sums[l]<tall*6)l++;while(q>l&&sums[q]-sums[q-1]<tall*6)q--;return [box.x+(l-pad)*k,box.x+(q-pad)*k];});
 };
 return {face,bold,score:best.score,sx:box.w/n.box.w,sy:box.h/n.box.h,box,base:box.y-n.box.y*box.h/n.box.h,words:wordsOf(),chars:chars.map((_,i)=>{
  const l=pad+(n.x[i]-n.box.x)*best!.kx,r=pad+(n.x[i+1]-n.box.x)*best!.kx,bands:number[][][]=Array.from({length:5},()=>[]);
  for(let y=1;y<tall-1;y++)for(let x=Math.max(0,Math.floor(l));x<Math.min(RW,r);x++){const X=x+at[i];if(a[y*RW+x]<200||X<0||X>=RW||real[y*RW+X]<230)continue;const p=(Math.min(h-1,Math.floor(box.y+(y+.5)*ky))*w+Math.min(w-1,Math.max(0,Math.floor(box.x+(X-pad+.5)*k))))*4;bands[Math.floor(y*5/tall)].push([colour[p],colour[p+1],colour[p+2]]);}
  const mid=(v:number[][]):RGB=>[0,1,2].map(c=>median(v.map(q=>q[c]))) as RGB,all=main(bands.flat()),stops=bands.map(v=>v.length>12?mid(v):all),even=bands.every((v,j)=>v.filter(q=>far(q,stops[j])>60).length<v.length*.25);
  return {x0:box.x+(l+at[i]-pad)*k,x1:box.x+(r+at[i]-pad)*k,ink:{fill:even&&stops.some(s=>far(s,all)>34)?stops:css(all)}};
 })};
}

/** 바뀐 글자가 원래 어느 글자의 색을 이어받는지. 앞뒤로 그대로인 글자는 자기 색을 지킨다. */
export function inherit(before:string,after:string):number[]{
 const a=[...before],b=[...after];let head=0,tail=0;while(head<a.length&&head<b.length&&a[head]===b[head])head++;while(tail<a.length-head&&tail<b.length-head&&a[a.length-1-tail]===b[b.length-1-tail])tail++;
 const words=(v:string[],from:number,to:number)=>{const out:number[][]=[];let open=false;for(let i=from;i<to;i++){if(!v[i].trim()){open=false;continue;}if(!open){out.push([]);open=true;}out.at(-1)!.push(i);}return out;};
 const old=words(a,head,a.length-tail),fresh=words(b,head,b.length-tail),oldAll=old.flat(),freshAll=fresh.flat(),map=new Map<number,number>();
 const near=Math.max(0,Math.min(a.length-1,head?head-1:a.length-tail));
 if(old.length===fresh.length)fresh.forEach((w,i)=>w.forEach((c,j)=>map.set(c,old[i][Math.min(old[i].length-1,Math.floor(j*old[i].length/w.length))])));
 else freshAll.forEach((c,j)=>map.set(c,oldAll.length?oldAll[Math.floor(j*oldAll.length/freshAll.length)]:near));
 return b.map((_,i)=>i<head?i:i>=b.length-tail?i-b.length+a.length:map.get(i)??near);
}
/** 여러 줄로 쓰인 글자를 줄마다 나눈다. */
function split(text:string,counts:number[]){
 if(text.includes('\n'))return text.split('\n').map(s=>s.trim()).filter(Boolean);
 const words=text.trim().split(/\s+/),total=counts.reduce((a,b)=>a+b,0);
 if(words.length!==total){let left=words.length;counts=counts.map((c,i)=>{const n=i===counts.length-1?left:Math.max(left>=counts.length-i?1:0,Math.min(left-(counts.length-1-i),Math.round(c*words.length/total)));left-=n;return Math.max(0,n);});}
 let at=0;return counts.map(c=>words.slice(at,at+=c).join(' '));
}

/** 가격은 숫자와 단위로, 그 밖에는 첫 낱말과 나머지로 나눈다. */
const parted=(text:string)=>{const m=/^([\d,.]+)\s*(\D+)$/.exec(text.trim())??/^(\S+)\s+(.+)$/.exec(text.trim());return m?[m[1],m[2]]:undefined;};
type Plan={/** 줄이 아니라 옆으로 이어진 조각 */side?:boolean;up:DOMMatrix;room:number;lines:{text:string;count:number;line:Line}[];score:number};
type Read=Plan&{/** 글자 뒤 색판의 색 */panel?:RGB};
/** 층에서 글자만 골라 바로 세우고, 줄마다 닮은 글꼴을 찾는다. 색판이나 붓 자국 위의 글자는 색을 몇 갈래로 나눈 뒤 어느 색이 글자인지 맞춰 본다. */
function read(d:Uint8ClampedArray,w:number,h:number,before:string,core:Box):Read|undefined{
 const n=w*h,near=new Int8Array(n).fill(-1),tones:{c:RGB;n:number}[]=[],bins=new Map<number,number[]>();
 for(let p=0;p<d.length;p+=4)if(d[p+3]>200){const k=(d[p]>>5)<<6|(d[p+1]>>5)<<3|d[p+2]>>5,v=bins.get(k)??[0,0,0,0];v[0]++;for(let c=0;c<3;c++)v[c+1]+=d[p+c];bins.set(k,v);}
 let solid=0;for(const v of bins.values())solid+=v[0];
 for(const v of [...bins.values()].sort((a,b)=>b[0]-a[0])){const c=[1,2,3].map(i=>v[i]/v[0]) as RGB,t=tones.find(t=>far(t.c,c)<90);if(t)t.n+=v[0];else if(tones.length<3&&v[0]>solid*.02)tones.push({c,n:v[0]});}
 const main=tones.filter(t=>t.n>solid*.04);if(!main.length)return;
 for(let i=0;i<n;i++)if(d[i*4+3]>60){let best=1e9;main.forEach((t,j)=>{const v=far([d[i*4],d[i*4+1],d[i*4+2]],t.c);if(v<best){best=v;near[i]=j;}});}
 const looks=Array.from({length:(1<<main.length)-1},(_,k)=>k+1).flatMap(set=>{
  const mask=new Uint8Array(n);for(let i=0;i<n;i++)if(near[i]>=0&&set>>near[i]&1)mask[i]=d[i*4+3];
  // 글자 상자 밖에 있는 옆 글자 조각은 보지 않는다.
  const parts:{q:number[];x:number;y:number;x0:number;x1:number;y0:number;y1:number}[]=[],seen=new Uint8Array(n);
  for(let s=0;s<n;s++){
   if(seen[s]||mask[s]<=60)continue;const q=[s],o={q,x:0,y:0,x0:w,x1:0,y0:h,y1:0};seen[s]=1;let inside=0;
   for(let m=0;m<q.length;m++){const i=q[m],x=i%w,y=(i-x)/w;o.x0=Math.min(o.x0,x);o.x1=Math.max(o.x1,x);o.y0=Math.min(o.y0,y);o.y1=Math.max(o.y1,y);if(x>=core.x&&x<core.x+core.w&&y>=core.y&&y<core.y+core.h)inside++;for(const j of [x?i-1:-1,x<w-1?i+1:-1,i-w,i+w])if(j>=0&&j<n&&!seen[j]&&mask[j]>60){seen[j]=1;q.push(j);}}
   o.x=(o.x0+o.x1)/2;o.y=(o.y0+o.y1)/2;if(inside<q.length*.5||q.length<4)for(const i of q)mask[i]=0;else parts.push(o);
  }
  // 붓 자국 가장자리의 잔 조각은 큰 획들이 차지한 자리 밖에 있다. 뺀 것과 두 가지로 맞춰 본다.
  const most=Math.max(0,...parts.map(o=>o.q.length)),big=parts.filter(o=>o.q.length>most*.22&&o.q.length>.18*(o.x1-o.x0+1)*(o.y1-o.y0+1)),reach=.15*Math.max(0,...big.map(o=>o.y1-o.y0)),x0=Math.min(...big.map(o=>o.x0))-reach,x1=Math.max(...big.map(o=>o.x1))+reach,y0=Math.min(...big.map(o=>o.y0))-2,y1=Math.max(...big.map(o=>o.y1))+2,stray=parts.filter(o=>o.x<x0||o.x>x1||o.y<y0||o.y>y1);
  const masks=[mask];if(stray.length){const clean=mask.slice();for(const o of stray)for(const i of o.q)clean[i]=0;masks.push(clean);}
  return masks.map(mask=>{
  const points:number[][]=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]>128)points.push([x,y]);if(points.length<30)return;
  const tilt=-lean(points.map(([x,y])=>[y,x]),-.16,.16),guess=lean(points.map(([x,y])=>[x,y-tilt*x]),-.12,.4),only=board(w,h),pic=only.createImageData(w,h);pic.data.set(d);for(let i=0;i<n;i++)pic.data[i*4+3]=mask[i];only.putImageData(pic,0,0);
  const at=(slant:number,among=faces.slice(0,1))=>{const a=upright(only.canvas,before,tilt,slant,among);if(Math.abs(tilt)<.015)return a;const b=upright(only.canvas,before,0,slant,among);return b&&b.score>(a?.score??-1)+.02?b:a;};let slant=guess,top=at(guess);
  const better=(v:number,by:number)=>{const p=at(v);if(p&&p.score>(top?.score??-1)+by){top=p;slant=v;}};if(Math.abs(guess)>.03)better(0,.01);if(Math.abs(guess-.15)>.04)better(.15,.01);
  return {set,at,better,score:()=>top?.score??-1,slant:()=>slant};
  });
 }).filter(v=>v!==undefined).sort((a,b)=>b.score()-a.score()).slice(0,3);
 let found:Read|undefined;
 for(const v of looks){if(v.score()<.1||v.score()<looks[0].score()-.2)continue;for(const by of [-.06,.06,-.03,.03])v.better(v.slant()+by,.005);const p=v.at(v.slant(),faces);if(p&&p.score>(found?.score??0))found={...p,panel:main.map((t,j)=>({...t,j})).filter(t=>!(v.set>>t.j&1)).sort((a,b)=>b.n-a.n)[0]?.c};}
 return found;
}
function upright(letters:HTMLCanvasElement,before:string,tilt:number,slant:number,among:Face[]):Plan|undefined{
 // 후보를 거를 때는 한 줄로만 빠르게 보고, 고른 뒤에 줄·크기·글꼴까지 자세히 맞춘다.
 const deep=among.length>1;
 const w=letters.width,h=letters.height;
 // 바로 세운 그림에서 재고, 쓸 때는 거꾸로 눕힌다.
 const room=Math.ceil(Math.abs(slant)*h+Math.abs(tilt)*w)+4,up=new DOMMatrix([1-slant*tilt,-tilt,slant,1,room,room]);
 const straight=(source:HTMLCanvasElement)=>{const g=board(w+room*2,h+room*2);g.imageSmoothingQuality='high';g.setTransform(up);g.drawImage(source,0,0);return g;};
 const S=straight(letters),SW=S.canvas.width,SH=S.canvas.height,SA=alphaOf(S),SC=S.getImageData(0,0,SW,SH).data,all=bounds(SA,SW,SH);if(!all)return;
 const ratio=(text:string)=>{const n=measure(faces[0],text);return n?n.box.w/n.box.h:1;},runs=(n:number,on:(i:number)=>boolean,gap:number)=>{const out:number[][]=[];for(let i=0;i<n;i++)if(on(i)){const q=out.at(-1);if(q&&i-q[1]<=gap)q[1]=i;else out.push([i,i]);}return out;};
 /** 줄 안에서 글자 옆의 아이콘을 빼고, 글자 길이에 맞는 쪽만 남긴다. */
 const trims=new Map<string,Box>(),trim=(r:Box,text:string):Box=>{const key=[r.x,r.y,r.w,r.h,text].join();let b=trims.get(key);if(!b)trims.set(key,b=trimmed(r,text));return b;};
 const trimmed=(r:Box,text:string):Box=>{
  const want=ratio(text);  const col=new Int32Array(SW);for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++)if(SA[y*SW+x]>110)col[x]++;const parts=runs(SW,i=>col[i]>0,Math.max(2,r.h*.07)).flatMap(q=>bounds(SA,SW,SH,{x:q[0],y:r.y,w:q[1]-q[0]+1,h:r.h})??[]).filter(q=>q.h>r.h*.12).slice(0,40);let best=r,cost=Math.abs(Math.log(r.w/r.h/want));
  if(cost>.2)for(let i=0;i<parts.length;i++)for(let j=i,y0=SH,y1=0;j<parts.length;j++){y0=Math.min(y0,parts[j].y);y1=Math.max(y1,parts[j].y+parts[j].h);const x=parts[i].x,b={x,y:y0,w:parts[j].x+parts[j].w-x,h:y1-y0};if(b.h<8)continue;const c=Math.abs(Math.log(b.w/b.h/want))+(parts.length-1-j+i?.12+.02*(parts.length-1-j+i):0);if(c<cost){cost=c;best=b;}}
  return best;
 };
 const words=before.split(' ');let rows:{box:Box;text:string;count:number}[]=[{box:trim(all,before),text:before,count:words.length}];
 const first=rows,off=(q:{box:Box;text:string})=>Math.abs(Math.log(q.box.w/q.box.h/ratio(q.text)));
 if(off(rows[0])>.3){
  // 왼쪽 아이콘을 뺀 나머지 폭에서도 줄을 찾아본다.
  const col=new Int32Array(SW);for(let y=all.y;y<all.y+all.h;y++)for(let x=all.x;x<all.x+all.w;x++)if(SA[y*SW+x]>110)col[x]++;const gaps=runs(SW,i=>col[i]>0,Math.max(2,all.h*.07));let cost=off(rows[0]);
  for(const from of [0,1,2].filter(i=>i<gaps.length)){
   const x0=gaps[from][0],wide=all.x+all.w-x0,line=new Int32Array(SH);for(let y=all.y;y<all.y+all.h;y++)for(let x=x0;x<x0+wide;x++)if(SA[y*SW+x]>110)line[y]++;
   const bands=runs(SH,i=>line[i]>1,1).filter(q=>q[1]-q[0]>=6).slice(0,5);
   const place=(band:number,word:number,made:typeof rows)=>{
    if(word===words.length){const c=made.reduce((s,q)=>s+off(q),0)/made.length+.06*(bands.length-made.length)+.05*from;if(c<cost){cost=c;rows=made;}return;}
    if(band===bands.length)return;if(!made.length)place(band+1,word,made);
    for(let n=1;n<=words.length-word;n++){const text=words.slice(word,word+n).join(' '),b=bounds(SA,SW,SH,{x:x0,y:bands[band][0],w:wide,h:bands[band][1]-bands[band][0]+1});if(b)place(band+1,word+n,[...made,{box:trim(b,text),text,count:n}]);}
   };
   if(words.length<=7)place(0,0,[]);
  }
 }
 if(deep&&rows!==first){const by=(q:typeof rows)=>q.reduce((n,v)=>n+(fit(SA,SC,SW,SH,v.box,v.text,faces.slice(0,1))?.score??0),0)/q.length;if(by(first)>by(rows))rows=first;}
 if(deep&&rows.length===1&&off(rows[0])>.1&&rows[0].box.w/rows[0].box.h<ratio(before)){
  // 글자에 붙은 밑줄 붓 자국 때문에 키가 크게 잡혔으면 그만큼 뺀다.
  const b=rows[0].box;let top=fit(SA,SC,SW,SH,b,before,faces.slice(0,1))?.score??0;
  for(const cut of [.08,.15,.22])for(const y of [b.y,b.y+Math.round(b.h*cut)]){const box={...b,y,h:Math.round(b.h*(1-cut))},v=fit(SA,SC,SW,SH,box,before,faces.slice(0,1));if(v&&v.score>top+.02){top=v.score;rows=[{...rows[0],box}];}}
 }
 const price=(deep||/^\d/.test(before))&&rows.length===1&&parted(before);
 if(price){
  // '4만원'의 4처럼 앞부분만 크게 쓴 글자는 앞과 뒤를 따로 맞춘다.
  const b=rows[0].box,col=new Int32Array(SW);for(let y=b.y;y<b.y+b.h;y++)for(let x=b.x;x<b.x+b.w;x++)if(SA[y*SW+x]>110)col[x]++;let best:(Plan&{cut:Box[]})|undefined;
  for(const [from,to] of runs(b.x+b.w,i=>i>b.x&&i<b.x+b.w-1&&col[i]<=b.h*.03,0)){
   const cut=(from+to)>>1,l=bounds(SA,SW,SH,{x:b.x,y:b.y,w:cut-b.x,h:b.h}),r=bounds(SA,SW,SH,{x:cut,y:b.y,w:b.x+b.w-cut,h:b.h});if(!l||!r||l.h<10||r.h<10||Math.max(off({box:l,text:price[0]}),off({box:r,text:price[1]}))>.35||Math.max(l.h,r.h)<1.25*Math.min(l.h,r.h))continue;
   const two=[l,r].map((box,i)=>fit(SA,SC,SW,SH,box,price[i],among.slice(0,1)));if(!two[0]||!two[1])continue;const score=(two[0].score+two[1].score)/2;
   if(score>(best?.score??0))best={up,room,side:true,lines:two.map((line,i)=>({text:price[i],count:1,line:line!})),score,cut:[l,r]};
  }
  if(best&&best.score>(fit(SA,SC,SW,SH,b,before,among.slice(0,1))?.score??0)+.08){
   if(!deep)return best;const two=best.cut.map((box,i)=>fit(SA,SC,SW,SH,box,price[i],among));if(two[0]&&two[1])return {...best,lines:two.map((line,i)=>({text:price[i],count:1,line:line!})),score:(two[0].score+two[1].score)/2};
  }
 }
 const lines=rows.flatMap(r=>{const line=fit(SA,SC,SW,SH,r.box,r.text,among);return line?[{text:r.text,count:r.count,line}]:[];});if(lines.length<rows.length)return;
 return {up,room,lines,score:Math.min(...lines.map(l=>l.line.score))};
}
/** 위아래와 양옆 중 세 쪽 이상 가까이에 판이 있는 자리. */
function within(flat:Uint8Array,w:number,h:number,reach:number){
 const sides=new Uint8Array(w*h);
 for(const [step,line,lines,jump] of [[1,w,h,w],[w,h,w,1]])for(let k=0;k<lines;k++)for(const back of [false,true]){let last=-1e9;for(let n=0;n<line;n++){const i=k*jump+(back?line-1-n:n)*step;if(flat[i])last=n;if(n-last<=reach)sides[i]++;}}
 return sides.map(v=>v>2?1:0);
}
/** 글자를 한 자씩 고치는 동안 같은 글자를 다시 재지 않는다. */
const known=new WeakMap<HTMLCanvasElement,{key:string;found:Read|undefined}>();
/** 바꾼 글자의 새 그림과, 원래 층의 왼쪽 위에서 얼마나 떨어져 있는지. 원래 글자를 알아보지 못하면 비워 돌려준다. */
export function writeLike(layer:HTMLCanvasElement,before:string,after:string,/** 층 좌표에서 새 글자가 넘지 말아야 할 왼쪽·오른쪽과, 화면 가운데에 놓인 글자인지 */limit:{left:number;right:number;middle:boolean;/** 글자를 읽은 상자 */core:Box}):{canvas:HTMLCanvasElement;dx:number;dy:number;score:number}|undefined{
 before=before.replace(/\s+/g,' ').trim();if(!before||!after.trim())return;
 const w=layer.width,h=layer.height,orig=board(w,h);orig.drawImage(layer,0,0);const pic=orig.getImageData(0,0,w,h),d=pic.data,shape=new Uint8Array(w*h);for(let i=0;i<shape.length;i++)shape[i]=d[i*4+3];
 const whole=bounds(shape,w,h);if(!whole)return;
 // 재는 일은 작은 그림으로 충분하다. z 는 줄인 배율.
 const z=Math.min(1,110/whole.h),small=board(w*z,h*z);small.imageSmoothingQuality='high';small.setTransform(z,0,0,z,0,0);small.drawImage(layer,0,0);
 const c0=limit.core,key=before+JSON.stringify(c0),kept=known.get(layer),found=kept?.key===key?kept.found:read(small.getImageData(0,0,small.canvas.width,small.canvas.height).data,small.canvas.width,small.canvas.height,before,{x:c0.x*z,y:c0.y*z,w:c0.w*z,h:c0.h*z});
 known.set(layer,{key,found});if(!found||found.score<.3)return;
 const {panel,up,room,lines}=found,down=new DOMMatrix().scale(1/z).multiply(up.inverse());
 const texts=found.side?parted(after):split(after,lines.map(r=>r.count));if(!texts)return;const pad=Math.ceil(whole.h*.25)+4;
 let extraLeft=pad,extraRight=pad,push=0;const jobs:((g:CanvasRenderingContext2D,letters:HTMLCanvasElement)=>void)[]=[],erased:Box[]=[];
 const panelBox=panel&&{x:whole.x*z,y:whole.y*z,w:whole.w*z,h:whole.h*z};
 lines.forEach(({line,text:old},i)=>{
  const text=texts[i]??'';if(text===old&&!push)return;const L=line;if(!text){erased.push(L.box);return;}
  // 앞뒤로 바뀌지 않은 낱말은 광고의 원래 그림을 그대로 쓰고, 바뀐 낱말만 새로 쓴다.
  const a=old.split(' '),b=text.split(' ');let head=0,tail=0;while(head<Math.min(a.length,b.length)&&a[head]===b[head])head++;while(tail<Math.min(a.length,b.length)-head&&a[a.length-1-tail]===b[b.length-1-tail])tail++;
  const part=!push&&!found.side&&L.words?.length===a.length&&head+tail>0&&head+tail<Math.min(a.length,b.length)&&L.score>.45,fresh=part?b.slice(head,b.length-tail).join(' '):text,n0=measure(L.face,fresh);if(!n0)return;
  const n={box:swell(n0.box,L.bold),x:n0.x},was=part?[L.words![head][0],L.words![a.length-1-tail][1]]:[L.box.x,L.box.x+L.box.w],room0=was[1]-was[0];
  // 새 낱말의 너비가 원래와 거의 같으면 그 자리에 꼭 맞춘다.
  const snug=part&&Math.abs(n.box.w*L.sx/room0-1)<.12?room0/(n.box.w*L.sx):1,more=n.box.w*L.sx*snug-room0,wide=part?L.box.w+more:n.box.w*L.sx;
  // 화면(또는 색판) 밖으로 나가면 줄인다.
  const next=found.side&&i===0?lines[1].line.box:undefined,start=L.box.x+push,mid=L.box.x+L.box.w/2,lo=panelBox?panelBox.x+panelBox.h*.18+room:limit.left*z+room,hi=panelBox?panelBox.x+panelBox.w-panelBox.h*.18+room:limit.right*z+room,centre=found.side?false:panelBox?Math.abs(mid-room-panelBox.x-panelBox.w/2)<panelBox.w*.08:limit.middle;
  const space=centre?2*Math.min(mid-lo,hi-mid):(next?L.box.w*2:hi-start),k=Math.min(1,Math.max(L.box.w,space)/wide),sx=L.sx*k*snug,sy=L.sy*k,left=centre?mid-wide*k/2:start,base=L.base-(1-k)*L.box.h/2,at=part?left+(was[0]-L.box.x)*k:left;
  const still=part&&Math.abs(more)<.5&&k===1;erased.push(still?{...L.box,x:was[0],w:room0}:L.box);
  extraLeft=Math.ceil(Math.max(extraLeft,(room-left)/z+pad));extraRight=Math.ceil(Math.max(extraRight,(left+wide*k-room)/z-w+pad));
  if(next)push=wide*k-L.box.w;
  if(part&&!still)jobs.push((g,letters)=>{
   const m=L.box.h*.12,y=L.box.y+L.box.h/2;
   for(const [x0,x1,to] of [head?[L.box.x-m,(L.words![head-1][1]+was[0])/2,left-m*k]:[],tail?[(was[1]+L.words![a.length-tail][0])/2,L.box.x+L.box.w+m,at+(room0+more+(L.words![a.length-tail][0]-was[1])/2)*k]:[]])if(x0!==undefined){
    g.save();g.translate(to,y);g.scale(k,k);g.translate(-x0,-y);g.beginPath();g.rect(x0,L.box.y-m,x1-x0,L.box.h+m*2);g.clip();const q=down.inverse();g.transform(q.a,q.b,q.c,q.d,q.e,q.f);g.drawImage(letters,0,0);g.restore();
   }
  });
  const skip=part?[...b.slice(0,head).join(' ')].length+(head?1:0):0,from=inherit(old,text).slice(skip),chars=[...fresh];
  jobs.push(g=>{
   g.save();g.transform(sx,0,0,sy,at-n.box.x*sx,base);g.font=font(L.face,100);g.lineJoin='miter';g.miterLimit=3;
   const paint=(ink:Ink)=>{if(typeof ink.fill==='string')return ink.fill;const v=g.createLinearGradient(0,n.box.y,0,n.box.y+n.box.h);ink.fill.forEach((c,j)=>v.addColorStop((j+.5)/5,css(c)));return v;};
   chars.forEach((c,j)=>{if(!c.trim())return;g.fillStyle=g.strokeStyle=paint(L.chars[from[j]].ink);g.fillText(c,n.x[j],0);const by=Math.min(L.bold,gapOf(L.face,c)*.5);if(by>.5){g.lineWidth=by;g.strokeText(c,n.x[j],0);}});
   g.restore();
  });
 });
 if(!erased.length)return {canvas:layer,dx:0,dy:0,score:1};
 // 바뀌지 않은 줄·아이콘·색판은 원래 픽셀 그대로 두고, 바뀐 글자 자리만 지운다.
 const wipe=board(w,h);wipe.setTransform(down);wipe.fillStyle='#000';for(const b of erased){const m=Math.max(3,b.h*.06);wipe.fillRect(b.x-m,b.y-m,b.w+m*2,b.h+m*2);}const zone=alphaOf(wipe);
 // 글자 둘레가 정말 색판인지 본다. 획 가장자리의 옅은 색을 판으로 잘못 읽었으면 글자 자리를 통째로 비운다.
 const inks=lines.flatMap(r=>r.line.chars.map(c=>c.ink.fill)).flatMap(f=>typeof f==='string'?[(f.match(/\d+/g)??[]).map(Number)]:f),flat=new Uint8Array(w*h);let round=0,plate=0;
 if(panel){
  const tones=[...new Map(inks.map(c=>[c.join(),c])).values()];
  for(let i=0;i<flat.length;i++){if(shape[i]>200){const c=[d[i*4],d[i*4+1],d[i*4+2]],off=far(c,panel);if(off<60&&tones.every(t=>far(c,t)>off)||off<110&&tones.every(t=>far(c,t)>off*2))flat[i]=1;}if(zone[i]>128&&(flat[i]||shape[i]<60)){round++;plate+=flat[i];}}
 }
 const on=panel&&plate>round*.45?panel:undefined;
 // 옮겨 쓸 원래 낱말. 판 위의 글자는 판 색을 걷어 내고 획만 남긴다.
 const letters=board(w,h);{const v=new ImageData(new Uint8ClampedArray(d),w,h);if(on)for(let p=0;p<d.length;p+=4)v.data[p+3]=d[p+3]*Math.min(1,Math.max(0,far([d[p],d[p+1],d[p+2]],on)-25)/90);letters.putImageData(v,0,0);}
 // 판 안에 있던 획은 판 색으로 메우고, 판 밖으로 삐져나온 획은 지운다. 어두운 배경 위 어두운 글자는 투명하게 뚫려 있어 함께 메운다.
 const near=on?within(flat,w,h,Math.round(Math.max(...erased.map(b=>b.h))/z*1.2)):undefined;
 if(on){
  const out=d.slice(),even=median(Array.from(flat.keys()).filter(i=>flat[i]).map(i=>far([d[i*4],d[i*4+1],d[i*4+2]],on)))<14;
  // 획 가장자리의 섞인 색은 판으로 치지 않는다.
  const edge=new Uint8Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(!flat[y*w+x]&&shape[y*w+x]>60)for(let v=Math.max(0,y-2);v<=Math.min(h-1,y+2);v++)for(let u=Math.max(0,x-2);u<=Math.min(w-1,x+2);u++)edge[v*w+u]=1;
  for(let i=0;i<flat.length;i++)if(zone[i]>128&&edge[i])flat[i]=0;
  for(let y=0;y<h;y++){
   // 붓 자국처럼 색이 고르지 않은 판은 양옆의 판 색을 이어 메운다.
   const after=new Int32Array(w).fill(-1);for(let x=w-1,q=-1;x>=0;x--){if(flat[y*w+x])q=x;after[x]=q;}
   for(let x=0,q=-1;x<w;x++){
    const i=y*w+x,p=i*4;if(flat[i])q=x;if(zone[i]<=128||flat[i])continue;
    if(near![i]){const l=q,r=after[x],t=l<0?1:r<0?0:(x-l)/(r-l);for(let c=0;c<3;c++)out[p+c]=even||l<0&&r<0?on[c]:(l<0?0:d[(y*w+l)*4+c]*(1-t))+(r<0?0:d[(y*w+r)*4+c]*t);out[p+3]=255;}
    else out[p+3]=0;
   }
  }
  d.set(out);
 }else{
  // 글자 뒤로 지나가는 다른 스티커의 끝은 남기고, 글자와 그에 붙은 획은 모두 지운다.
  const keep=new Uint8Array(w*h),seen=new Uint8Array(w*h);let area=0;for(const v of zone)if(v>128)area++;
  for(let s=0;s<flat.length;s++)if(flat[s]&&!seen[s]){const q=[s];seen[s]=1;let rim=0;for(let m=0;m<q.length;m++){const i=q[m],x=i%w;for(const j of [x?i-1:-1,x<w-1?i+1:-1,i-w,i+w]){if(j<0||j>=flat.length||!flat[j]){rim++;continue;}if(!seen[j]){seen[j]=1;q.push(j);}}}if(found.score>.6&&q.length>area*.008&&q.length>rim*2.5)for(const i of q)keep[i]=1;}
  const q:number[]=[],gone=new Uint8Array(w*h);for(let i=0;i<zone.length;i++)if(zone[i]>128&&shape[i]>8&&!keep[i]){gone[i]=1;q.push(i);}
  for(let m=0;m<q.length;m++){const i=q[m],x=i%w;for(const j of [x?i-1:-1,x<w-1?i+1:-1,i-w,i+w])if(j>=0&&j<gone.length&&!gone[j]&&!keep[j]&&shape[j]>8){gone[j]=1;q.push(j);}}
  for(const i of q)d[i*4+3]=0;
 }
 orig.putImageData(pic,0,0);
 const out=board(w+extraLeft+extraRight,h+pad*2);out.imageSmoothingQuality='high';out.drawImage(orig.canvas,extraLeft,pad);
 const view=new DOMMatrix().translate(extraLeft,pad).multiply(down);
 for(const job of jobs){out.setTransform(view);job(out,letters.canvas);}
 // 빈 여백까지 층의 크기로 치면 화면 밖으로 나간 것으로 보여 자리가 밀린다.
 const ink=bounds(alphaOf(out),out.canvas.width,out.canvas.height);if(!ink)return;const cut=board(ink.w+4,ink.h+4);cut.drawImage(out.canvas,2-ink.x,2-ink.y);
 return {canvas:cut.canvas,dx:ink.x-2-extraLeft,dy:ink.y-2-pad,score:found.score};
}
