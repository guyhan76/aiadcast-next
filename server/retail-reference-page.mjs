import sharp from 'sharp';
import {scanRetailPage} from '../src/retail-reference-page.ts';
export {photoCropInPage} from '../src/retail-reference-page.ts';

export async function retailPagePanels(bytes) {
  const {data,info:{width,height}}=await sharp(bytes,{limitInputPixels:30_000_000})
    .autoOrient().flatten({background:'#fff'}).resize({width:216,height:360,fit:'inside',withoutEnlargement:true})
    .toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
  return scanRetailPage(data,width,height,3);
}
