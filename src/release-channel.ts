// Build-time channel, not a security boundary. The existing full build stays the default.
export const imageFirstRelease=import.meta.env.VITE_AIADCAST_RELEASE_CHANNEL==='image-first';
const deferredRoutes=new Set(['detail-page','feed-motion','shortform','carousel-media','video']);
export function releaseRoute(route:string){
 if(imageFirstRelease&&route==='carousel')return 'image-carousel';
 return imageFirstRelease&&deferredRoutes.has(route)?'home':route;
}
