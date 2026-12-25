// Build-time channel, not a security boundary. The existing full build stays the default.
export const imageFirstRelease=import.meta.env.VITE_AIADCAST_RELEASE_CHANNEL==='image-first';
// 상세페이지는 출시(image-first) 화면에 연다(대표 승인 2026-12-12). 숨기려면 VITE_AIADCAST_DETAIL_PAGE=off.
// 전체(full) 개발 화면은 잠긴 홈 테스트(3개 메뉴)를 지키도록 VITE_AIADCAST_DETAIL_PAGE=on 일 때만 연다.
export const detailPageEnabled=imageFirstRelease?import.meta.env.VITE_AIADCAST_DETAIL_PAGE!=='off':import.meta.env.VITE_AIADCAST_DETAIL_PAGE==='on';
// The full development channel also opens the detail editor directly, even
// when its home shortcut is hidden. Honour an explicit opt-out on both builds.
export const detailHistoryEnabled=import.meta.env.VITE_AIADCAST_DETAIL_PAGE!=='off';
// 원페이지 모션은 출시 화면에 연다(대표 지시 2026-12-24). 숨기려면 VITE_AIADCAST_FEED_MOTION=off.
export const feedMotionEnabled=!imageFirstRelease||import.meta.env.VITE_AIADCAST_FEED_MOTION!=='off';
// 출시 화면에서 '광고 영상 만들기'는 열려 있는 원페이지 모션으로 간다.
export const videoCreationHash=!imageFirstRelease?'#video':feedMotionEnabled?'#feed-motion':undefined;
const deferredRoutes=new Set([...(detailPageEnabled?[]:['detail-page']),...(feedMotionEnabled?[]:['feed-motion']),'shortform','carousel-media','video']);
export function releaseRoute(route:string){
 if(imageFirstRelease&&route==='carousel')return 'image-carousel';
 return imageFirstRelease&&deferredRoutes.has(route)?'home':route;
}
export const detailHistoryHash='#projects?media=detail';
