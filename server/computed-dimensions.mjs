import sharp from 'sharp';
import {analyzeCoordinateResult,COORDINATE_ANALYSIS_HOLD_MICROS} from './coordinate-dimension-generation.mjs';
import {PRICE_CHECK_HOLD_MICROS} from './ad-price-check.mjs';
import {dimensionLabel,dimensionUnit} from '../src/dimension-units.ts';
import {pointInOutline,validLandmarks,landmarkCrop,projectedArrow,safeLandmarkPlan} from '../src/dimension-landmarks.mjs';

// The image model paints the advertisement; it never draws measurement arrows.
// Arrows are calculated here from located product edges, or replaced by plain
// numbers when an edge or its axis is uncertain. A wrong arrow is never drawn.
export const computesDimensions=request=>request?.dimensionDisplay?.method==='ai'&&['main','inset'].includes(request.dimensionDisplay.layout)&&request.output?.showDimensions===true&&!request.proportionControl;

// Worst case per advertisement: one landmark and axis check (two for an inset,
// which also measures the product photo) and one printed-price check.
export const dimensionHoldMicros=layout=>COORDINATE_ANALYSIS_HOLD_MICROS*(layout==='inset'?2:1)+PRICE_CHECK_HOLD_MICROS;

// Prompt-only copy of the request. The stored request, its hash and the
// customer's review contract keep the original dimensionDisplay.
export function dimensionBaseRequest(request){
 const {dimensionDisplay:_omitted,...rest}=request;
 return {...rest,copy:{...rest.copy,dimensionText:''},output:{...rest.output,manualDimensionBase:true,showDimensions:false,showDimensionLines:false}};
}
export function dimensionSpacePrompt(layout,format){
 const tall=['9:16','4:5','3:4','2:3'].includes(format);
 return layout==='inset'
  ? '\nRESERVED INSET SPACE: Leave one plain, uncluttered rectangle about 40% of the canvas width and 30% of its height in the lower right, clear of the product, all text, icons and footer. Continue the calm background through it; draw no frame, box, placeholder or caption there.'
  : '\nRESERVED ARROW SPACE: The product spans at most 68% of the canvas width. This limit overrides any request for a larger product. Show it complete with every outer corner visible, including its lowest edges and ground contact: no prop, food, leaf or hand may touch, overlap or hide its lower edges and corners. Keep plain background, without text or icons, at both sides (about 15% of the canvas width each) and directly under it. '+(tall?'Its lowest corner ends at or above 60% of the canvas height, and the next icon, text or price starts below 70%.':'Under it leave plain ground about 15% of the canvas height.')+' Small dimension labels will be added there.';
}

const names={ko:{width:'가로',depth:'세로',height:'높이',diameter:'지름'},en:{width:'Width',depth:'Depth',height:'Height',diameter:'Diameter'}};
function contractFor(request){
 const unit=dimensionUnit(request.output.displayUnit),labels=names[request.output.locale==='en'?'en':'ko'];
 return {measurements:request.specifications.map(s=>({axis:s.axis,label:labels[s.axis],value:dimensionLabel(s.value,unit).split(' ')[0],unit}))};
}

