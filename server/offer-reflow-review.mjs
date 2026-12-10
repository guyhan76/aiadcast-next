// Compare an explicitly reflowed offer as one block in reading order. Prices,
// spelling and the other review checks retain their normal exact comparisons.
export function requestsOfferReflow(prompt){
 const text=String(prompt??'').normalize('NFC');
 const lines=/(?:두|2)\s*줄|줄\s*바꿈|\b(?:two|2)\s+(?:separate\s+)?lines\b/iu;
 if(!lines.test(text)||!/(?:판매가|가격|금액|\d\s*원|\bprice\b)/iu.test(text)||!/(?:무료\s*배송|\bfree shipping\b)/iu.test(text))return false;
 return !/(?:줄|줄\s*바꿈)(?:로|으로|을|은|는)?\s*(?:나누|나뉘|쓰|표시하|바꾸|하)?지\s*(?:마|말|않)|(?:한|1)\s*줄로\s*(?:유지|합)|\b(?:do not|don't|never)\s+(?:split|wrap|break)\b/iu.test(text);
}

export const offerReflowGuidance='Review the requested price and free-shipping block as a single copy entry. Read its source from the original, then independently transcribe each visible line of that block in the edited image, separated by a newline, in reading order. Keep the price digits, currency, labels and shipping conditions exact. The separator between the two original terms may become a line break. Requested changes to line breaks, weight and contrast of this block are allowed; judge unrelatedContentPreserved on the rest of the ad. Check the actual number of lines, placement, contrast and any requested emphasis under requestedChangesApplied. Check all unrelated lettering, the product, background and objects as usual.';

const normalize=text=>text.normalize('NFC').replace(/\s+/gu,' ').trim();
const amount=/^(?:(?:판매\s*(?:가격|가)|가격)\s*[:：]?\s*)?(?:₩\s*[\d,]+|[\d,]+\s*원)$|^(?:(?:sale\s+)?price\s*:?\s*)?\$[\d,]+(?:\.\d{2})?$/iu;
const shipping=/^(?:무료\s*배송|free shipping)$/iu;

function offerParts(value){
 const parts=value.trim().split(/\s*[·|]\s*|\r?\n/u).map(normalize);
 return parts.length===2&&amount.test(parts[0])&&shipping.test(parts[1])?parts:null;
}

export function alignOfferCopy(report){
 if(!Array.isArray(report?.copy))return report;
 const rows=report.copy;
 for(const row of rows){
  if(typeof row?.source!=='string'||typeof row.observed!=='string'||!(row.replacement===null||typeof row.replacement==='string'))return report;
 }
 const first=rows.find(row=>offerParts(row.source));
 if(!first)return report;
 const parts=offerParts(first.source);
 const group=rows.filter(row=>row.source===first.source);
 if(group.some(row=>row.replacement!==null&&normalize(row.replacement)!==normalize(first.source)&&
    normalize(row.replacement)!==normalize(parts.join(' '))))return report;
 // A separate transcription that mentions this same offer makes the grouping
 // ambiguous (for example a second price badge). Leave the original checks in force.
 if(rows.some(row=>!group.includes(row)&&[row.source,row.observed].some(s=>parts.some(part=>normalize(s).includes(part)))))return report;
 const lines=group.flatMap(row=>row.observed.split(/\r?\n/u).map(normalize));
 if(lines.length!==2||lines.some((line,index)=>line!==parts[index])){
  return {...report,requestedChangesApplied:false};
 }
 const copy=rows.filter(row=>!group.includes(row));
 copy.push({source:first.source,replacement:parts.join('\n'),observed:lines.join('\n')});
 return {...report,copy};
}

// A user retry may carry the previous reviewer's duplicate expected footer.
// Do not ask the editor to reconstruct the old one-line layout.
export function reflowRepairDifferences(differences){
 if(!Array.isArray(differences))return differences;
 const first=differences.find(item=>item?.kind==='copy'&&typeof item.expected==='string'&&offerParts(item.expected));
 if(!first)return differences;
 const parts=offerParts(first.expected);
 const group=differences.filter(item=>item?.kind==='copy'&&item.expected===first.expected);
 if(group.length!==2||group.some((row,i)=>typeof row.observed!=='string'||normalize(row.observed)!==parts[i]))return differences;
 return differences.filter(row=>!group.includes(row));
}

// The regular reviewer still validates completion, usage, refusals, product
// evidence and all independent visual checks. Adapt only its copy transcription.
export function offerReflowResponse(data){
 const message=data?.choices?.[0]?.message;
 if(typeof message?.content!=='string')return data;
 let report;
 try{report=JSON.parse(message.content);}catch{return data;}
 const aligned=alignOfferCopy(report);
 if(report!==aligned)message.content=JSON.stringify(aligned);
 return data;
}
