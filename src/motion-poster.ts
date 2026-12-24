// 완성 광고(포스터)를 글자 층과 사진으로 나누고, 움직이는 영상 위에 글자를 차례로 올린다.
// 글자 모양은 완성 광고의 픽셀을 그대로 쓰므로 영상에서도 디자인과 맞춤법이 달라지지 않는다.
export const posterRoles=['eyebrow','headline','sub','benefit','price','badge','cta'] as const;
export type PosterRole=typeof posterRoles[number];
export type PosterBox={x:number;y:number;w:number;h:number};
/** 좌표는 0~1. 같은 역할이 여럿이면 화면에 나올 순서대로 둔다. */
export type PosterBlock={role:PosterRole}&PosterBox;
export type PosterLayer={role:PosterRole;index:number;/** blocks 의 몇 번째인지. 로고에는 없다. */block?:number;canvas:HTMLCanvasElement}&PosterBox;
export const posterSeconds=8;

const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const ease=(n:number)=>1-Math.pow(1-clamp(n),3);
const smooth=(n:number)=>{n=clamp(n);return n*n*(3-2*n);};

/** 글자를 걷어 낸 사진은 밝기가 조금 달라질 수 있다. 글자가 없는 곳의 차이를 넓게 번지게 해 사진 쪽을 맞춰, 글자 둘레에 네모 자국이 남지 않게 한다. */
export function matchGround(poster:Uint8ClampedArray,plate:Uint8ClampedArray,width:number,height:number){
 const cell=Math.max(1,Math.round(Math.min(width,height)/60)),w=Math.ceil(width/cell),h=Math.ceil(height/cell),n=w*h;
 const small=[0,1,2].map(()=>new Float32Array(n)),count=new Float32Array(n);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=Math.floor(y/cell)*w+Math.floor(x/cell),p=(y*width+x)*4;count[i]++;for(let c=0;c<3;c++)small[c][i]+=poster[p+c]-plate[p+c];}
 for(let c=0;c<3;c++)for(let i=0;i<n;i++)small[c][i]/=count[i];
 // 시작값은 테두리의 가운데 값. 글자가 테두리에 조금 걸려도 흔들리지 않는다.
 const rim:number[]=[];for(let i=0;i<n;i++){const x=i%w,y=Math.floor(i/w);if(x<2||y<2||x>=w-2||y>=h-2)rim.push(i);}
 const shift=small.map(d=>{const v=rim.map(i=>d[i]).sort((a,b)=>a-b);return new Float32Array(n).fill(v[v.length>>1]??0);});
 for(const reach of [Math.ceil(Math.max(w,h)/3),Math.ceil(Math.min(w,h)/3),Math.max(3,Math.ceil(Math.min(w,h)/6))]){
  const clear=new Float32Array(n);
  for(let i=0;i<n;i++)clear[i]=Math.max(...[0,1,2].map(c=>Math.abs(small[c][i]-shift[c][i])))<22?1:.0001;
  const spread=(v:Float32Array)=>{for(const [step,line,lines,jump] of [[1,w,h,w],[w,h,w,1]]){const out=new Float32Array(n);for(let k=0;k<lines;k++){let sum=0;for(let i=-reach;i<line+reach;i++){if(i+reach<line)sum+=v[k*jump+(i+reach)*step];if(i-reach-1>=0)sum-=v[k*jump+(i-reach-1)*step];if(i>=0&&i<line)out[k*jump+i*step]=sum;}}v.set(out);}return v;};
  const weight=spread(clear.slice());
  for(let c=0;c<3;c++){const v=spread(small[c].map((d,i)=>d*clear[i]));for(let i=0;i<n;i++)if(weight[i]>=1)shift[c][i]=v[i]/weight[i];}// 가까이에 배경이 없는 넓은 색판 안쪽은 앞에서 넓게 구한 값을 둔다.
 }
 const at=(v:Float32Array,x:number,y:number)=>{
  x=Math.max(0,Math.min(w-1,x));y=Math.max(0,Math.min(h-1,y));const i=Math.floor(x),j=Math.floor(y),r=Math.min(w-1,i+1),b=Math.min(h-1,j+1),f=x-i,g=y-j;
  return (v[j*w+i]*(1-f)+v[j*w+r]*f)*(1-g)+(v[b*w+i]*(1-f)+v[b*w+r]*f)*g;
 };
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const p=(y*width+x)*4,u=(x+.5)/cell-.5,v=(y+.5)/cell-.5;for(let c=0;c<3;c++)plate[p+c]+=at(shift[c],u,v);}
}

