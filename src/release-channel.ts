// Build-time channel, not a security boundary. The existing full build stays the default.
export const imageFirstRelease=import.meta.env.VITE_AIADCAST_RELEASE_CHANNEL==='image-first';
// 상세페이지는 운영(image-first) 화면에서 숨기되, 시험 빌드는 VITE_AIADCAST_DETAIL_PAGE=on 으로 운영 화면 + 상세페이지만 연다.
export const detailPageEnabled=!imageFirstRelease||import.meta.env.VITE_AIADCAST_DETAIL_PAGE==='on';
const deferredRoutes=new Set([...(detailPageEnabled?[]:['detail-page']),'feed-motion','shortform','carousel-media','video']);
export function releaseRoute(route:string){
 if(imageFirstRelease&&route==='carousel')return 'image-carousel';
 return imageFirstRelease&&deferredRoutes.has(route)?'home':route;
}
