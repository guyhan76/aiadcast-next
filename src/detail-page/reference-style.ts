// A coarse design reference, never OCR or a source view. These three enums
// are the only information that can leave the device for an excluded capture.
const tones=['dark','light','contrast'] as const;
const accents=['cool','warm','neutral'] as const;
const spaces=['top','bottom','full'] as const;
type Style={tone:typeof tones[number];accent:typeof accents[number];space:typeof spaces[number]};

export function referenceStyles(raw:unknown):Style[] {
  const result:Style[]=[];
  if(Array.isArray(raw))for(const value of raw.slice(0,10)){
    if(!value || !tones.includes(value.tone) || !accents.includes(value.accent) || !spaces.includes(value.space))continue;
    const {tone,accent,space}=value;
    if(!result.some(v=>v.tone===tone && v.accent===accent && v.space===space))result.push({tone,accent,space});
    if(result.length===3)break;
  }
  return result;
}

const side=40;
export function sampleStyle(data:Uint8ClampedArray):Style|undefined {
  if(data.length!==side*side*4)return;
  let warm=0,cool=0,dark=0,light=0,white=0;
  const contrast=[0,0,0,0];
  for(let row=0;row<side;row++){
    let previous=0;
    for(let x=0;x<side;x++){
      const n=4*(side*row+x),r=data[n],g=data[n+1],b=data[n+2];
      const l=.3*r+.59*g+.11*b;
      if(l<88)dark++;
      if(l>176)light++;
      if(l>235)white++;
      if(r-b>25)warm++;
      if(b-r>25)cool++;
      if(x>0)contrast[Math.floor(row/10)]+=Math.abs(l-previous);
      previous=l;
    }
  }
  // Plain specification sheets and mostly blank receipts are not style guides.
  if(white>1120 || Math.max(...contrast)<500)return;
  const [top,a,b,bottom]=contrast;
  const center=(a+b)/2;
  return {tone:dark>800?'dark':light>800?'light':'contrast',
    accent:cool>warm+80?'cool':warm>cool+80?'warm':'neutral',
    space:top<.55*center && top<bottom?'top':bottom<.55*center && bottom<top?'bottom':'full'};
}

export async function localStyles(sources:string[]){
  const samples=[];
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=side;
  const g=canvas.getContext('2d',{willReadFrequently:true});
  if(!g)return [];
  for(const src of sources.slice(0,10)){
    if(!src.startsWith('data:image/'))continue;
    try{
      const photo=new Image();
      photo.src=src;
      await photo.decode();
      g.fillStyle='#fff';
      g.fillRect(0,0,side,side);
      g.drawImage(photo,0,0,side,side);
      samples.push(sampleStyle(g.getImageData(0,0,side,side).data));
    }catch{ /* A missing optional reference cannot block the product. */ }
  }
  return referenceStyles(samples);
}
