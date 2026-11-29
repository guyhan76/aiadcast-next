// Coordinates describe visible projected physical spans, never inferred metric geometry.
const isPoint=p=>Array.isArray(p)&&p.length===2&&p.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1);
const isBox=b=>Array.isArray(b)&&b.length===4&&b.every(v=>typeof v==='number'&&Number.isFinite(v))&&b[0]>=0&&b[1]>=0&&b[2]>.01&&b[3]>.01&&b[0]+b[2]<=1+1e-9&&b[1]+b[3]<=1+1e-9;
const keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
export function pointInOutline(p,outline,tolerance=0){
 const signs=outline.map((a,i)=>{const b=outline[(i+1)%outline.length];return cross(a,b,p)/Math.max(1e-8,Math.hypot(b[0]-a[0],b[1]-a[1]));});
 return signs.every(s=>s>=-tolerance)||signs.every(s=>s<=tolerance);
}
const pointDistance=(p,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/Math.max(1e-12,dx*dx+dy*dy)));return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);};
const outlineDistance=(p,outline)=>Math.min(...outline.map((a,i)=>pointDistance(p,a,outline[(i+1)%outline.length])));
export function validLandmarks(raw,axes){
 if(!Array.isArray(axes)||axes.length<2||axes.length>3||new Set(axes).size!==axes.length||axes.some(a=>!['width','depth','height'].includes(a)))return false;
 if(!keys(raw,['located','clean','outline','edges','protectedText','inset'])||typeof raw.located!=='boolean'||typeof raw.clean!=='boolean'||!Array.isArray(raw.outline)||!Array.isArray(raw.edges)||!Array.isArray(raw.protectedText)||raw.protectedText.length>24||!raw.protectedText.every(isBox)||raw.inset!==null&&!isBox(raw.inset))return false;
 if(!raw.located||!raw.clean)return raw.outline.length===0&&raw.edges.length===0;
 const o=raw.outline;if(o.length<3||o.length>12||!o.every(isPoint)||raw.edges.length!==axes.length)return false;
 if(o.some((p,i)=>Math.hypot(p[0]-o[(i+1)%o.length][0],p[1]-o[(i+1)%o.length][1])<.005))return false;
 const area=Math.abs(o.reduce((sum,p,i)=>sum+p[0]*o[(i+1)%o.length][1]-p[1]*o[(i+1)%o.length][0],0))/2;
 if(area<.012||area>.85)return false;
 // Require a convex silhouette, in cyclic order; reject self-crossing proposals.
 if(o.some((a,i)=>{const b=o[(i+1)%o.length];return !o.every(p=>cross(a,b,p)>=-1e-8)&&!o.every(p=>cross(a,b,p)<=1e-8);}))return false;
 if(raw.edges.some(edge=>!keys(edge,['axis','start','end'])||!isPoint(edge.start)||!isPoint(edge.end)))return false;
 const seen=new Set();
 for(const edge of raw.edges){
  if(!keys(edge,['axis','start','end'])||!axes.includes(edge.axis)||seen.has(edge.axis)||!isPoint(edge.start)||!isPoint(edge.end)||Math.hypot(edge.start[0]-edge.end[0],edge.start[1]-edge.end[1])<.035)return false;
  if([edge.start,edge.end].some(p=>!pointInOutline(p,o,.015)||outlineDistance(p,o)>.025))return false;
  // For height, a visible projected vertical must be predominantly vertical;
  // lateral dimensions are not assumed to be axis-aligned in perspective.
  if(edge.axis==='height'&&Math.abs(edge.end[1]-edge.start[1])<Math.abs(edge.end[0]-edge.start[0]))return false;
  if(raw.edges.some(other=>other!==edge&&((pointDistance(edge.start,other.start,other.end)<.003&&pointDistance(edge.end,other.start,other.end)<.003))))return false;
  seen.add(edge.axis);
 }
 return seen.size===axes.length;
}
export function projectedArrow(start,end,offset,width,height){
 if(!isPoint(start)||!isPoint(end)||![offset,width,height].every(Number.isFinite)||width<=0||height<=0||Math.abs(offset)>.25)throw Error('INVALID_PROJECTED_EDGE');
 const s=[start[0]*width,start[1]*height],e=[end[0]*width,end[1]*height],dx=e[0]-s[0],dy=e[1]-s[1],len=Math.hypot(dx,dy);
 if(len<Math.min(width,height)*.025)throw Error('MANUAL_SEGMENT_TOO_SHORT');
 const gap=offset*Math.min(width,height),n=[-dy/len,dx/len];
 return {start:s,end:e,a:[s[0]+n[0]*gap,s[1]+n[1]*gap],b:[e[0]+n[0]*gap,e[1]+n[1]*gap],gap:Math.abs(gap)};
}
const rectCorners=([x,y,w,h])=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const boxesOverlap=(a,b)=>a[0]<b[0]+b[2]&&a[0]+a[2]>b[0]&&a[1]<b[1]+b[3]&&a[1]+a[3]>b[1];
const insideBox=(p,b)=>p[0]>=b[0]&&p[0]<=b[0]+b[2]&&p[1]>=b[1]&&p[1]<=b[1]+b[3];
function segmentsMeet(a,b,c,d){
 const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
 if(Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0]))>Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0]))+1e-9||Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1]))>Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]))+1e-9)return false;
 return ab1*ab2<=1e-12&&cd1*cd2<=1e-12;
}
const lineBox=(a,b,r)=>insideBox(a,r)||insideBox(b,r)||rectCorners(r).some((c,i,all)=>segmentsMeet(a,b,c,all[(i+1)%all.length]));
const lineOutline=(a,b,o)=>pointInOutline(a,o)||pointInOutline(b,o)||o.some((c,i)=>segmentsMeet(a,b,c,o[(i+1)%o.length]));
const bounds=o=>{const xs=o.map(p=>p[0]),ys=o.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys);return [x,y,Math.max(...xs)-x,Math.max(...ys)-y];};
export function landmarkCrop(outline){const [x,y,w,h]=bounds(outline);return [x,y,w,h];}
export function safeInset(landmarks){
 if(!landmarks.inset)return false;return !boxesOverlap(landmarks.inset,bounds(landmarks.outline))&&!landmarks.protectedText.some(b=>boxesOverlap(b,landmarks.inset));
}
// Validate exact final pixel positions against proposed product contour and protected ad copy.
export function safeLandmarkPlan(landmarks,plan){
 const w=plan.width,h=plan.height,normal=p=>[p[0]/w,p[1]/h],box=r=>[r[0]/w,r[1]/h,r[2]/w,r[3]/h];
 let outline=landmarks.outline;
 if(plan.inset){
  if(!safeInset(landmarks)||!plan.crop)return false;
  const [cx,cy,cw,ch]=plan.crop,[ix,iy,iw,ih]=plan.inset;
  outline=outline.map(p=>[(ix+(p[0]-cx)*iw/cw)/w,(iy+(p[1]-cy)*ih/ch)/h]);
 }
 for(const edge of plan.planned){
  const a=normal(edge.a),b=normal(edge.b),s=normal(edge.start),e=normal(edge.end),label=box(edge.label);
  if(!isBox(label)||lineOutline(a,b,outline)||rectCorners(label).some(p=>pointInOutline(p,outline))||outline.some(p=>insideBox(p,label))||outline.some((p,i)=>lineBox(p,outline[(i+1)%outline.length],label)))return false;
  // Extension lines may touch their physical endpoint but not cut through the product.
  const inward=(p,q)=>[p[0]+(q[0]-p[0])*.12,p[1]+(q[1]-p[1])*.12];
  if(lineOutline(inward(s,a),a,outline)||lineOutline(inward(e,b),b,outline))return false;
  if(landmarks.protectedText.some(r=>boxesOverlap(label,r)||lineBox(a,b,r)||lineBox(s,a,r)||lineBox(e,b,r)))return false;
 }
 return true;
}
