import type {Project} from './model.ts';
import {manualIncomplete,manualPlan} from './manual-dimensions.ts';
import {loadImage} from './model.ts';
export async function paintManualDimensions(canvas:HTMLCanvasElement,p:Project){
 const error=manualIncomplete(p);if(error)throw Error(error);
 const m=p.dimensionAnnotation?.manual;if(!m)return;
 const plan=manualPlan(p,m),ctx=canvas.getContext('2d');if(!ctx)throw Error('CANVAS_UNAVAILABLE');
 ctx.save();ctx.translate(plan.frame.x,plan.frame.y);
 if(plan.inset&&plan.crop){const image=await loadImage(p.generated!.asset.data),[x,y,w,h]=plan.crop,[ix,iy,iw,ih]=plan.inset;ctx.drawImage(image,x*image.naturalWidth,y*image.naturalHeight,w*image.naturalWidth,h*image.naturalHeight,ix,iy,iw,ih);}
 // Match the previous ad style: white measurement lines with a dark
 // contrast outline, no opaque label box, and prominent arrowheads.
 const line=Math.max(3.5,plan.width/240),outline=Math.max(1.4,plan.width/680);
 ctx.lineCap='round';ctx.lineJoin='round';
 const contrastPath=(width:number)=>{ctx.strokeStyle='rgba(0,0,0,.88)';ctx.lineWidth=width+2*outline;ctx.stroke();ctx.strokeStyle='#fff';ctx.lineWidth=width;ctx.stroke();};
 for(const edge of plan.planned){
  const angle=Math.atan2(edge.b[1]-edge.a[1],edge.b[0]-edge.a[0]),arrow=Math.max(line*3.2,plan.fontSize*.65);
  ctx.beginPath();ctx.moveTo(...edge.start);ctx.lineTo(...edge.a);ctx.moveTo(...edge.end);ctx.lineTo(...edge.b);contrastPath(line*.45);
  ctx.beginPath();ctx.moveTo(...edge.a);ctx.lineTo(...edge.b);contrastPath(line);
  for(const [pt,theta] of [[edge.a,angle+Math.PI],[edge.b,angle]] as const){
   ctx.beginPath();ctx.moveTo(...pt);ctx.lineTo(pt[0]-arrow*Math.cos(theta-.45),pt[1]-arrow*Math.sin(theta-.45));ctx.lineTo(pt[0]-arrow*Math.cos(theta+.45),pt[1]-arrow*Math.sin(theta+.45));ctx.closePath();
   ctx.strokeStyle='rgba(0,0,0,.88)';ctx.lineWidth=outline*1.4;ctx.stroke();ctx.fillStyle='#fff';ctx.fill();
  }
  const [x,y,w,h]=edge.label;ctx.font=`700 ${plan.fontSize}px "Noto Sans KR Variable", sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.strokeStyle='rgba(0,0,0,.92)';ctx.lineWidth=Math.max(2.2,plan.fontSize*.12);ctx.fillStyle='#fff';
  const label=(text:string,cy:number)=>{ctx.strokeText(text,x+w/2,cy,w-outline*2);ctx.fillText(text,x+w/2,cy,w-outline*2);};
  if(edge.stacked){const parts=edge.text.split(' ');label(parts[0],y+h*.29);label(parts[1],y+h*.71);}else label(edge.text,y+h/2);
 }
 ctx.restore();
}
