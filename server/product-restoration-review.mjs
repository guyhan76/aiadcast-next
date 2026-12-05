import {AsyncLocalStorage} from 'node:async_hooks';

// The locked visual reviewer calls productReviewSchema and productReviewPasses
// within the same asynchronous review. Bind both to this edit, including when
// several users submit different instructions concurrently.
const reviewContext = new AsyncLocalStorage();
const targets = {
 product: /제품|상품|시계|사료|신발|\b(?:product|watch|kibble|shoe)s?\b/iu,
 shoppingBag: /쇼핑\s*백|쇼핑\s*가방|\b(?:shopping|carrier|gift)\s+bag\b/iu,
 certificate: /보증(?:서|\s*카드)|정품\s*(?:카드|인증서)|\b(?:warranty|authenticity|certificate)\b/iu,
 packaging: /포장(?:재|지|디자인)?|패키지|전용\s*케이스|\b(?:packaging|package|presentation box)\b/iu,
};
const sourceMention = /(?:첨부|참조|원본|레퍼런스|reference|uploaded|attached|original)/iu;
const restoration = /복구|복원|원래대로|바뀌|바뀌었|달라|다릅|달리|다시\s*(?:분석|만들)|모두\s*변경|(?:맞춰|맞추|동일하게|똑같이)|\b(?:restore|match|revert|redesign(?:ed)?|drifted|incorrect|different)\b/iu;
const cta = /\bCTA\b|행동\s*유도|(?:구매|상담|예약|후원)\s*유도|call[ -]to[ -]action/iu;
const omitCTA = /(?:CTA|행동\s*유도|구매\s*유도|call[ -]to[ -]action)(?:\s*(?:문구|버튼))?\s*(?:[은는을를]\s*)?(?:없이|빼|지워|제거|삭제|생략|넣지|제외|금지)|\b(?:remove|omit|delete|without|no)\s+(?:the |a |any )?(?:CTA|call[ -]to[ -]action)/iu;
const negativeCTA = /(?:CTA|행동\s*유도|구매\s*유도)(?:\s*(?:문구|버튼))?\s*(?:[은는을를]\s*)?(?:삭제|제거|생략)하지\s*(?:말|마)/iu;
export function restorationRequest(prompt) {
 const text = String(prompt ?? '').normalize('NFKC');
 if (!sourceMention.test(text) || !restoration.test(text)) return null;
 const items = Object.keys(targets).filter(key => targets[key].test(text));
 if (!items.length) return null;
 return {items, cta:cta.test(text) && (!omitCTA.test(text) || negativeCTA.test(text))};
}
// Only completed edits reviewed under the same contract can satisfy a fresh
// submission. Transport retries still use the original request ID and receipt.
export function precisionReviewRevision(base, region) {
 if (!region?.mask.scene) return base;
 if (region.reviewProduct !== false && restorationRequest(region.prompt)) return base + '/original-items-cta-v1';
 return base + (region.reviewProduct && region.references.length ? '/whole-scene-v3-product' : '/whole-scene-v2-camera');
}

export function withRestorationReview(request, referenceCount, visibleText, review) {
 return reviewContext.run({...request,referenceCount,visibleText},review);
}
const string = {type:'string'};
const item = {type:'object',additionalProperties:false,properties:{
 referenceImage:{type:'integer'},referenceDetail:string,editedDetail:string,
 verdict:{type:'string',enum:['match','different','missing','unclear']}
},required:['referenceImage','referenceDetail','editedDetail','verdict']};

const watchFace = {type:'object',additionalProperties:false,properties:{
 view:{type:'string',enum:['dial','other_side','not_a_watch','unclear']},
 dateAt:{type:'string',enum:['none','hidden','unclear',...Array.from({length:12},(_,i)=>String(i+1)),'other']},
 bezel:{type:'string',enum:['lettering','geometric','plain','numerals','other','hidden','unclear']}
},required:['view','dateAt','bezel']};
const productItem = {...item,properties:{...item.properties,referenceFace:watchFace,editedFace:watchFace},
 required:[...item.required,'referenceFace','editedFace']};
function sameFace(original,edited) {
 if (!original || !edited) return false;
 for (const key of watchFace.required) {
  if (!watchFace.properties[key].enum.includes(original[key]) || original[key] === 'unclear' || original[key] !== edited[key]) return false;
 }
 return original.view !== 'dial' || (original.dateAt !== 'hidden' && original.bezel !== 'hidden');
}
export function restorationFields() {
 const scope = reviewContext.getStore();
 if (!scope) return {};
 const fields = Object.fromEntries(scope.items.map(key=>[key,key==='product'?productItem:item]));
 if (scope.cta) fields.callToAction = {type:'object',additionalProperties:false,properties:{
  visibleText:string,invitesNextStep:{type:'boolean'}
 },required:['visibleText','invitesNextStep']};
 return {restoration:{type:'object',description:restorationRules,additionalProperties:false,properties:fields,required:Object.keys(fields)}};
}
export function restorationPasses(report) {
 const scope = reviewContext.getStore();
 if (!scope) return true;
 for (const key of scope.items) {
  const row = report?.[key];
  if (key === 'product' && !sameFace(row?.referenceFace,row?.editedFace)) return false;
  if (row?.verdict !== 'match' || !Number.isInteger(row.referenceImage) ||
      row.referenceImage < 3 || row.referenceImage > scope.referenceCount + 2 ||
      typeof row.referenceDetail !== 'string' || typeof row.editedDetail !== 'string' || !row.referenceDetail.trim() ||
      row.referenceDetail.normalize('NFKC').trim() !== row.editedDetail.normalize('NFKC').trim()) return false;
 }
 if (!scope.cta) return true;
 const action = report?.callToAction;
 if (action?.invitesNextStep !== true || typeof action.visibleText !== 'string') return false;
 const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const transcription = normalize(action.visibleText);
 if (!transcription || !normalize(scope.visibleText).includes(transcription)) return false;
 const line = action.visibleText.trim().replace(/[.!?→›»]+$/u,'').trim();
 return /(?:하기|보기|보세요|하세요|주세요|만나보십시오|살펴보십시오|(?:지금\s*)?(?:신청|문의|예약|구매|주문|후원))$/u.test(line) ||
  /^(?:(?:now|please)\s+)?(?:buy|shop|purchase|order|discover|explore|book|reserve|donate|contact|enquire|inquire|request|apply|view)\b/iu.test(line);
}
const restorationRules = 'When the schema contains restoration, inspect EACH named item separately. Image 1 is the flawed ad, image 2 is the final ad, and only images 3 onward can establish the true design. For each item, identify the best original by its 1-based referenceImage number. Transcribe distinguishing features from that original into referenceDetail, then independently transcribe the corresponding features visible on the edit into editedDetail using the same short ordered vocabulary. Classify referenceFace and editedFace independently from the corresponding images. For a non-watch use not_a_watch/hidden/hidden. For a dial read the date-window hour and bezel treatment from the images. For watches include date-window clock position, bezel inscription/pattern and bracelet center links; for bags and documents include the exact wordmark, artwork and arrangement. Use 0 and unclear for absent source evidence. Missing, obscured beyond verification or invented requested items fail. When callToAction is requested transcribe a legible invitation from image 2 itself. A price alone or closing narration is not a next action.';
export const restorationEditGuidance = 'Restore each named item using its corresponding additional photograph. For a watch compare the clock position of the date aperture, bezel finish, inscriptions and bracelet links. For packaging, shopping bags and documents match the supplied artwork and logo layout independently. Preserve the customer’s existing unrelated copy and price.';