/** 글자 한 덩어리의 투명도. 배경과 색이 다른 만큼 불투명하고, 버튼·배지는 안쪽까지 채운다. */
export function inkAlpha(poster:Uint8ClampedArray,plate:Uint8ClampedArray,width:number,height:number,fill:boolean){
 const raw=new Float32Array(width*height);
 for(let i=0,p=0;i<raw.length;i++,p+=4){
  const d=Math.max(Math.abs(poster[p]-plate[p]),Math.abs(poster[p+1]-plate[p+1]),Math.abs(poster[p+2]-plate[p+2]));
  raw[i]=smooth((d-20)/44);
 }
 if(!fill)return raw;
 // 가로와 세로 양쪽에서 둘러싸인 곳만 채운다. 둥근 모서리 바깥은 그대로 둔다.
 const left=new Int32Array(height).fill(width),right=new Int32Array(height).fill(-1),top=new Int32Array(width).fill(height),bottom=new Int32Array(width).fill(-1);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(raw[y*width+x]>.6){left[y]=Math.min(left[y],x);right[y]=Math.max(right[y],x);top[x]=Math.min(top[x],y);bottom[x]=Math.max(bottom[x],y);}
 for(let y=0;y<height;y++)for(let x=left[y];x<=right[y];x++)if(y>=top[x]&&y<=bottom[x])raw[y*width+x]=1;
 return raw;
}
const pixels=(image:CanvasImageSource,width:number,height:number)=>{
 const c=document.createElement('canvas');c.width=width;c.height=height;
 const g=c.getContext('2d',{willReadFrequently:true});if(!g)throw Error('SHORTFORM_CANVAS');
 g.imageSmoothingQuality='high';g.drawImage(image,0,0,width,height);return g;
};
const away=(r:number[],x:number,y:number)=>Math.max(r[0]-x,x-r[2],0)+Math.max(r[1]-y,y-r[3],0);
export function splitPoster(poster:HTMLImageElement,plate:HTMLImageElement,blocks:PosterBlock[]):PosterLayer[]{
 const W=poster.naturalWidth,H=poster.naturalHeight,a=pixels(poster,W,H),b=pixels(plate,W,H),count=new Map<PosterRole,number>();
 // 이웃한 글자가 두 층에 겹쳐 들어가지 않게, 겹친 곳은 먼저 나온 층만 가진다.
 const taken=new Uint8Array(W*H);
 const grown=blocks.map(q=>{const px=q.role==='headline'?.02:.014,py=q.role==='headline'?.008:.006;const x=Math.max(0,Math.floor((q.x-px)*W)),y=Math.max(0,Math.floor((q.y-py)*H));return {q,x,y,w:Math.min(W,Math.ceil((q.x+q.w+px)*W))-x,h:Math.min(H,Math.ceil((q.y+q.h+py)*H))-y};});
 const inner=grown.map(({q})=>[q.x*W,q.y*H,(q.x+q.w)*W,(q.y+q.h)*H]);
 return grown.flatMap(({q,x,y,w,h},at)=>{
  const index=count.get(q.role)??0;count.set(q.role,index+1);
  if(w<4||h<4)return [];
  const ink=a.getImageData(x,y,w,h),ground=b.getImageData(x,y,w,h);matchGround(ink.data,ground.data,w,h);
  const alpha=inkAlpha(ink.data,ground.data,w,h,q.role==='cta'||q.role==='badge');
  let seen=0;
  for(let i=0,p=0;i<alpha.length;i++,p+=4){
   const px=x+i%w,py=y+Math.floor(i/w),k=py*W+px;
   // 자기 상자 밖의 획은 가장 가까운 글자의 것이다. 한 줄만 고쳤을 때 옆줄에 옛 글자 조각이 남지 않는다.
   const own=away(inner[at],px,py),other=own>0&&inner.some((r,j)=>j!==at&&away(r,px,py)<own);
   const v=taken[k]||other?0:alpha[i];
   if(v>.02){taken[k]=1;seen++;for(let c=0;c<3;c++)ink.data[p+c]=(ink.data[p+c]-(1-v)*ground.data[p+c])/v;}
   ink.data[p+3]=Math.round(v*255);
  }
  if(seen<20)return [];
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;canvas.getContext('2d')!.putImageData(ink,0,0);
  return [{role:q.role,index,block:at,canvas,x:x/W,y:y/H,w:w/W,h:h/H}];
 });
}

