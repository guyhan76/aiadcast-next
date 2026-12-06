// Keep the original project fields readable by the existing image and dimension engines.
export const carouselTextLimits={description:4000,request:2000} as const;
export const projectTextLimits={description:2000,request:600} as const;
export type CarouselTextField=keyof typeof carouselTextLimits;
export type CarouselTextTail=Partial<Record<CarouselTextField,[prefix:string,extra:string]>>;

export function readCarouselText(field:CarouselTextField,prefix:string,tail?:CarouselTextTail){
  const saved=tail?.[field];
  return saved?.[0]===prefix?prefix+saved[1]:prefix;
}

export function validCarouselTextTail(value:unknown):value is CarouselTextTail{
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,pair])=>
    (key==='description'||key==='request')&&Array.isArray(pair)&&pair.length===2&&pair.every(part=>typeof part==='string')&&
    pair[0].length<=projectTextLimits[key]&&pair[1].length<=carouselTextLimits[key]-projectTextLimits[key]+1&&
    pair[0].length+pair[1].length<=carouselTextLimits[key]);
}
