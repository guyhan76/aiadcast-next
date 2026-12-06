import type {StoryCard,StoryCrop,StoryPlan} from './story-carousel.ts';

// Evaluate the same photo bands in the planning preview and the original upload.
export function scanRetailPage(data:Uint8Array|Uint8ClampedArray,width:number,height:number,channels:3|4):StoryCrop[]|null {
  if (height < 100 || width < 70) return null;
  const bands:{start:number;end:number;tones:number;navRows:number}[] = [];
  for (let y=0;y<height;y++) {
    let occupied=0, tones=0, darkRuns=0, gap=width, zones=0;
    for (let x=0;x<width;x++) {
      const i=(y*width+x)*channels, low=Math.min(data[i],data[i+1],data[i+2]), high=Math.max(data[i],data[i+1],data[i+2]);
      if (low<232) occupied++;
      if (high-low>22 || (low>55 && high<220)) tones++;
      if (high<150) {
        if (gap>width*.045) darkRuns++;
        gap=0;
        if (x<width*.2) zones|=1;
        if (x>width*.32 && x<width*.68) zones|=2;
        if (x>width*.80) zones|=4;
      } else gap++;
    }
    if (occupied<Math.max(3,width*.018)) continue;
    let band=bands.at(-1);
    if (!band || y-band.end>2) {
      band={start:y,end:y,tones:0,navRows:0};
      bands.push(band);
    }
    band.end=y;
    band.tones+=tones;
    if (darkRuns>=3 && zones===7 && occupied<width*.62) band.navRows++;
  }
  const span=(band:typeof bands[number])=>band.end-band.start+1;
  const hasHeader=bands.some(b=>b.start<height*.16 && span(b)<height*.10 && b.navRows>=2);
  const hasCaption=bands[0]?.start<=1 && span(bands[0])>height*.35 &&
    bands.slice(1).filter(b=>span(b)>=3 && span(b)<height*.09).length>=2;
  if (!hasHeader && !hasCaption) return null;
  // A wordmark, divider or paragraph is not a photograph. Require a sustained
  // region of continuous tones, and allow monochrome product photography.
  return bands.flatMap((band,index)=>{
    if (span(band)<height*.16 || band.tones/(span(band)*width)<.075) return [];
    // Include pale caps, package edges and shadows. Stop inside the gutter
    // before the next piece of page furniture, even if it is a single dot.
    const before=bands[index-1],after=bands[index+1];
    const pad=Math.ceil(height*.04);
    let top=Math.max(0,band.start-pad),bottom=Math.min(height,band.end+1+pad);
    if (before) {
      // A thin rim immediately above a packshot can be its lid. Include it
      // only when it is adjacent and isolated from earlier navigation.
      const rim=band.start-before.end<=height*.022 && span(before)<=height*.035 &&
        !before.navRows && before.start>(bands[index-2]?.end??0)+pad;
      top=rim?Math.max(0,before.start-pad):Math.max(top,Math.ceil((before.end+1+band.start)/2));
    }
    if (after) bottom=Math.min(bottom,Math.floor((band.end+1+after.start)/2));
    return [{x:0,y:Math.ceil(top*1000/height),width:1000,height:Math.floor(bottom*1000/height)-Math.ceil(top*1000/height)}];
  });
}

export function photoCropInPage(crop:StoryCrop,panels:StoryCrop[]|null|undefined):StoryCrop|null {
  if (!panels) return crop;
  const matches=[];
  for (const panel of panels) {
    const y=Math.max(crop.y,panel.y),end=Math.min(crop.y+crop.height,panel.y+panel.height);
    if (end-y>=20 && end-y>=Math.min(crop.height,panel.height)*.55)
      matches.push({...crop,y,height:end-y});
  }
  // If a selection spans two product listings we cannot identify which was requested.
  return matches.length===1?matches[0]:null;
}

export function protectRetailPagePlan(plan:StoryPlan,pages:ReadonlyMap<string,StoryCrop[]>):StoryPlan {
  if (!pages.size || !plan.referenceRoles) return plan;
  const roles=new Map(plan.referenceRoles?.map(ref=>[ref.referenceId,ref]));
  const cards:StoryCard[]=plan.cards.map(card=>{
    if (!['original','silent'].includes(card.photoLayout??'')) return card;
    const protectedRegions=(card.protectedRegions??[]).flatMap(region=>{
      const crop=photoCropInPage(region.crop,pages.get(region.referenceId));
      return crop?[{...region,crop}]:[];
    });
    const referenceIds=(card.referenceIds??[]).filter(id=>pages.get(id)?.length!==0);
    return {...card,protectedRegions,referenceIds};
  });
  for (const [index,card] of cards.entries()) {
    if (!['original','silent'].includes(card.photoLayout??'') || !card.protectedRegions || card.protectedRegions.some(r=>r.kind==='product')) continue;
    const original=plan.cards[index].protectedRegions??[];
    if (!original.some(r=>r.kind==='product') && card.protectedRegions.length) continue;
    // Reuse only a photographed product already approved elsewhere in the plan
    // and explicitly identified as the same item. Never substitute an accessory.
    const id=original.find(r=>r.kind==='product')?.referenceId;
    const group=id?roles.get(id)?.productGroup:undefined;
    const alternate=group && cards.flatMap(c=>c.protectedRegions??[]).find(r=>
      r.kind==='product' && roles.get(r.referenceId)?.productGroup===group);
    if (alternate) {
      card.protectedRegions.unshift(alternate);
      card.referenceIds=[...new Set([...card.referenceIds??[],alternate.referenceId])];
    } else if (!card.protectedRegions.length || id) {
      if (card.photoLayout==='silent') throw Error('INVALID_CAROUSEL_EVIDENCE');
      card.photoLayout='type';
      card.protectedRegions=[];
      card.referenceIds=[];
    }
  }
  return {...plan,cards};
}

export function retailPageFromImage(visual:HTMLImageElement):StoryCrop[]|null {
  const {naturalWidth:width,naturalHeight:height}=visual;
  if (!(width>=70 && height>=100)) return null;
  const scale=Math.min(216/width,360/height,1),canvas=document.createElement('canvas');
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  const ctx=canvas.getContext('2d');
  if (!ctx) throw Error('INVALID_CAROUSEL_EVIDENCE');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(visual,0,0,canvas.width,canvas.height);
  return scanRetailPage(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,4);
}
