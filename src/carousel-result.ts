import type {StoryComposition,StoryModelPolicy,StoryProtectedRegion} from './story-carousel';

type PixelRect={left:number;top:number;width:number;height:number};
export type CarouselResult={
 version:3;primary:string;accents:string[];composition:StoryComposition;modelPolicy:StoryModelPolicy;referenceIds:string[];
 evidence:null|{version:1;method:'original-crop-contain';binding:string;outputHash:string;review:'source-crop-and-labels-require-human-review';
  regions:{referenceId:string;kind:StoryProtectedRegion['kind'];sourceRect:PixelRect;sourceSize:{width:number;height:number};sourceCropHash:string;
   reservedRect:PixelRect;placedRect:PixelRect;renderedCropHash:string;method:'original-crop-contain'}[]};
 visualSignature:{version:1;sha256:string;width:number;height:number;luma:string};
};
export type CarouselBatchReview={version:1;method:'coarse-image-comparison';similarPairs:{first:number;second:number;kind:'identical'|'similar'}[];review:'human-review-required'};