// Opposite silhouette edges of a box are the same physical span. They give the
// placement more room without guessing a new endpoint.
export function parallelEdges(edge,outline,width,height){
 const px=p=>[p[0]*width,p[1]*height],sub=(a,b)=>[b[0]-a[0],b[1]-a[1]],len=v=>Math.hypot(...v);
 const base=sub(px(edge.start),px(edge.end)),found=[];
 for(const a of outline)for(const b of outline){
  if(a===b)continue;
  const v=sub(px(a),px(b)),ratio=len(v)/len(base),dot=(v[0]*base[0]+v[1]*base[1])/(len(v)*len(base)||1);
  if(ratio<.88||ratio>1.12||dot<Math.cos(9*Math.PI/180))continue;
  const mid=[(a[0]+b[0]-edge.start[0]-edge.end[0])/2*width,(a[1]+b[1]-edge.start[1]-edge.end[1])/2*height];
  if(len(mid)<Math.min(width,height)*.06)continue;
  const sides=outline.map(p=>{const q=sub(px(a),px(p));return (v[0]*q[1]-v[1]*q[0])/len(v);}),slack=Math.min(width,height)*.015;
  if(!sides.every(s=>s>=-slack)&&!sides.every(s=>s<=slack))continue;
  found.push({fit:Math.abs(1-ratio)+Math.acos(Math.min(1,dot)),edge:{axis:edge.axis,start:a,end:b}});
 }
 return found.sort((a,b)=>a.fit-b.fit).slice(0,2).map(f=>f.edge);
}
// The product stays the subject: labels are small and crisp, never headline-sized.
const mainSizes={scales:[.036,.034,.032,.03,.028,.026,.024],offsets:[.02,.026,.034,.045,.06]};
const insetSizes={scales:[.084,.078,.072,.066,.06,.054],offsets:[.035,.045,.06]};
const rectsMeet=(a,b)=>a[0]<b[0]+b[2]&&a[0]+a[2]>b[0]&&a[1]<b[1]+b[3]&&a[1]+a[3]>b[1];
const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const segmentsMeet=(a,b,c,d)=>side(a,b,c)*side(a,b,d)<=0&&side(c,d,a)*side(c,d,b)<=0;
function lineMeetsRect(a,b,[x,y,w,h]){
 const corners=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],inside=p=>p[0]>=x&&p[0]<=x+w&&p[1]>=y&&p[1]<=y+h;
 return inside(a)||inside(b)||corners.some((c,i)=>segmentsMeet(a,b,c,corners[(i+1)%4]));
}
function distanceTo(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
// A label must read as belonging to its own arrow, not to a neighbouring one.
function ambiguous(own,other){const [x,y,w,h]=own.label,c=[x+w/2,y+h/2];return distanceTo(c,other.a,other.b)<distanceTo(c,own.a,own.b)*1.2;}
const meets=(p,q)=>ambiguous(p,q)||ambiguous(q,p)||rectsMeet(p.label,q.label)||segmentsMeet(p.a,p.b,q.a,q.b)||lineMeetsRect(p.a,p.b,q.label)||lineMeetsRect(q.a,q.b,p.label);

// Drawn width of "가로 340 mm" in Noto Sans CJK Bold: the value is larger than the name and unit.
const labelWidth=(text,font)=>text.split(' ').reduce((sum,part,i)=>{
 const value=/^[\d.]+$/.test(part),size=font*(value?1.06:.88);
 return sum+(i?font*.21:0)+[...part].reduce((w,c)=>w+(c==='.'?.31:/[\d]/.test(c)?.59:/[^\x00-\x7f]/.test(c)?.94:c==='m'||c==='W'?.93:.62)*size,0);
},0);

// Every candidate runs parallel to its product edge, outside the product. The
// label sits beside the arrow, or past one end when the page edge is too near.
function axisCandidates(landmarks,edge,measure,width,height,font,offsets,crowded=false){
 const margin=font*.35,gap=font*.14,found=[],spaced={...landmarks,protectedText:landmarks.protectedText.map(([x,y,w,h])=>[x-gap/width,y-gap/height,w+gap*2/width,h+gap*2/height])},centre=landmarks.outline.reduce((c,p)=>[c[0]+p[0]*width/landmarks.outline.length,c[1]+p[1]*height/landmarks.outline.length],[0,0]);
 const {label,value,unit}=measure,layouts=[[label+' '+value+' '+unit],[label,value+' '+unit]];
 for(const offset of offsets){
  let g;try{g=projectedArrow(edge.start,edge.end,offset,width,height);}catch{return found;}
  const middle=p=>[(p[0][0]+p[1][0])/2,(p[0][1]+p[1][1])/2],base=middle([g.start,g.end]);let out=middle([g.a,g.b]);
  if((out[0]-base[0])*(base[0]-centre[0])+(out[1]-base[1])*(base[1]-centre[1])<0){g=projectedArrow(edge.start,edge.end,-offset,width,height);out=middle([g.a,g.b]);}
  if([g.a,g.b].some(p=>p[0]<margin||p[0]>width-margin||p[1]<margin||p[1]>height-margin))continue;
  const normal=[(out[0]-base[0])/g.gap,(out[1]-base[1])/g.gap],length=Math.hypot(g.b[0]-g.a[0],g.b[1]-g.a[1]),along=[(g.b[0]-g.a[0])/length,(g.b[1]-g.a[1])/length];
  // The end bars drawn by arrowSvg: a label wider than its arrow must clear them too.
  const bars=[g.a,g.b].map(p=>[-1,1].map(s=>[p[0]-along[1]*s*font*.38,p[1]+along[0]*s*font*.38]));
  layouts.forEach((texts,stack)=>{
   const w=Math.max(...texts.map(t=>labelWidth(t,font)))+font*.24,h=font*(texts.length*1.12-.1);
   const beside=t=>{const d=Math.abs(normal[0])*w/2+Math.abs(normal[1])*h/2+font*.28;return [g.a[0]+(g.b[0]-g.a[0])*t+normal[0]*d,g.a[1]+(g.b[1]-g.a[1])*t+normal[1]*d];};
   const past=(p,sign)=>{const d=Math.abs(along[0])*w/2+Math.abs(along[1])*h/2+font*.4;return [p[0]+along[0]*sign*d,p[1]+along[1]*sign*d];};
   // At a narrow page edge the height label interrupts its own arrow, as in the approved samples.
   const smaller=(crowded?[.036,.034,.032,.03,.028,.026,.024,.022]:[.036,.034,.032,.03]).map(v=>v*Math.min(width,height)).filter(v=>v<=font);
   if(measure.axis==='height'&&stack===1)for(const small of smaller){
    const sw=Math.max(...texts.map(t=>labelWidth(t,small)))+small*.16,sh=small*2.3,cx=(g.a[0]+g.b[0])/2,cy=(g.a[1]+g.b[1])/2,x=Math.max(small*.2,Math.min(width-small*.2-sw,cx+Math.sign(normal[0])*sw*.3-sw/2));
    if(sh>length*.55||cx<x||cx>x+sw)continue;
    const item={...g,axis:measure.axis,texts,label:[x,cy-sh/2,sw,sh],font:small,split:true};
    if(!safeLandmarkPlan(spaced,{width,height,planned:[item]}))continue;
    found.push({item,past:false,cost:offset*8+1.2-small/Math.min(width,height)*10});break;
   }
   // No room beside the edge at all: sit just above or below the arrow, still within the page.
   if(measure.axis==='height'&&crowded)for(const small of smaller){
    const sw=Math.max(...texts.map(t=>labelWidth(t,small)))+small*.24,sh=small*(texts.length*1.12-.1),up=g.a[1]<g.b[1]?g.a:g.b,down=up===g.a?g.b:g.a;let placed=false;
    for(const [end,sign] of [[up,-1],[down,1]])for(let shift=.55;shift<=2.4&&!placed;shift+=.15){
     const x=Math.max(margin,Math.min(width-margin-sw,end[0]-sw/2)),y=end[1]+sign*small*shift-(sign<0?sh:0),box=[x,y,sw,sh];
     if(y<margin||y+sh>height-margin||bars.some(([p,q])=>lineMeetsRect(p,q,box)))continue;
     const item={...g,axis:measure.axis,texts,label:box,font:small};
     if(!safeLandmarkPlan(spaced,{width,height,planned:[item]}))continue;
     found.push({item,past:false,cost:offset*8+1.4+shift*.3+stack*.1-small/Math.min(width,height)*20});placed=true;
    }
    if(placed)break;
   }
   [beside(.5),beside(.38),beside(.62),beside(.26),beside(.74),past(g.b,1),past(g.a,-1)].forEach(([cx,cy],place)=>{
    const x=place<5?cx-w/2:Math.max(margin,Math.min(width-margin-w,cx-w/2)),box=[x,cy-h/2,w,h];
    if(box[0]<margin||box[1]<margin||box[0]+w>width-margin||box[1]+h>height-margin||lineMeetsRect(g.a,g.b,box)||bars.some(([p,q])=>lineMeetsRect(p,q,box)))return;
    const item={...g,axis:measure.axis,texts,label:box};
    if(!safeLandmarkPlan(spaced,{width,height,planned:[item]}))return;
    found.push({item,past:place>4,cost:offset*8+[0,.2,.2,.45,.45,1.6,1.6][place]+(measure.axis==='height'?[.4,0]:[0,.05])[stack]});
   });
  });
 }
 return found.sort((p,q)=>p.cost-q.cost);
}
// Lettering printed on a slanted product face has an upright box that pokes out
// past the silhouette and would block the empty ground beside it.
function insideShare([x,y,w,h],outline){
 let inside=0;for(let i=0;i<12;i++)for(let j=0;j<12;j++)if(pointInOutline([x+w*(i+.5)/12,y+h*(j+.5)/12],outline))inside++;
 return inside/144;
}
export function placeArrows(landmarks,request,width,height,sizes=mainSizes,contrast=null){
 const plan=arrange(landmarks,request,width,height,sizes,contrast);
 if(plan||!contrast||!landmarks?.outline?.length)return plan;
 const printed=landmarks.protectedText.filter(b=>insideShare(b,landmarks.outline)>=.7);if(!printed.length)return null;
 const relaxed=arrange({...landmarks,protectedText:landmarks.protectedText.filter(b=>!printed.includes(b))},request,width,height,sizes,contrast);
 // An advertising badge can also sit mostly on the product: only calm ground may be reused.
 const clear=relaxed?.planned.every(({a,b,label:[x,y,w,h]})=>printed.every(box=>{
  const arrow=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])],cut=([l,t,r,d])=>[Math.max(l/width,box[0]),Math.max(t/height,box[1]),Math.min(r/width,box[0]+box[2]),Math.min(d/height,box[1]+box[3])];
  const [l,t,r,d]=cut([x,y,x+w,y+h]);if(r>l&&d>t&&contrast([l,t,r-l,d-t])>CALM)return false;
  if(!lineMeetsRect(a,b,[box[0]*width,box[1]*height,box[2]*width,box[3]*height]))return true;
  // Sample small squares along the arrow itself, not its bounding box, which contains the product.
  const [al,at,ar,ad]=cut(arrow);if(!(ar>=al&&ad>=at))return true;
  let sum=0,n=0;const steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/4);for(let i=0;i<=steps;i++){const px=(a[0]+(b[0]-a[0])*i/steps)/width,py=(a[1]+(b[1]-a[1])*i/steps)/height;if(px<al||px>ar||py<at||py>ad)continue;sum+=contrast([px-.008,py-.005,.016,.01]);n++;}
  return !n||sum/n<=CALM*2;
 }));
 return clear?relaxed:null;
}
function arrange(landmarks,request,width,height,sizes,contrast){
 // Between otherwise similar places, plain ground beats a prop such as fruit or leaves.
 const busy=({label:[x,y,w,h]})=>contrast?Math.min(1.6,contrast([x/width,y/height,w/width,h/height])*.1):0;
 const {measurements}=contractFor(request),axisOf=a=>a==='diameter'?'width':a,axes=measurements.map(m=>axisOf(m.axis));
 if(!validLandmarks(landmarks,axes))return null;
 // A label beside its arrow reads best, so a slightly smaller one wins over a label past the arrow end.
 for(const [pastEnds,crowded] of [[false,false],[false,true],[true,true]])for(const scale of pastEnds?sizes.scales:sizes.scales.slice(0,-2)){
  const font=Math.max(13,Math.min(width,height)*scale);
  const lists=measurements.map(m=>{
   const edge=landmarks.edges.find(e=>e.axis===axisOf(m.axis)),others=request.productProfile?.specType==='rectangular'?parallelEdges(edge,landmarks.outline,width,height):[];
   return [edge,...others].flatMap((e,i)=>axisCandidates(landmarks,e,m,width,height,font,sizes.offsets,crowded).map(c=>({...c,cost:c.cost+(i?2.5:0)+busy(c.item)}))).filter(c=>pastEnds||!c.past).sort((p,q)=>p.cost-q.cost).slice(0,60);
  });
  let best=null;
  const choose=(index,chosen,cost)=>{
   if(best&&cost>=best.cost)return;
   if(index===lists.length){best={cost,planned:chosen};return;}
   for(const c of lists[index])if(!chosen.some(p=>meets(p,c.item)))choose(index+1,[...chosen,c.item],cost+c.cost);
  };
  choose(0,[],0);
  if(best)return {width,height,font,planned:best.planned};
 }
 return null;
}

