// Reference-guided projected spans. No generated image pixels or metric measurements are inferred.
// The admin-approved calibration is limited to the exact reference hashes, dimensions and orientation.
const calibration={
 hashes:['fcde53d832de129a62791ece7816f78e1d5e76d589d05933411367ee9735ecb7','36dbfc654f6b0e433074b0f473b9d6055b256db5a05c13059b0ec926f10105b1'],
 values:['206.3','77.1','222.1'],ratio:1480/1536,
 outline:[[276,249],[764,45],[1194,76],[1202,1486],[764,1490],[276,1490]].map(([x,y])=>[x/1480,y/1536]),
 edges:[['width',[276,1490],[764,1490]],['depth',[764,1490],[1202,1486]],['height',[1194,76],[1202,1486]]].map(([axis,a,b])=>({axis,start:[a[0]/1480,a[1]/1536],end:[b[0]/1480,b[1]/1536]}))
};
export function approvedReference(hash,specType,values,ratio){
 return calibration.hashes.includes(hash)&&specType==='rectangular'&&Array.isArray(values)&&values.length===3&&values.every((v,i)=>Number(v)===Number(calibration.values[i]))&&Math.abs(ratio/calibration.ratio-1)<.015;
}
export function approvedReferenceSpans(hash,specType,values,ratio){
 if(!approvedReference(hash,specType,values,ratio))return null;
 return {outline:calibration.outline.map(p=>[...p]),edges:calibration.edges.map(e=>({axis:e.axis,start:[...e.start],end:[...e.end]}))};
}
function patch(src,rect,cols,rows){
 const [x,y,w,h]=rect,points=[];let sum=0,sq=0;
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const xx=(x+(i+.5)*w/cols)*src.w,yy=(y+(j+.5)*h/rows)*src.h,v=src.p[Math.floor(yy)*src.w+Math.floor(xx)];points.push([xx,yy,v]);sum+=v;sq+=v*v;
 }
 const avg=sum/points.length,den=Math.sqrt(Math.max(0,sq-sum*sum/points.length));
 return {points:points.map(([x,y,v])=>[x,y,v-avg]),den};
}
function sampled(t,p,s,tx,ty){
 if(p.den<10)return -1;let sum=0,sq=0,dot=0;
 for(const [x,y,v] of p.points){
  const xx=Math.round(tx+s*x),yy=Math.round(ty+s*y);
  if(xx<0||xx>=t.w||yy<0||yy>=t.h)return -1;
  const u=t.p[yy*t.w+xx];sum+=u;sq+=u*u;dot+=u*v;
 }
 const d=sq-sum*sum/p.points.length;return d>100?dot/(p.den*Math.sqrt(d)):-1;
}
const regions=[[.665,.052,.078,.423],[.554,.729,.064,.176],[.270,.176,.155,.71]];
const raster=r=>r&&Number.isInteger(r.w)&&Number.isInteger(r.h)&&r.w>20&&r.h>20&&r.w<=640&&r.h<=640&&r.p?.length===r.w*r.h;

 // Refine the already identified physical spans against the final photo.
 // This is only a small local edge fit, never a new axis assignment.
 // Keep the original registration when contrast is ambiguous.
export function refineRegisteredSpans(target,match){
 if(!raster(target)||!match||match.outline.length!==6||match.edges.length!==3)return match;
 const pixel=([x,y])=>[x*target.w,y*target.h];
 const normal=([x,y])=>[x/target.w,y/target.h];
 const points=match.outline.map(pixel),center=points.reduce((a,p)=>[a[0]+p[0]/points.length,a[1]+p[1]/points.length],[0,0]);
 const sample=(x,y)=>{const ix=Math.round(x),iy=Math.round(y);return ix>=0&&ix<target.w&&iy>=0&&iy<target.h?target.p[iy*target.w+ix]:null;};
 const maxShift=Math.max(2,Math.min(8,Math.round(Math.max(target.w,target.h)*.013)));
 const fits=match.edges.map(edge=>{
  const a=pixel(edge.start),b=pixel(edge.end),dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(length<28)return null;
  let nx=-dy/length,ny=dx/length;
  if(nx*((a[0]+b[0])/2-center[0])+ny*((a[1]+b[1])/2-center[1])<0){nx=-nx;ny=-ny;}
  function score(u,v){
   let sum=0,support=0,sign=0,count=0;
   for(let i=0;i<30;i++){
    const t=.13+.74*i/29,d=u+(v-u)*t,x=a[0]+dx*t+nx*d,y=a[1]+dy*t+ny*d;
    const outside=sample(x+nx*2,y+ny*2),inside=sample(x-nx*2,y-ny*2);
    if(outside===null||inside===null)continue;
    const g=outside-inside;sum+=Math.min(60,Math.abs(g));if(Math.abs(g)>12){support++;sign+=Math.sign(g);}count++;
   }
   if(count<27)return {value:-1,support:0};
   return {value:sum/count-.35*(Math.abs(u)+Math.abs(v)),support:support/count,coherence:support?Math.abs(sign)/support:0};
  }
  const initial=score(0,0);let best={u:0,v:0,...initial};
  for(let u=-maxShift;u<=maxShift;u++)for(let v=-maxShift;v<=maxShift;v++){
   if(Math.abs(u-v)>length*.13)continue;
   const candidate=score(u,v);
   if(candidate.value>best.value)best={u,v,...candidate};
  }
  if(best.support<.75||best.coherence<.7||best.value<24||best.value<initial.value+4)return null;
  return {axis:edge.axis,a,b,nx,ny,u:best.u,v:best.v};
 });
 if(!fits.some(Boolean))return match;
 // Shared corners are moved together. Average parallel constraints and solve
 // non-parallel normals; bound the displacement to the narrow search strip.
 const adjusted=points.map(p=>{
  const constraints=[];
  for(const f of fits){if(!f)continue;const distance=q=>Math.hypot(p[0]-q[0],p[1]-q[1]);if(distance(f.a)<.01)constraints.push([f.nx,f.ny,f.u]);if(distance(f.b)<.01)constraints.push([f.nx,f.ny,f.v]);}
  if(!constraints.length)return p;
  let xx=.04,yy=.04,xy=0,xr=0,yr=0;
  for(const [nx,ny,d] of constraints){xx+=nx*nx;yy+=ny*ny;xy+=nx*ny;xr+=nx*d;yr+=ny*d;}
  const det=xx*yy-xy*xy,dx=(yy*xr-xy*yr)/det,dy=(xx*yr-xy*xr)/det;
  if(Math.hypot(dx,dy)>maxShift*1.4)return p;
  return [p[0]+dx,p[1]+dy];
 });
 const map=p=>{const q=pixel(p),i=points.findIndex(v=>Math.hypot(q[0]-v[0],q[1]-v[1])<.01);return i<0?p:normal(adjusted[i]);};
 const outline=adjusted.map(normal),edges=match.edges.map(e=>({...e,start:map(e.start),end:map(e.end)}));
 if(outline.some(p=>p.some(v=>v<.005||v>.995)))return match;
 return {...match,outline,edges};
}

