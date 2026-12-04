import {execFile} from 'node:child_process';
import sharp from 'sharp';
import {MotionImageAdapter} from './motion-image-adapter.mjs';
import {validateImage,IMAGE_MODEL} from './openai-image-adapter.mjs';
import {verifyPreparedSelectiveInput} from './selective-image-edit.mjs';
import {cardReferenceIds,unexpectedCardCopy} from './carousel-card-policy.mjs';
import {letteringPanel} from './offer-lettering.mjs';

export function requestedContactLine(prompt){
  // Match the complete instruction; compound changes, replacements, dimension edits
  // and camera requests need the existing editor.
  const match=/^(?:이미지\s*)?(?:맨\s*)?하단에?\s*["'“‘]?\s*((?:(?:상담\s*전화|상담\s*문의|문의\s*전화|연락처|전화번호|전화)\s*[:：]?\s*)?(?:0\d{1,2}[- ]\d{3,4}[- ]\d{4}|1[568]\d{2}[- ]\d{4}))\s*["'”’]?\s*(?:을|를)?\s*(?:추가|넣어|넣|표시|적어|기재)(?:해\s*주세요|해줘|어?\s*주세요|어?\s*줘|하기|해|주세요)?[.!]?$/.exec((prompt??'').trim());
  return match?.[1];
}
async function readWords(bytes){
  const tsv=await new Promise((resolve,reject)=>{
    const child=execFile('tesseract',['stdin','stdout','-l','kor+eng','--psm','11','tsv'],{timeout:30000,maxBuffer:2*1024*1024,env:{...process.env,OMP_THREAD_LIMIT:'1'}},
      (error,stdout)=>error?reject(error):resolve(stdout));
    child.stdin.on('error',reject);
    child.stdin.end(bytes);
  });
  return tsv.split(/\r?\n/).slice(1).map(row=>row.split('\t')).filter(cell=>cell[0]==='5'&&cell[11]?.trim())
    .map(cell=>({x:Number(cell[6]),y:Number(cell[7]),w:Number(cell[8]),h:Number(cell[9]),text:cell[11]}));
}
export async function addContactLine(source,line,words){
  const {width,height}=source;
  const digits=line.replace(/\D/g,'');
  if(words.map(word=>word.text.replace(/\D/g,'')).join('').includes(digits))return null;
  const panel=await letteringPanel([line],width);
  if(panel.height>height*.12||panel.width>width*.9)return null;
  const left=Math.round((width-panel.width)/2),gap=Math.ceil(width*.012);
  // Leave the existing CTA legible. If no lower position is free of detected
  // lettering, use the standard edit and visual review.
  for(let bottom=.97;bottom>=.68;bottom-=.025){
    const top=Math.round(height*bottom)-panel.height;
    if(words.some(word=>word.x<left+panel.width+gap&&word.x+word.w>left-gap&&word.y<top+panel.height+gap&&word.y+word.h>top-gap))continue;
    return sharp(source.bytes).composite([{input:panel.data,left,top}]).png().toBuffer();
  }
  return null;
}
export async function reviewServiceCard(card,result,recognize=readWords){
  let issue;
  try{
    const words=await recognize(result.bytes);
    issue=words.length?unexpectedCardCopy(card,words.map(word=>word.text).join(' ')):'unreadable';
  }catch{issue='unreadable';}
  if(!issue)return result;
  // Keep the original bytes, cost and visual signature. The owner must be able
  // to examine the purchased output even when OCR cannot read it.
  return {...result,carousel:{...result.carousel,copyReview:issue}};
}
export class ContactLineImageAdapter extends MotionImageAdapter{
  async generateResponse(options){
    const request=options.request,slot=request.batchDirection;
    if(slot?.storyVersion!==3)return super.generateResponse(options);
    const referenceIds=cardReferenceIds(request,slot,slot.referenceRoles);
    const card={...request,batchDirection:{...slot,referenceIds}};
    const result=await super.generateResponse({...options,request:card});
    // Original documentary material and physical labels can carry authentic copy.
    // Audit newly illustrated service pages without modifying source pixels.
    if(card.subjectType==='service'&&!referenceIds.length&&!slot.protectedRegions?.length){
      return reviewServiceCard(card,result);
    }
    return result;
  }
  async editRegion(options){
    const {source,mask,prompt}=options;
    const line=mask?.scene&&!mask.regionHints?.length&&this.selectiveEditReady&&requestedContactLine(prompt);
    if(line){
      if(options.providerInput)verifyPreparedSelectiveInput(options.providerInput,source,mask,IMAGE_MODEL,options.references??[]);
      // Full-scene requests still go through the same preservation, visual review,
      // settlement and acceptance path after the adapter returns.
      let words;
      try{words=await readWords(source.bytes);}catch{/* OCR unavailable: use the normal editor. */}
      if(words){
        const bytes=await addContactLine(source,line,words);
        if(bytes){
          const meta=await validateImage(bytes,'image/png',{maximumPixels:8294400});
          return {...meta,bytes,model:'application-typesetting',revision:'contact-line-v1',role:'creative',composition:'complete-ad',
            usage:null,cost:{basis:'local-typesetting',usd:0,microUsd:0}};
        }
      }
    }
    return super.editRegion(options);
  }
}