// Dark arrows on a light surrounding, white arrows on a dark one.
async function inkFor(bytes,plan){
 const {data,info}=await sharp(bytes).flatten({background:'#fff'}).greyscale().resize({width:240}).raw().toBuffer({resolveWithObject:true}),k=info.width/plan.width;let sum=0,n=0;
 for(const {label:[x,y,w,h]} of plan.planned)for(let j=Math.floor(y*k);j<Math.min(info.height,(y+h)*k);j++)for(let i=Math.floor(x*k);i<Math.min(info.width,(x+w)*k);i++){sum+=data[(j*info.width+i)*info.channels];n++;}
 return n&&sum/n>165?{ink:'#161616',edge:'#fff'}:{};
}

// Summed local contrast. Text, icons and product detail score high; calm
// background scores low.
async function contrastMap(bytes){
 const {data,info}=await sharp(bytes).flatten({background:'#fff'}).greyscale().resize({width:240,height:240,fit:'inside'}).raw().toBuffer({resolveWithObject:true});
 const {width:w,height:h,channels}=info,sum=new Float64Array((w+1)*(h+1)),at=(x,y)=>data[(y*w+x)*channels];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const g=Math.abs(at(Math.min(w-1,x+1),y)-at(x,y))+Math.abs(at(x,Math.min(h-1,y+1))-at(x,y));
  sum[(y+1)*(w+1)+x+1]=g+sum[y*(w+1)+x+1]+sum[(y+1)*(w+1)+x]-sum[y*(w+1)+x];
 }
 return ([x,y,bw,bh])=>{
  const l=Math.max(0,Math.floor(x*w)),t=Math.max(0,Math.floor(y*h)),r=Math.min(w,Math.ceil((x+bw)*w)),b=Math.min(h,Math.ceil((y+bh)*h));
  return (sum[b*(w+1)+r]-sum[t*(w+1)+r]-sum[b*(w+1)+l]+sum[t*(w+1)+l])/Math.max(1,(r-l)*(b-t));
 };
}
// Matches the approved samples: solid double-headed arrows with end bars, and
// a large value between a smaller axis name and unit.
export function arrowSvg(plan,{ink='#fff',edge='#1a1a1a'}={}){
 const {width,height}=plan,font=plan.font,line=Math.max(1.8,font*.085),halo=Math.max(1,font*.045),back=[],front=[];
 for(const {a,b,label:[x,y,w,h],texts,split,font:own=font} of plan.planned){
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]),u=[(b[0]-a[0])/length,(b[1]-a[1])/length],n=[-u[1],u[0]],head=Math.min(length*.3,font*.55),bar=font*.32;
  const at=(p,along,across)=>[p[0]+u[0]*along+n[0]*across,p[1]+u[1]*along+n[1]*across].map(v=>v.toFixed(2)).join(' ');
  const gap=split?h/2+line:0,lines='M'+at(a,head*.8,0)+'L'+(split?at(a,length/2-gap,0)+'M'+at(b,gap-length/2,0)+'L':'')+at(b,-head*.8,0)+'M'+at(a,0,-bar)+'L'+at(a,0,bar)+'M'+at(b,0,-bar)+'L'+at(b,0,bar);
  const heads='M'+at(a,line*.4,0)+'L'+at(a,head,head*.36)+'L'+at(a,head,-head*.36)+'ZM'+at(b,-line*.4,0)+'L'+at(b,-head,head*.36)+'L'+at(b,-head,-head*.36)+'Z';
  back.push('<path d="'+lines+'" fill="none" stroke="'+edge+'" stroke-width="'+(line+halo*2)+'"/><path d="'+heads+'" fill="'+edge+'" stroke="'+edge+'" stroke-width="'+halo*2+'" stroke-linejoin="round"/>');
  front.push('<path d="'+lines+'" fill="none" stroke="'+ink+'" stroke-width="'+line+'"/><path d="'+heads+'" fill="'+ink+'"/>');
  texts.forEach((text,i)=>{
   const parts=text.split(' ').map(part=>'<tspan font-size="'+(/^[\d.]+$/.test(part)?own*1.06:own*.88)+'">'+esc(part)+'</tspan>').join(' ');
   const open='<text x="'+(x+w/2)+'" y="'+(y+h*(i+.5)/texts.length+own*.36)+'" font-family="Noto Sans CJK KR, sans-serif" font-size="'+own*.9+'" font-weight="700" text-anchor="middle"';
   back.push(open+' fill="'+edge+'" stroke="'+edge+'" stroke-width="'+own*.16+'" stroke-linejoin="round">'+parts+'</text>');front.push(open+' fill="'+ink+'">'+parts+'</text>');
  });
 }
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+back.join('')+front.join('')+'</svg>';
}
const CALM=7,VERY_CALM=3;
function calmBox(contrast,blocked,w,h,{left=.03,top=.03,right=.97,bottom=.97,prefer=()=>0,limit=CALM}={}){
 let best=null;
 for(let y=top;y+h<=bottom+1e-9;y+=.01)for(let x=left;x+w<=right+1e-9;x+=.01){
  const box=[x,y,w,h];if(blocked.some(b=>rectsMeet(b,box)))continue;
  const value=contrast(box);if(value>limit)continue;
  const score=value+prefer(x+w/2,y+h/2);if(!best||score<best.score)best={score,box};
 }
 return best?.box??null;
}
const blockedBy=landmarks=>landmarks?.outline?.length?[landmarkCrop(landmarks.outline),...landmarks.protectedText]:landmarks?.protectedText??[];
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const svgOf=(width,height,body)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+body+'</svg>');
const textWidth=(s,font)=>[...s].reduce((n,c)=>n+(/[^\x00-\x7f]/.test(c)?1:.62)*font,0);

