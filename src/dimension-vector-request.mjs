// The ordinary precision editor offers this editable, position-only instruction.
const names={ko:{width:'가로',depth:'세로',height:'높이',diameter:'지름'},en:{width:'Width',depth:'Depth',height:'Height',diameter:'Diameter'}};
const legacyIntro={ko:'규격선 위치만 수정해주세요. 제품 모서리 양 끝과 평행하게 배치하고 상품과 나머지 광고는 그대로 유지해주세요.',en:'Correct dimension positions only. Align the full arrows with the actual product edges and preserve the product and all other artwork.'};
const intro={ko:'규격을 수정해주세요. 상품과 나머지 광고는 그대로 유지해주세요.',en:'Correct the dimensions. Preserve the product and all other artwork.'};
const labelIntro={ko:'규격 숫자만 변경해주세요. 기존 화살표와 제품 및 나머지 광고는 그대로 유지해주세요.',en:'Change the dimension values only. Keep the existing arrows, product and all other artwork unchanged.'};
const oldPrefix={ko:'기존 규격: ',en:'Original dimensions: '};
const hint={ko:'가로는 긴 측면 전체, 세로는 단자가 있는 좁은 전면 전체입니다.',en:'Width is the full long side; depth is the full narrow front face with the ports.'};
export function buildVectorRepairPrompt(locale,measurements,knownView=false){
 if(!names[locale]||!Array.isArray(measurements))return '';
 const value=measurements.map(m=>names[locale][m.axis]+' '+m.value+' '+m.unit).join(' / ');
 const text=intro[locale]+'\n'+(locale==='ko'?'규격: ':'Dimensions: ')+value+(knownView?'\n'+hint[locale]:'');
 return parseVectorRepairPrompt(text)?text:'';
}
function parsePositionPrompt(prompt){
 if(typeof prompt!=='string'||prompt.length>1000)return null;
 const lines=prompt.trim().split('\n'),locale=Object.keys(intro).find(l=>lines[0]===intro[l]||lines[0]===legacyIntro[l]);
 if(!locale||![2,3].includes(lines.length)||lines.length===3&&lines[2]!==hint[locale])return null;
 const prefix=locale==='ko'?'규격: ':'Dimensions: ';
 if(!lines[1].startsWith(prefix))return null;
 const segments=lines[1].slice(prefix.length).split(' / '),measurements=[];
 for(const segment of segments){
  const m=/^([^ ]+) (\d+(?:\.\d{1,10})?) (mm|cm|inch)$/.exec(segment);
  if(!m)return null;
  const axis=Object.keys(names[locale]).find(k=>names[locale][k]===m[1]),mm=Number(m[2])*(m[3]==='cm'?10:m[3]==='inch'?25.4:1);
  if(!axis||!(mm>0&&mm<=100000))return null;
  measurements.push({axis,value:m[2],unit:m[3],label:m[1]});
 }
 const axes=measurements.map(m=>m.axis).join(',');
 if(!['width,depth,height','width,depth','diameter,height'].includes(axes)||new Set(measurements.map(m=>m.unit)).size!==1)return null;
 return {locale,measurements,knownView:lines.length===3};
}

const same=(a,b)=>a.axis===b.axis&&Number(a.value)===Number(b.value)&&a.unit===b.unit;
const dimensionLine=(locale,measurements)=>(locale==='ko'?'규격: ':'Dimensions: ')+measurements.map(m=>names[locale][m.axis]+' '+m.value+' '+m.unit).join(' / ');
function labelPrompt(before,after){
 if(!before||!after||before.locale!==after.locale||before.measurements.length!==after.measurements.length||!before.measurements.every((m,i)=>m.axis===after.measurements[i].axis)||before.measurements.every((m,i)=>same(m,after.measurements[i])))return '';
 const l=after.locale;
 return labelIntro[l]+'\n'+dimensionLine(l,after.measurements)+'\n'+oldPrefix[l]+dimensionLine(l,before.measurements).split(': ')[1];
}
export function parseVectorRepairPrompt(prompt){
 const position=parsePositionPrompt(prompt);if(position)return position;
 if(typeof prompt!=='string'||prompt.length>1000)return null;
 const lines=prompt.trim().split('\n'),locale=Object.keys(labelIntro).find(l=>lines[0]===labelIntro[l]);
 if(!locale||lines.length!==3||!lines[2].startsWith(oldPrefix[locale]))return null;
 const after=parsePositionPrompt(intro[locale]+'\n'+lines[1]);
 const before=parsePositionPrompt(intro[locale]+'\n'+(locale==='ko'?'규격: ':'Dimensions: ')+lines[2].slice(oldPrefix[locale].length));
 if(!labelPrompt(before,after))return null;
 return {...after,mode:'labels',previous:before.measurements};
}
// Only unambiguous numeric-only changes are converted. A new instruction
// about arrows/pose/price stays a free-form edit, not a silently narrowed one.
function simpleValues(prompt,before){
 if(!before||typeof prompt!=='string'||prompt.length>500)return null;
 const locale=before.locale,pattern=locale==='ko'?/(가로|세로|높이|지름)\s*[:=]?\s*(\d+(?:\.\d{1,10})?)\s*(mm|cm|inch)(?![a-z])/gi:/(Width|Depth|Height|Diameter)\s*[:=]?\s*(\d+(?:\.\d{1,10})?)\s*(mm|cm|inch)(?![a-z])/gi;
 const matches=[...prompt.matchAll(pattern)];if(!matches.length)return null;
 let rest=prompt.replace(pattern,' ').replace(/[\s/,.·:;!?。]/g,'');
 rest=locale==='ko'?rest.replace(/(?:기존규격|규격값|규격|숫자|수치|만|을|를|은|는|로|으로|변경해주세요|변경해줘|수정해주세요|수정해줘|바꿔주세요|바꿔줘|변경|수정|해주세요|해줘|그리고)/g,''):rest.replace(/(?:change|correct|update|set|dimensions?|measurements?|values?|only|to|and|please)/gi,'');
 if(rest)return null;
 const updates=new Map();
 for(const [,name,value,unit] of matches){
  const axis=Object.keys(names[locale]).find(k=>names[locale][k].toLowerCase()===name.toLowerCase());
  if(!axis||updates.has(axis)||!before.measurements.some(m=>m.axis===axis))return null;
  updates.set(axis,{axis,value,unit:unit.toLowerCase()});
 }
 const measurements=before.measurements.map(m=>updates.get(m.axis)??m);
 // Explicit partial unit changes do not guess the units of untouched labels.
 return parsePositionPrompt(intro[locale]+'\n'+dimensionLine(locale,measurements));
}
export function resolveDimensionEditPrompt(initialPrompt,prompt){
 const before=parsePositionPrompt(initialPrompt),after=parsePositionPrompt(prompt)??simpleValues(prompt,before);
 const numeric=labelPrompt(before,after);if(numeric)return numeric;
 if(before&&typeof prompt==='string'&&/^(?:규격선|치수선|규격|치수)\s*(?:의\s*)?위치(?:를|만)?\s*(?:제품\s*)?(?:모서리(?:에|와)\s*)?(?:맞춰줘|맞춰주세요|수정해줘|수정해주세요|보정해줘|보정해주세요)[.!]?$/u.test(prompt.trim()))return buildVectorRepairPrompt(before.locale,before.measurements,before.knownView);
 return prompt;
}
