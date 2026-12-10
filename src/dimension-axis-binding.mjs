// Distinguish physical axis identity from projected screen length.
const axesFor={rectangular:['width','depth','height'],flat:['width','depth'],cylindrical:['width','height']};
export function normalizeAxisMeasurements(raw,specType){
 const required=Object.hasOwn(axesFor,specType)?axesFor[specType]:undefined;
 if(!required||!Array.isArray(raw)||raw.length!==required.length)throw Error('INVALID_AXIS_MEASUREMENTS');
 return required.map(axis=>{
  const entries=raw.filter(s=>(s?.axis==='diameter'&&specType==='cylindrical'?'width':s?.axis)===axis);
  const value=entries[0]?.value;
  if(entries.length!==1||entries[0].unit!=='mm'||typeof value!=='string'||!/^\d+(?:\.\d{1,8})?$/.test(value)||!(Number(value)>0&&Number(value)<=100000))throw Error('INVALID_AXIS_MEASUREMENTS');
  return {axis,value,unit:'mm'};
 });
}
const midpoint=e=>[(e.start[0]+e.end[0])/2,(e.start[1]+e.end[1])/2];
export function markedSpans(edges){
 return [...edges].sort((a,b)=>midpoint(a)[0]-midpoint(b)[0]||midpoint(a)[1]-midpoint(b)[1]).map((edge,i)=>({id:['A','B','C'][i],axis:edge.axis,start:edge.start,end:edge.end}));
}
export function validAxisAssignments(raw,specType){
 const axes=Object.hasOwn(axesFor,specType)?axesFor[specType]:undefined;
 if(!axes||!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2||typeof raw.certain!=='boolean'||!Array.isArray(raw.assignments))return false;
 if(!raw.certain)return raw.assignments.length===0;
 if(raw.assignments.length!==axes.length)return false;
 const ids=['A','B','C'].slice(0,axes.length);
 return raw.assignments.every(a=>a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).length===2&&ids.includes(a.span)&&axes.includes(a.axis))&&new Set(raw.assignments.map(a=>a.span)).size===axes.length&&new Set(raw.assignments.map(a=>a.axis)).size===axes.length;
}
export function matchesIndependentAxes(edges,audit,specType){
 if(!validAxisAssignments(audit,specType)||!audit.certain||edges.length!==axesFor[specType].length)return false;
 return markedSpans(edges).every(e=>audit.assignments.some(a=>a.span===e.id&&a.axis===e.axis));
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
// A local correction can refine a verified span, not silently move its label to another face.
export function preservesAxisSpan(original,adjusted){
 if(!original||!adjusted||original.axis!==adjusted.axis)return false;
 const length=distance(original.start,original.end),next=distance(adjusted.start,adjusted.end);
 if(length<=0||next<length*.85||next>length*1.15)return false;
 const tolerance=Math.min(.035,length*.15);
 return Math.min(Math.max(distance(original.start,adjusted.start),distance(original.end,adjusted.end)),Math.max(distance(original.start,adjusted.end),distance(original.end,adjusted.start)))<=tolerance;
}
