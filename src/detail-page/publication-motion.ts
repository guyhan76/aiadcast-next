import type {Accent} from './motion-art.ts';

type Cue={topic:string;diagram:string};
type Effect=Accent|'range'|'pair';
export function accentsFor(cues:Cue[],primary:Accent){
  const selected=new Map<number,Effect>();
  const place=(kind:Effect,match:(v:Cue)=>boolean)=>{
    if(selected.size>=2 || [...selected.values()].includes(kind))return;
    const index=cues.findIndex((c,i)=>!selected.has(i)&&match(c));
    if(index>=0)selected.set(index,kind);
  };
  // Prefer editorial diagrams. No product or text pixels need to be scaled.
  place('range',v=>v.diagram==='range');
  place('pair',v=>v.diagram==='pair');
  place('speed',v=>v.topic==='stride');
  place(primary,v=>!v.diagram && ['texture','refresh','construction'].includes(v.topic));
  if(!selected.size)place(primary,v=>!v.diagram && !['usage','fit','shade','results'].includes(v.topic));
  return selected;
}

export function traceDiagram(g:CanvasRenderingContext2D,kind:'range'|'pair',w:number,h:number,t:number,tint:string){
  const p=Math.min(1,Math.max(0,t));
  const ease=(v:number)=>1-(1-Math.max(0,Math.min(1,v)))**3;
  g.lineWidth=4;g.strokeStyle=tint;g.fillStyle=tint;
  if(kind==='range'){
    const d=w/4*ease((p-.09)/.75);
    for(const sign of [-1,1]){
      g.save();g.translate(w/2+sign*w/4,0);g.scale(sign,1);
      g.globalAlpha=.27;g.fillRect(0,0,d,h);
      g.globalAlpha=1;g.fillRect(d-2,0,4,h);
      g.restore();
    }
  }else{
    for(let i=0;i<2;i++){
      const start=w*i/2;
      const d=ease((p-.05-.31*i)/.54)*w/2;
      g.globalAlpha=.15;g.fillRect(start,0,d,h);
      g.globalAlpha=1;g.fillRect(start,h-7,d,7);
    }
  }
}