async function numberLabels(result,request,landmarks){
 const {width,height}=result,contrast=await contrastMap(result.bytes),blocked=blockedBy(landmarks);
 const items=contractFor(request).measurements.map(m=>m.label+' '+m.value+' '+m.unit);
  // The last pass accepts a busier background but still never covers located product or copy.
 for(const limit of [VERY_CALM,CALM,Infinity])for(const scale of [.028,.024,.02])for(const lines of [[items.join('  ·  ')],items]){
  const font=Math.max(14,Math.min(width,height)*scale),w=Math.max(...lines.map(l=>textWidth(l,font)))+font*1.6,h=font*(lines.length*1.4+.7);
  // Prefer the page edge so an unlocated product is not covered.
  const box=calmBox(contrast,blocked,w/width,h/height,{limit,prefer:(x,y)=>6-10*Math.max(Math.abs(x-.5),Math.abs(y-.5))});if(!box)continue;
  const x=box[0]*width,y=box[1]*height,text=lines.map((l,i)=>'<text x="'+(x+w/2)+'" y="'+(y+font*(.35+1.4*i+1.05))+'" font-family="Noto Sans CJK KR, sans-serif" font-weight="700" font-size="'+font+'" text-anchor="middle" fill="#fff" xml:space="preserve">'+esc(l)+'</text>').join('');
  return svgOf(width,height,'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+font*.45+'" fill="#111" fill-opacity=".78"/>'+text);
 }
 return null;
}

// A small photo card of the customer's own product photograph with arrows.
async function insetCard(result,request,adLandmarks,photograph,landmarks){
 const upright=await sharp(photograph.bytes).rotate().flatten({background:'#fff'}).png().toBuffer({resolveWithObject:true}),source={bytes:upright.data,width:upright.info.width,height:upright.info.height};
 // Keep unmeasured parts such as open flaps or handles inside the photo card.
 const [cx,cy,cw,ch]=landmarkCrop(landmarks.outline),margin=.04;
 const whole=await sharp(source.bytes).trim({threshold:18}).toBuffer({resolveWithObject:true}).then(({info})=>[-info.trimOffsetLeft/source.width,-info.trimOffsetTop/source.height,(info.width-info.trimOffsetLeft)/source.width,(info.height-info.trimOffsetTop)/source.height]).catch(()=>null);
 const edge=(near,far,size)=>whole?Math.max(-size*.6,Math.min(size*.6,far-near)):0;
 const l=Math.max(0,Math.floor((cx-cw*margin-Math.max(0,edge(whole?.[0],cx,cw)))*source.width)),t=Math.max(0,Math.floor((cy-ch*margin-Math.max(0,edge(whole?.[1],cy,ch)))*source.height));
 const r=Math.min(source.width,Math.ceil((cx+cw*(1+margin)+Math.max(0,edge(cx+cw,whole?.[2],cw)))*source.width)),b=Math.min(source.height,Math.ceil((cy+ch*(1+margin)+Math.max(0,edge(cy+ch,whole?.[3],ch)))*source.height));
 const crop=[l,t,r-l,b-t],aspect=crop[2]/crop[3],contrast=await contrastMap(result.bytes),blocked=blockedBy(adLandmarks);
 for(const cardWidth of [.52,.48,.44,.4,.36,.32]){
  // Room on the right for the height label and below for width and depth.
  const W=Math.round(result.width*cardWidth),iw=Math.round(Math.min(W*.62,W*.8*aspect)),ih=Math.round(iw/aspect),H=Math.round(ih+W*.33);
  const box=calmBox(contrast,blocked,W/result.width,H/result.height,{left:.36,top:.3,prefer:(x,y)=>(1-x)*3+(1-y)*3});if(!box)continue;
  const ox=Math.round(Math.max(W*.1,(W*.8-iw)/2)),oy=Math.round(W*.07),map=([x,y])=>[(ox+(x*source.width-l)*iw/crop[2])/W,(oy+(y*source.height-t)*ih/crop[3])/H];
  const local={located:true,clean:true,outline:landmarks.outline.map(map),edges:landmarks.edges.map(e=>({...e,start:map(e.start),end:map(e.end)})),protectedText:[],inset:null};
  const plan=placeArrows(local,request,W,H,insetSizes);if(!plan)continue;
  const photo=await sharp(source.bytes).extract({left:l,top:t,width:crop[2],height:crop[3]}).resize(iw,ih,{fit:'fill'}).png().toBuffer();
  const radius=W*.045,mask=svgOf(W,H,'<rect width="'+W+'" height="'+H+'" rx="'+radius+'" fill="#fff"/>'),border=svgOf(W,H,'<rect x="1" y="1" width="'+(W-2)+'" height="'+(H-2)+'" rx="'+radius+'" fill="none" stroke="#000" stroke-opacity=".16" stroke-width="2"/>');
  const card=await sharp(mask).composite([{input:photo,left:Math.round(ox),top:Math.round(oy)},{input:Buffer.from(arrowSvg(plan,{ink:'#161616',edge:'#fff'}))},{input:border}]).png().toBuffer();
  return {input:await sharp(card).composite([{input:mask,blend:'dest-in'}]).png().toBuffer(),left:Math.round(box[0]*result.width),top:Math.round(box[1]*result.height)};
 }
 return null;
}

const LOOK_AGAIN=['DIMENSION_ANALYSIS_FAILED','DIMENSION_EVIDENCE_INVALID','DIMENSION_LANDMARKS_UNCERTAIN','DIMENSION_AXIS_AUDIT_FAILED'];
// The advertisement is already paid for. A failed or unmeasurable analysis must
// not discard it, so its full reservation is recorded and numbers are shown.
export async function drawMeasuredDimensions({request,result,source,references=[],attemptId,assist,Failure}){
 const layout=request.dimensionDisplay.layout,imageCost=result.cost?.microUsd;
 if(!Number.isSafeInteger(imageCost)||imageCost<0)throw new Failure('PROVIDER_USAGE_UNCERTAIN');
 let total=0;
 const analyze=async(picture,suffix)=>{
  try{
   const attempt=async tag=>{const r=await analyzeCoordinateResult({request:{...request,output:{...request.output,coordinateDimensionLayout:'main'}},result:picture,source,references,attemptId:attemptId+suffix+tag,assist,Failure});total+=r.cost.dimensionAnalysisMicros;return r;};
   const first=await attempt('');
   // One misread edge should not cost the customer the arrows. Look once more, at a
   // settled cost low enough that both looks stay inside the single reservation.
   if(!LOOK_AGAIN.includes(first.dimensionLandmarks.reason)||first.cost.dimensionAnalysisMicros>COORDINATE_ANALYSIS_HOLD_MICROS/3)return first.dimensionLandmarks;
   return (await attempt('-again')).dimensionLandmarks;
  }catch{total+=COORDINATE_ANALYSIS_HOLD_MICROS;return {status:'review-required',reason:'DIMENSION_ANALYSIS_UNCERTAIN'};}
 };
 const useSource=layout==='inset'&&source?.bytes&&request.source?.purpose!=='style';
 const [ad,photo]=await Promise.all([analyze(result,''),useSource?analyze({...source,cost:{microUsd:0}},'-photo'):null]);
 let overlay=null,mode='arrows',reason=null;
 try{
  if(layout==='main'){
   const plan=ad.landmarks&&placeArrows(ad.landmarks,request,result.width,result.height,mainSizes,await contrastMap(result.bytes));
   if(plan)overlay={input:Buffer.from(arrowSvg(plan,await inkFor(result.bytes,plan))),left:0,top:0};
  }else if(photo?.landmarks)overlay=await insetCard(result,request,ad.landmarks,source,photo.landmarks);
 }catch{overlay=null;}
 if(!overlay){
  mode='numbers';reason=(layout==='inset'?photo?.reason:ad.reason)??'DIMENSION_NO_SAFE_SPACE';
  const label=await numberLabels(result,request,ad.landmarks).catch(()=>null);
  if(!label)throw new Failure('DIMENSION_NO_SAFE_SPACE',{uncertain:false,knownCostMicros:imageCost+total});
  overlay={input:label,left:0,top:0};
 }
 let bytes;try{bytes=await sharp(result.bytes).composite([overlay]).png().toBuffer();}
 catch{throw new Failure('PROVIDER_INVALID_IMAGE',{uncertain:false,knownCostMicros:imageCost+total});}
 return {bytes,analysisMicros:total,dimensionOverlay:{version:1,layout,mode,...(reason?{reason}:{})}};
}
