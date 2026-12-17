import {readNativeVersion} from './app-version';

// Play can load either packaged assets or a later web release. Apply the same
// product scope to both. A late Android bridge defaults to the smaller menu.
const host=window as Window & {__AIADCAST_GOOGLE_NATIVE__?:{packageId?:string}};
const packageId=readNativeVersion()?.packageName ?? host.__AIADCAST_GOOGLE_NATIVE__?.packageId;
const play=packageId==='com.selluplabs.aiadcast.next' ||
  (!packageId && location.origin==='https://appassets.androidplatform.net');
export const imageFirstRelease=play || import.meta.env.VITE_AIADCAST_RELEASE_CHANNEL==='image-first';
const detailMode=play?'off':import.meta.env.VITE_AIADCAST_DETAIL_PAGE;
export const detailPageEnabled=imageFirstRelease?detailMode!=='off':detailMode==='on';
// The full development build also opens the editor directly, unless disabled.
export const detailHistoryEnabled=detailMode!=='off';
const deferredRoutes=new Set(['feed-motion','shortform','carousel-media','video']);
export function releaseRoute(route:string){
 if(route==='detail-page' && !detailHistoryEnabled)return 'home';
 if(imageFirstRelease&&route==='carousel')return 'image-carousel';
 return imageFirstRelease&&deferredRoutes.has(route)?'home':route;
}
export const detailHistoryHash='#projects?media=detail';
