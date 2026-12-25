// 완성 광고(포스터)를 글자 층과 사진으로 나누고, 움직이는 영상 위에 글자를 차례로 올린다.
// 글자 모양은 완성 광고의 픽셀을 그대로 쓰므로 영상에서도 디자인과 맞춤법이 달라지지 않는다.
export const posterRoles=['eyebrow','headline','sub','benefit','price','badge','cta'] as const;
export type PosterRole=typeof posterRoles[number];
export type PosterBox={x:number;y:number;w:number;h:number};
/** 좌표는 0~1. 같은 역할이 여럿이면 화면에 나올 순서대로 둔다. */
export type PosterBlock={role:PosterRole;/** 완성된 이미지에서 읽은 글자. 모션 광고는 문구(copy)를 따로 갖고 있어 비어 있다. */text?:string}&PosterBox;
export type PosterLayer={role:PosterRole;index:number;/** blocks 의 몇 번째인지. 로고에는 없다. */block?:number;/** 제목과 맞물린 글자는 제목과 함께 처음부터 보인다. 따로 나오면 겹친 획이 잘려 보인다. */early?:boolean;/** 자기 색판이 있어 뒤 배경이 움직여도 읽힌다. */solid?:boolean;/** 이 글자를 지울 때 덮는 배경 조각. */ground?:HTMLCanvasElement;canvas:HTMLCanvasElement}&PosterBox;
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
/** 가격판처럼 색 위에 쓴 글자는 뒤 배경과 색이 비슷해도 비치지 않게, 사방이 막힌 안쪽을 채운다. */
function fillInside(alpha:Float32Array,w:number,h:number){
 const open=new Uint8Array(w*h),queue:number[]=[],visit=(i:number)=>{if(!open[i]&&alpha[i]<=.6){open[i]=1;queue.push(i);}};
 for(let x=0;x<w;x++){visit(x);visit((h-1)*w+x);}for(let y=0;y<h;y++){visit(y*w);visit(y*w+w-1);}
 while(queue.length){const i=queue.pop()!,x=i%w;if(x)visit(i-1);if(x<w-1)visit(i+1);if(i>=w)visit(i-w);if(i<w*(h-1))visit(i+w);}
 for(let i=0;i<alpha.length;i++)if(!open[i])alpha[i]=1;
}
/** 한 가지 색으로 칠한 판 위의 글자는 원본만 보고 판을 찾는다. 글자를 뺀 사진에 없던 물건이 그려져도 판이 비치거나 옆에 조각이 남지 않는다. */
function solidPanel(poster:Uint8ClampedArray,ground:Uint8ClampedArray,alpha:Float32Array,w:number,h:number,/** 자기 상자: 왼쪽, 위, 오른쪽, 아래 */box:number[]){
 const x0=Math.max(0,Math.floor(box[0])),y0=Math.max(0,Math.floor(box[1])),x1=Math.min(w,Math.ceil(box[2])),y1=Math.min(h,Math.ceil(box[3])),bins=new Map<number,number[]>();
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const p=(y*w+x)*4,k=(poster[p]>>4)<<8|(poster[p+1]>>4)<<4|poster[p+2]>>4,v=bins.get(k)??[0,0,0,0];v[0]++;for(let c=0;c<3;c++)v[c+1]+=poster[p+c];bins.set(k,v);}
 const top=[...bins.values()].sort((a,b)=>b[0]-a[0])[0];if(!top||top[0]<.25*(x1-x0)*(y1-y0))return false;
 const color=[1,2,3].map(c=>top[c]/top[0]),same=(i:number)=>[0,1,2].every(c=>Math.abs(poster[i*4+c]-color[c])<12);
 // 상자 안에서 이어진 같은 색만 판이다. 바깥 테두리까지 이어지면 판이 아니라 배경이다.
 const seen=new Uint8Array(w*h);let part:number[]=[];
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const s=y*w+x;if(seen[s]||!same(s))continue;const q=[s];seen[s]=1;for(let n=0;n<q.length;n++){const i=q[n],u=i%w;for(const j of [u?i-1:-1,u<w-1?i+1:-1,i-w,i+w])if(j>=0&&j<seen.length&&!seen[j]&&same(j)){seen[j]=1;q.push(j);}}if(q.length>part.length)part=q;}
 let l=w,t=h,r=-1,b=-1;for(const i of part){const x=i%w,y=Math.floor(i/w);l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
 if(l<=0||t<=0||r>=w-1||b>=h-1||r-l<.85*(x1-x0)||b-t<.85*(y1-y0))return false;
 const panel=new Float32Array(w*h);for(const i of part)panel[i]=1;
 fillInside(panel,w,h);
 // 붓 자국처럼 가장자리가 패인 모양은 글자가 바깥과 이어질 수 있어 판으로 보지 않는다.
 const hull=(rows:boolean)=>{let n=0;for(let a=0;a<(rows?h:w);a++){let first=-1,last=-1;for(let c=0;c<(rows?w:h);c++)if(panel[rows?a*w+c:c*w+a]===1){if(first<0)first=c;last=c;}if(first>=0)n+=last-first+1;}return n;};
 const filled=panel.reduce((n,v)=>n+v,0);if(filled<.97*Math.max(hull(true),hull(false)))return false;
 // 사진 압축 때문에 톱니처럼 들쭉날쭉한 가장자리를 둘레의 평균으로 고르고, 한두 점 너비로 부드럽게 마무리한다.
 const reach=Math.max(2,Math.min(5,Math.round((b-t)*.05))),soft=(v:Float32Array,step:number,line:number,lines:number,jump:number)=>{
  const out=new Float32Array(v.length);for(let k=0;k<lines;k++){let sum=0;const at=(n:number)=>n<0||n>=line?0:v[k*jump+n*step];for(let n=-reach;n<reach;n++)sum+=at(n);for(let n=0;n<line;n++){sum+=at(n+reach);out[k*jump+n*step]=sum/(reach*2+1);sum-=at(n-reach);}}return out;
 };
 const round=soft(soft(panel,1,w,h,w),w,h,w,1);
 for(let i=0,p=0;i<panel.length;i++,p+=4){
  const v=Math.max(0,Math.min(1,(round[i]-.5)*reach*1.4+.5));alpha[i]=v;
  // 가장자리에는 배경이 섞인 색 대신 판의 색을 쓴다.
  if(v>0&&(v<1||panel[i]!==1))for(let c=0;c<3;c++)poster[p+c]=v*color[c]+(1-v)*ground[p+c];
 }
 return true;
}
/** 도형에 딸려 온 배경 조각을 지운다. 잘라 낸 테두리에 닿은 곳에서 시작해 비슷한 색으로만 번지고(그림자를 타고 도형 색으로 넘어가지 않게 시작한 색과도 견준다), 도형을 먹을 만큼 넓으면 그대로 둔다. */
function trimScraps(poster:Uint8ClampedArray,alpha:Float32Array,w:number,h:number,/** 사진 가장자리와 겹친 쪽은 도형이 화면 밖으로 이어진 것일 수 있어 건너뛴다. */open:{left:boolean;top:boolean;right:boolean;bottom:boolean}){
 const seen=new Uint8Array(w*h),from=new Int32Array(w*h),q:number[]=[],start=(i:number)=>{if(!seen[i]&&alpha[i]>.02){seen[i]=1;from[i]=i;q.push(i);}};
 for(let x=0;x<w;x++){if(open.top)start(x);if(open.bottom)start((h-1)*w+x);}for(let y=0;y<h;y++){if(open.left)start(y*w);if(open.right)start(y*w+w-1);}
 for(let n=0;n<q.length;n++){const i=q[n],x=i%w;for(const j of [x?i-1:-1,x<w-1?i+1:-1,i-w,i+w])if(j>=0&&j<seen.length&&!seen[j]&&alpha[j]>.02&&[0,1,2].every(c=>Math.abs(poster[i*4+c]-poster[j*4+c])<14&&Math.abs(poster[from[i]*4+c]-poster[j*4+c])<60)){seen[j]=1;from[j]=from[i];q.push(j);}}
 if(q.length<.12*w*h)for(const i of q)alpha[i]=0;
}
const pixels=(image:CanvasImageSource,width:number,height:number)=>{
 const c=document.createElement('canvas');c.width=width;c.height=height;
 const g=c.getContext('2d',{willReadFrequently:true});if(!g)throw Error('SHORTFORM_CANVAS');
 g.imageSmoothingQuality='high';g.drawImage(image,0,0,width,height);return g;
};
/** 글자가 있던 자리만 배경으로 덮는 조각. 옅은 테두리와 그림자가 남지 않게 조금 넓히고, 옆 글자의 몫은 비워 둔다. */
function groundPatch(poster:ImageData,ground:ImageData,alpha:Float32Array,others:(x:number,y:number)=>boolean,x0:number,y0:number){
 const {width:w,height:h}=ground,r=Math.max(2,Math.round(w*.006)),mask=new Uint8Array(w*h);
 const row=new Uint8Array(w*h);
 for(let y=0;y<h;y++){let last=-1e9;for(let x=0;x<w;x++){if(alpha[y*w+x]>.02)last=x;if(x-last<=r)row[y*w+x]=1;}last=1e9;for(let x=w-1;x>=0;x--){if(alpha[y*w+x]>.02)last=x;if(last-x<=r)row[y*w+x]=1;}}
 for(let x=0;x<w;x++){let last=-1e9;for(let y=0;y<h;y++){if(row[y*w+x])last=y;if(y-last<=r)mask[y*w+x]=1;}last=1e9;for(let y=h-1;y>=0;y--){if(row[y*w+x])last=y;if(last-y<=r)mask[y*w+x]=1;}}
 const out=new ImageData(new Uint8ClampedArray(ground.data),w,h);
 // 밝기 차이는 글자가 없는 자리에서만 잰다. 가는 글자의 색이 배경에 배어 자국으로 남지 않게 한다.
 const cell=Math.max(2,Math.round(Math.min(w,h)/24)),cw=Math.ceil(w/cell),ch=Math.ceil(h/cell),sum=[0,1,2,3].map(()=>new Float32Array(cw*ch));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(mask[i])continue;const k=Math.floor(y/cell)*cw+Math.floor(x/cell);sum[3][k]++;for(let c=0;c<3;c++)sum[c][k]+=poster.data[i*4+c]-ground.data[i*4+c];}
 const near=(k:number)=>{const cx=k%cw,cy=Math.floor(k/cw),v=[0,0,0,0];for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){const j=y*cw+x;if(!sum[3][j])continue;const f=1/(1+(x-cx)**2+(y-cy)**2)**2;for(let c=0;c<4;c++)v[c]+=sum[c][j]*f;}return v[3]?v.slice(0,3).map(n=>n/v[3]):[0,0,0];};
 const shift=Array.from({length:cw*ch},(_,k)=>near(k)),at=(x:number,y:number)=>shift[Math.max(0,Math.min(ch-1,y))*cw+Math.max(0,Math.min(cw-1,x))];
 for(let i=0;i<mask.length;i++)if(mask[i]){const u=(i%w+.5)/cell-.5,v=(Math.floor(i/w)+.5)/cell-.5,x=Math.floor(u),y=Math.floor(v),f=u-x,g=v-y,q=[at(x,y),at(x+1,y),at(x,y+1),at(x+1,y+1)];for(let c=0;c<3;c++)out.data[i*4+c]+=(q[0][c]*(1-f)+q[1][c]*f)*(1-g)+(q[2][c]*(1-f)+q[3][c]*f)*g;}
 for(let i=0;i<mask.length;i++)out.data[i*4+3]=mask[i]&&!others(x0+i%w,y0+Math.floor(i/w))?255:0;
 const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d')!.putImageData(out,0,0);return c;
}
/** 붓 자국 위의 글자색이 뒤 사진과 비슷하면 획이 비친다. 불투명한 곳 사이에 낀 좁은 틈을 메운다. */
function closeGaps(alpha:Float32Array,w:number,h:number,reach:number){
 const solid=alpha.map(v=>v>.6?1:0);
 for(const [step,line,lines,jump] of [[1,w,h,w],[w,h,w,1]])for(let k=0;k<lines;k++){let last=-1;for(let n=0;n<line;n++)if(solid[k*jump+n*step]){if(last>=0&&n-last>1&&n-last<=reach)for(let m=last+1;m<n;m++)alpha[k*jump+m*step]=1;last=n;}}
}
/** 글자 밑에 자기 색판이나 붓 자국이 있는가. */
const backed=(alpha:Float32Array,w:number,h:number,box:number[])=>{const [l,t,r,b]=[Math.max(0,box[0]),Math.max(0,box[1]),Math.min(w,box[2]),Math.min(h,box[3])].map(Math.round);let n=0;for(let y=t;y<b;y++)for(let x=l;x<r;x++)if(alpha[y*w+x]>.9)n++;return n>.45*(r-l)*(b-t);};
/** 읽은 상자가 조금 어긋나면 옆 도형의 끝이 이 글자에 딸려 온다. 이어진 획이 대부분 한쪽 것이면 통째로 그쪽에 준다(1 내 것, 2 옆 것, 0 자리로 정함). */
function pieces(alpha:Float32Array,w:number,h:number,other:(i:number)=>boolean){
 const out=new Uint8Array(w*h);
 for(const q of islands(alpha,w,h)){const share=q.filter(other).length/q.length,mark=share===0||share===1?0:share<.35?1:share>.5?2:0;if(mark)for(const i of q)out[i]=mark;}
 return out;
}
/** 서로 이어진 획의 묶음. */
function* islands(alpha:Float32Array,w:number,h:number){
 const seen=new Uint8Array(w*h);
 for(let s=0;s<seen.length;s++){
  if(seen[s]||alpha[s]<=.3)continue;
  const q=[s];seen[s]=1;
  for(let n=0;n<q.length;n++){const i=q[n],x=i%w;for(const j of [x?i-1:-1,x<w-1?i+1:-1,i-w,i+w])if(j>=0&&j<seen.length&&!seen[j]&&alpha[j]>.3){seen[j]=1;q.push(j);}}
  yield q;
 }
}
const away=(r:number[],x:number,y:number)=>Math.max(r[0]-x,x-r[2],0)+Math.max(r[1]-y,y-r[3],0);
export function splitPoster(poster:HTMLImageElement,plate:HTMLImageElement,blocks:PosterBlock[],/** 원본 위에서 고칠 때만 배경 조각을 만든다. */cover=false):PosterLayer[]{
 const W=poster.naturalWidth,H=poster.naturalHeight,a=pixels(poster,W,H),b=pixels(plate,W,H),count=new Map<PosterRole,number>();
 // 이웃한 글자가 두 층에 겹쳐 들어가지 않게, 겹친 곳은 먼저 나온 층만 가진다.
 const taken=new Uint8Array(W*H),joined=new Set<number>();
 const grown=blocks.map(q=>{const px=q.role==='headline'?.02:.014,py=q.role==='headline'?.008:.006;const x=Math.max(0,Math.floor((q.x-px)*W)),y=Math.max(0,Math.floor((q.y-py)*H));return {q,x,y,w:Math.min(W,Math.ceil((q.x+q.w+px)*W))-x,h:Math.min(H,Math.ceil((q.y+q.h+py)*H))-y};});
 const inner=grown.map(({q})=>[q.x*W,q.y*H,(q.x+q.w)*W,(q.y+q.h)*H]);
 return grown.flatMap(({q,x,y,w,h},at)=>{
  const index=count.get(q.role)??0;count.set(q.role,index+1);
  if(w<4||h<4)return [];
  const ink=a.getImageData(x,y,w,h),ground=b.getImageData(x,y,w,h);matchGround(ink.data,ground.data,w,h);
  const alpha=inkAlpha(ink.data,ground.data,w,h,q.role==='cta'||q.role==='badge');
  const box=[inner[at][0]-x,inner[at][1]-y,inner[at][2]-x,inner[at][3]-y];
  if(q.text!==undefined&&!(!cover&&q.role!=='headline'&&solidPanel(ink.data,ground.data,alpha,w,h,box))){
   const own=!cover&&q.role!=='headline'&&backed(alpha,w,h,box);
   if(own)closeGaps(alpha,w,h,Math.max(4,Math.round(W*.012)));
   if(own||q.role==='price')fillInside(alpha,w,h);
  }
  if(q.text!==undefined&&!cover&&['price','badge','cta','benefit'].includes(q.role))trimScraps(ink.data,alpha,w,h,{left:x>0,top:y>0,right:x+w<W,bottom:y+h<H});
  const wipe=cover?groundPatch(ink,b.getImageData(x,y,w,h),alpha,(px,py)=>{const own=away(inner[at],px,py);return own>0&&inner.some((r,j)=>j!==at&&away(r,px,py)<own);},x,y):undefined;
  const whose=cover?undefined:pieces(alpha,w,h,i=>{const px=x+i%w,py=y+Math.floor(i/w),own=away(inner[at],px,py);return own>0&&inner.some((r,j)=>j!==at&&away(r,px,py)<own);});
  // 스티커 끝이 제목 상자 안까지 들어오면 제목 조각처럼 먼저 보인다. 떨어져 있으면 스티커에 주고, 제목과 붙어 있으면 자르지 않고 함께 나오게 한다.
  if(whose&&q.role==='headline'&&grown.some((g,j)=>j!==at&&g.q.role!=='headline'&&g.x<x+w&&x<g.x+g.w&&g.y<y+h&&y<g.y+g.h)){
   const m=Math.round(W*.15),X=Math.max(0,x-m),Y=Math.max(0,y-m),w2=Math.min(W,x+w+m)-X,h2=Math.min(H,y+h+m)-Y,wide=a.getImageData(X,Y,w2,h2),under=b.getImageData(X,Y,w2,h2);matchGround(wide.data,under.data,w2,h2);
   for(const piece of islands(inkAlpha(wide.data,under.data,w2,h2,false),w2,h2)){
    const theirs=new Map<number,number>();let mine=0,here=false;
    for(const i of piece){
     const px=X+i%w2,py=Y+Math.floor(i/w2);if(px>=x&&px<x+w&&py>=y&&py<y+h)here=true;
     const d=inner.map(r=>away(r,px,py)),least=Math.min(...d),close=d.flatMap((v,j)=>v===least?[j]:[]),title=close.some(j=>grown[j].q.role==='headline');
     if(title&&close.every(j=>grown[j].q.role==='headline'))mine++;else if(!title)theirs.set(close[0],(theirs.get(close[0])??0)+1);
    }
    const [owner,size]=[...theirs].sort((p,r)=>r[1]-p[1])[0]??[-1,0];if(!here||size<piece.length*.3)continue;
    if(mine>piece.length*.02)joined.add(owner);
    else for(const i of piece){const px=X+i%w2-x,py=Y+Math.floor(i/w2)-y;if(px>=0&&px<w&&py>=0&&py<h)whose[py*w+px]=2;}
   }
  }
  let seen=0,full=0;
  for(let i=0,p=0;i<alpha.length;i++,p+=4){
   const px=x+i%w,py=y+Math.floor(i/w),k=py*W+px;
   // 자기 상자 밖의 획은 가장 가까운 글자의 것이다. 한 줄만 고쳤을 때 옆줄에 옛 글자 조각이 남지 않는다.
   const own=away(inner[at],px,py),other=own>0&&inner.some((r,j)=>j!==at&&away(r,px,py)<own);
   const v=taken[k]||(whose?.[i]?whose[i]===2:other)?0:alpha[i];
   if(v>.9)full++;if(v>.02){taken[k]=1;seen++;for(let c=0;c<3;c++)ink.data[p+c]=(ink.data[p+c]-(1-v)*ground.data[p+c])/v;}
   ink.data[p+3]=Math.round(v*255);
  }
  if(seen<20)return [];
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;canvas.getContext('2d')!.putImageData(ink,0,0);
  const early=q.role!=='headline'&&(joined.has(at)||blocks.some(b=>b.role==='headline'&&Math.max(0,Math.min(q.x+q.w,b.x+b.w)-Math.max(q.x,b.x))*Math.max(0,Math.min(q.y+q.h,b.y+b.h)-Math.max(q.y,b.y))>.06*q.w*q.h));
  return [{role:q.role,index,block:at,...(early?{early}:{}),...(q.text!==undefined&&!cover&&q.role!=='headline'&&full>.45*w*h?{solid:true}:{}),...(wipe?{ground:wipe}:{}),canvas,x:x/W,y:y/H,w:w/W,h:h/H}];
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
 // 제목과 붙은 글자가 있으면 제목만 커질 때 글자가 둘로 갈라져 보인다. 그때는 제목을 그대로 둔다.
 const steady=layers.some(l=>l.early);
 for(const l of layers){
  const age=t-(l.early?-1:posterStart(l.role,l.index,benefits));if(age<=0)continue;
  const x=l.x*W,y=l.y*H,w=l.w*W,h=l.h*H;let v=clamp(age/.28),dx=0,dy=0,zoom=1;
  if(l.role==='headline')zoom=steady?1:1+.05*Math.sin(clamp((t-.1-l.index*.28)/.5)*Math.PI);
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
const size=(i:CanvasImageSource)=>i instanceof HTMLImageElement?{w:i.naturalWidth,h:i.naturalHeight}:i instanceof HTMLVideoElement?{w:i.videoWidth,h:i.videoHeight}:{w:Number((i as HTMLCanvasElement).width),h:Number((i as HTMLCanvasElement).height)};
/** 영상은 늘 9:16이라, 4:5 광고에서는 화면에 쓰는 가운데만 잘라 비교한다. */
function covered(image:CanvasImageSource,W:number,H:number){
 const {w,h}=size(image),k=Math.max(W/w,H/h),c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true})!;
 g.imageSmoothingQuality='high';g.drawImage(image,(W-w*k)/2,(H-h*k)/2,w*k,h*k);return g;
}
/** 영상 속 물체가 글자 자리로 들어와 글자가 읽히지 않게 됐는지 본다. 연기나 빛이 지나가도 글자색과 뚜렷이 다르면 영상을 계속 보여 준다. */
export function crowded(frame:CanvasImageSource,plate:CanvasImageSource,layers:PosterLayer[]){
 const W=270,H=Math.round(W*size(plate).h/size(plate).w),a=covered(frame,W,H).getImageData(0,0,W,H).data,b=covered(plate,W,H).getImageData(0,0,W,H).data;
 return layers.some(l=>{
  if(l.solid)return false;// 자기 색판이 있는 글자는 뒤에서 무엇이 움직여도 읽힌다.
  const x0=Math.max(0,Math.floor(l.x*W)),y0=Math.max(0,Math.floor(l.y*H)),w=Math.min(W,Math.ceil((l.x+l.w)*W))-x0,h=Math.min(H,Math.ceil((l.y+l.h)*H))-y0;if(w<1||h<1)return false;
  const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true})!;g.imageSmoothingQuality='high';g.drawImage(l.canvas,l.x*W-x0,l.y*H-y0,l.w*W,l.h*H);
  const ink=g.getImageData(0,0,w,h).data;let lost=0,all=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const q=(y*w+x)*4;if(ink[q+3]<110)continue;all++;
   const p=((y0+y)*W+x0+x)*4,moved=Math.abs(a[p]-b[p])+Math.abs(a[p+1]-b[p+1])+Math.abs(a[p+2]-b[p+2]),apart=(v:Uint8ClampedArray)=>Math.abs((ink[q]-v[p])*.299+(ink[q+1]-v[p+1])*.587+(ink[q+2]-v[p+2])*.114);
   if(moved>60&&apart(a)<55&&apart(a)<apart(b)-20)lost++;
  }
  return all>0&&lost/all>.12;
 });
}