export function registerApprovedReference({source,coarseSource,target,coarseTarget}){
 if(![source,coarseSource,target,coarseTarget].every(raster))return null;
 const a=patch(coarseSource,regions[0],6,24),b=patch(coarseSource,regions[1],7,14),c=patch(coarseSource,regions[2],8,24);
 const candidates=[];
 for(let s=.16;s<=1.1;s+=.025){
  const minx=Math.ceil(s*.665*coarseSource.w),miny=Math.ceil(s*.052*coarseSource.h),pw=Math.ceil(s*.078*coarseSource.w),ph=Math.ceil(s*.423*coarseSource.h);
  for(let y=0;y<coarseTarget.h-ph;y+=2)for(let x=0;x<coarseTarget.w-pw;x+=2){
   const tx=x-minx,ty=y-miny;
   if(tx+s*.185*coarseSource.w<0||tx+s*.813*coarseSource.w>=coarseTarget.w||ty+s*.025*coarseSource.h<0||ty+s*.975*coarseSource.h>=coarseTarget.h)continue;
   const p=sampled(coarseTarget,a,s,tx,ty);if(p<.64)continue;
   const q=sampled(coarseTarget,b,s,tx,ty),r=sampled(coarseTarget,c,s,tx,ty),score=p*.65+q*.25+r*.1;
   if(score>.53){candidates.push({s,tx,ty,score});candidates.sort((a,b)=>b.score-a.score);if(candidates.length>12)candidates.pop();}
  }
 }
 const pa=patch(source,regions[0],10,38),pb=patch(source,regions[1],10,22),pc=patch(source,regions[2],12,38);
 const rx=target.w/coarseTarget.w,ry=target.h/coarseTarget.h;
 const refined=[];
 for(const base of candidates){
  const center=base.s*ry*coarseSource.h/source.h;
  for(let s=center-.03;s<=center+.03;s+=.0025)for(let y=-6;y<=6;y++)for(let x=-6;x<=6;x++){
   const tx=base.tx*rx+x,ty=base.ty*ry+y,p=sampled(target,pa,s,tx,ty);if(p<.67)continue;
   const q=sampled(target,pb,s,tx,ty),r=sampled(target,pc,s,tx,ty);
   if(q<.20||r<.55)continue;
   const score=p*.57+q*.15+r*.28;
   if(score<.64)continue;
   refined.push({s,tx,ty,p,q,r,score});
  }
 }
 refined.sort((a,b)=>b.score-a.score);
 const best=refined[0];if(!best)return null;
 // Reject competing distant matches; a similar grille elsewhere is not enough.
 if(refined.some(v=>v.score>=best.score-.045&&(Math.hypot(v.tx-best.tx,v.ty-best.ty)>target.h*.07||Math.abs(v.s-best.s)>.12)))return null;
 const map=([x,y])=>[(best.tx+best.s*x*source.w)/target.w,(best.ty+best.s*y*source.h)/target.h];
 const outline=calibration.outline.map(map),edges=calibration.edges.map(e=>({axis:e.axis,start:map(e.start),end:map(e.end)}));
 if(outline.some(p=>p.some(v=>v<.005||v>.995)))return null;
 return {outline,edges,score:best.score};
}