/** 층이 나타나는 시각(초). 헤드카피는 첫 화면부터 있어 넘기던 손을 멈추게 하고, 마지막 2초는 완성 광고 그대로 멈춘다. */
export function posterStart(role:PosterRole,index:number,benefits:number){
 switch(role){
  case 'headline':return -1;// 목록의 대표 화면이 되는 첫 장면부터 다 보인다.
  case 'eyebrow':return -.5;
  case 'sub':return .95;
  case 'benefit':return 2.3+index*Math.min(.75,2.1/Math.max(1,benefits));
  case 'price':return 4.75;
  case 'badge':return 5.2;
  case 'cta':return 5.35;
 }
}
export function drawPoster(c:CanvasRenderingContext2D,scene:CanvasImageSource,sceneWidth:number,sceneHeight:number,layers:PosterLayer[],t:number,over?:{image:CanvasImageSource;width:number;height:number;alpha:number}){
 const W=c.canvas.width,H=c.canvas.height,k=Math.max(W/sceneWidth,H/sceneHeight),benefits=layers.filter(l=>l.role==='benefit').length;
 c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.imageSmoothingQuality='high';
 c.drawImage(scene,(W-sceneWidth*k)/2,(H-sceneHeight*k)/2,sceneWidth*k,sceneHeight*k);
 if(over){const z=Math.max(W/over.width,H/over.height);c.globalAlpha=over.alpha;c.drawImage(over.image,(W-over.width*z)/2,(H-over.height*z)/2,over.width*z,over.height*z);c.globalAlpha=1;}
 for(const l of layers){
  const age=t-posterStart(l.role,l.index,benefits);if(age<=0)continue;
  const x=l.x*W,y=l.y*H,w=l.w*W,h=l.h*H;let v=clamp(age/.28),dx=0,dy=0,zoom=1;
  if(l.role==='headline')zoom=1+.05*Math.sin(clamp((t-.1-l.index*.28)/.5)*Math.PI);
  else if(l.role==='benefit')dx=-W*.035*(1-ease(age/.4));
  else if(l.role==='price')zoom=1+.32*(1-ease(age/.34));
  else if(l.role==='badge')zoom=.6+.4*ease(age/.3)+.08*Math.sin(clamp(age/.4)*Math.PI);
  else if(l.role==='cta'){dy=H*.02*(1-ease(age/.4));if(t>6.1&&t<7.6)zoom=1+.045*Math.max(0,Math.sin((t-6.1)*Math.PI*2/.75));}
  else dy=H*.012*(1-ease(age/.4));
  c.save();c.globalAlpha=v;
  // 제목은 왼쪽 아래, 그 밖은 자기 가운데를 기준으로 커진다.
  const ox=l.role==='headline'?x:x+w/2,oy=y+h/2;c.translate(ox+dx,oy+dy);c.scale(zoom,zoom);c.translate(-ox,-oy);
  c.drawImage(l.canvas,x,y,w,h);c.restore();
 }
 c.globalAlpha=1;
}

/** 로고는 AI가 다시 그리지 않고, 비워 둔 왼쪽 위 자리에 원본을 얹는다. */
export function logoLayer(logo:HTMLImageElement,width:number,height:number):PosterLayer{
 const pad=height*.006,k=Math.min(width*.42/logo.naturalWidth,height*.034/logo.naturalHeight),w=logo.naturalWidth*k,h=logo.naturalHeight*k;
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(w+pad*2);canvas.height=Math.ceil(h+pad*2);
 const c=canvas.getContext('2d')!;c.fillStyle='#fff';c.beginPath();c.roundRect(0,0,canvas.width,canvas.height,pad);c.fill();c.imageSmoothingQuality='high';c.drawImage(logo,pad,pad,w,h);
 return {role:'eyebrow',index:0,canvas,x:.07,y:.072,w:canvas.width/width,h:canvas.height/height};
}
/** 영상 속 물체가 글자 자리로 들어왔는지 본다. 글자를 걷어 낸 사진과 달라진 넓이로 잰다. */
export function crowded(frame:CanvasImageSource,plate:CanvasImageSource,layers:PosterLayer[]){
 const W=180,H=320,a=pixels(frame,W,H).getImageData(0,0,W,H).data,b=pixels(plate,W,H).getImageData(0,0,W,H).data;
 return layers.some(l=>{
  const x0=Math.floor(l.x*W),y0=Math.floor(l.y*H),x1=Math.min(W,Math.ceil((l.x+l.w)*W)),y1=Math.min(H,Math.ceil((l.y+l.h)*H));let moved=0,all=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const p=(y*W+x)*4;all++;if(Math.abs(a[p]-b[p])+Math.abs(a[p+1]-b[p+1])+Math.abs(a[p+2]-b[p+2])>120)moved++;}
  return all>0&&moved/all>.14;
 });
}
