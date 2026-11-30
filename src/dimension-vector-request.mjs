// The ordinary precision editor offers this editable, position-only instruction.
const names={ko:{width:'가로',depth:'세로',height:'높이',diameter:'지름'},en:{width:'Width',depth:'Depth',height:'Height',diameter:'Diameter'}};
const intro={ko:'규격선 위치만 수정해주세요. 제품 모서리 양 끝과 평행하게 배치하고 상품과 나머지 광고는 그대로 유지해주세요.',en:'Correct dimension positions only. Align the full arrows with the actual product edges and preserve the product and all other artwork.'};
const hint={ko:'가로는 긴 측면 전체, 세로는 단자가 있는 좁은 전면 전체입니다.',en:'Width is the full long side; depth is the full narrow front face with the ports.'};
export function buildVectorRepairPrompt(locale,measurements,knownView=false){
 if(!names[locale]||!Array.isArray(measurements))return '';
 const value=measurements.map(m=>names[locale][m.axis]+' '+m.value+' '+m.unit).join(' / ');
 const text=intro[locale]+'\n'+(locale==='ko'?'규격: ':'Dimensions: ')+value+(knownView?'\n'+hint[locale]:'');
 return parseVectorRepairPrompt(text)?text:'';
}
export function parseVectorRepairPrompt(prompt){
 if(typeof prompt!=='string'||prompt.length>1000)return null;
 const lines=prompt.trim().split('\n'),locale=Object.keys(intro).find(l=>lines[0]===intro[l]);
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
