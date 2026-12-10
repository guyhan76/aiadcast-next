import {clinicalArrowGuide} from './clinical-carousel.ts';

// Coordinates are measured on the EXIF-oriented source and output canvas.
// Shared by planning preview, provider reservations and original-pixel compositing.
export type CarouselRect = {x:number; y:number; width:number; height:number};
type EvidenceSlotInput = {
  composition?:string;
  photoLayout?:string;
  position?:number;
  count?:number;
  protectedRegions?:readonly {kind:string;referenceId?:string}[];
  referenceRoles?:readonly {referenceId:string;summary:string}[];
};

export function validCarouselRect(value:unknown):value is CarouselRect {
  if(!value || typeof value!=='object' || Array.isArray(value))return false;
  const rect=value as CarouselRect;
  return Object.keys(rect).length===4 && ['x','y','width','height'].every(key=>Object.hasOwn(rect,key)) &&
    [rect.x,rect.y,rect.width,rect.height].every(Number.isInteger) &&
    rect.x>=0 && rect.y>=0 && rect.width>=20 && rect.height>=20 &&
    rect.x+rect.width<=1000 && rect.y+rect.height<=1000;
}

export function carouselEvidenceSlots(slot:EvidenceSlotInput):CarouselRect[] {
  const regions=slot.protectedRegions??[];
  if(regions.length===0)return [];
  if(slot.photoLayout==='original'||slot.photoLayout==='silent'){
    if(regions.length>4)throw Error('INVALID_CAROUSEL_EVIDENCE');
    const closing=slot.position===slot.count;
    const top=closing?150:310, height=closing?510:430;
    if(regions.length===1)return [{x:55,y:top,width:890,height}];
    // The first source anchors the spread. Every supporting item gets a separate slot.
    const gap=18,rows=regions.length-1;
    const rowHeight=Math.floor((height-gap*(rows-1))/rows);
    return [{x:55,y:top,width:540,height},...regions.slice(1).map((_,index)=>({
      x:625,y:top+index*(rowHeight+gap),width:320,height:rowHeight
    }))];
  }
  if(regions.length>2)throw Error('INVALID_CAROUSEL_EVIDENCE');
  // Keep complete pairs wide. Stacking also keeps two evidence regions separated,
  // with the top30% available for approved headline/body and bottom10% for contacts.
  if(regions.length===2)return [
    {x:60,y:350,width:880,height:245},
    {x:60,y:630,width:880,height:245},
  ];
  const kind=regions[0].kind;
  // Leave room for the offer below and for callouts on either side of a packshot.
  if(kind==='before-after'&&slot.referenceRoles?.some(ref=>ref.referenceId===regions[0].referenceId&&clinicalArrowGuide(ref.summary)!==undefined)){
    return [{x:40,y:620,width:920,height:310}];
  }
  if(kind==='package')return [{x:235,y:225,width:530,height:425}];
  if(kind==='identity')return slot.composition==='editorial' || slot.composition==='closing'
    ?[{x:540,y:310,width:400,height:570}]
    :[{x:190,y:370,width:620,height:510}];
  if(slot.composition==='diagram')return [{x:60,y:650,width:880,height:235}];
  if(slot.composition==='typography')return [{x:60,y:590,width:880,height:295}];
  if(slot.composition==='hero')return [{x:60,y:520,width:880,height:365}];
  if(slot.composition==='editorial' && kind!=='before-after')return [{x:470,y:330,width:470,height:545}];
  if(slot.composition==='gallery')return [{x:80,y:330,width:840,height:545}];
  if(slot.composition==='detail')return [{x:60,y:340,width:880,height:535}];
  return [{x:60,y:360,width:880,height:515}];
}

export function carouselPixelRect(rect:CarouselRect,width:number,height:number):{left:number;top:number;width:number;height:number} {
  if(!validCarouselRect(rect) || ![width,height].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('INVALID_CAROUSEL_EVIDENCE');
  const left=Math.floor(rect.x*width/1000),top=Math.floor(rect.y*height/1000);
  // Outward rounding retains all pixels at the selected boundary, including labels.
  const right=Math.min(width,Math.ceil((rect.x+rect.width)*width/1000));
  const bottom=Math.min(height,Math.ceil((rect.y+rect.height)*height/1000));
  if(right<=left || bottom<=top)throw Error('INVALID_CAROUSEL_EVIDENCE');
  return {left,top,width:right-left,height:bottom-top};
}
