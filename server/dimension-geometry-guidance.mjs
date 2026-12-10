// Shared instructions for one-pass image generation and optional precision edits.
export const dimensionGeometryRule=[
 'PROJECTED DIMENSION GEOMETRY: establish the actual product silhouette and the two physical corners A and B of each complete measured span before drawing a line.',
 'For each span use one signed perpendicular offset d. The two arrow tips are A + d*n and B + d*n, where n is the unit normal of the projected edge B-A. The arrow vector must be parallel to B-A and the gap at both ends identical. Draw short perpendicular extension lines from the physical endpoints when helpful. Never shorten, extend, flatten or rotate an arrow merely to fit text.',
 'For adjoining measured faces use the same physical shared corner; their offset arrows may have distinct tips near that corner, but the perpendicular projections must meet it. Do not attach either end to a decorative platform, ground shadow, reflection, frame, or unrelated protrusion.',
 'Map width, depth and height by the actual named physical spans and source evidence, not by the screen left/right, a longest-looking edge, or a bounding box. Respect perspective: a sloping bottom edge gets a parallel sloping dimension arrow; a horizontal edge stays horizontal.',
 'Reserve clear space outside the actual product, keep the full arrows and readable exact axis names/values/units, and center labels beside their own arrows. Use consistent spacing and contrasting double-headed arrows. Move unrelated advertising copy or choose a clearer documented product viewpoint before omitting a requested span. Never guess an unsupported endpoint.'
].join(' ');

const dimensionMention=/치수|규격|가로\s*[·,/]?\s*세로|가로\s*화살표|세로\s*화살표|높이\s*화살표|\b(?:dimensions?|measurements?|dimensioning)\b/i;
const arrowMention=/화살표|치수선|규격선|\b(?:arrows?|dimension lines?|extension lines?)\b/i;
const geometryMention=/끝\s*(?:점|지점)|시작점|모서리|외곽|기울기|각도|평행|간격|위치|정렬|일치|맞지|틀리|잘못|보정|\b(?:endpoints?|corners?|edges?|slope|angle|parallel|spacing|offset|align|misalign|wrong|position|geometry)\b/i;
const keepOnly=/(?:그대로|변경하지\s*말|수정하지\s*말|유지|보존|unchanged|preserve|retain|keep|do not change)/i;
const activeChange=/(?:수정|바꿔|보정|고쳐|재배치|맞춰|맞게|일치|정렬|이동|틀리|잘못|맞지|fix|correct|adjust|align|move|reposition)/i;
export function dimensionGeometryRepairRequested(prompt){
 if(typeof prompt!=='string')return false;
 return prompt.split(/[.!?。\n;]|(?:하고|하되|그리고)\s+/).some(clause=>{
  if(!geometryMention.test(clause)||!(dimensionMention.test(clause)||arrowMention.test(clause)&&/제품|상품|모서리|\b(?:product|edge|corner)\b/i.test(clause)))return false;
  return !(keepOnly.test(clause)&&!activeChange.test(clause.replace(/(?:수정|변경)하지\s*말[^,;]*/g,'')));
 });
}
export function dimensionRepairPrompt(prompt){
 return dimensionGeometryRepairRequested(prompt)?'\nDIMENSION POSITION REPAIR: '+dimensionGeometryRule+' Correct only the requested dimension arrows, extension lines and their label positions. Preserve all existing exact values, units and axis names unless the customer explicitly requests a numerical change. Restore the background under each former annotation and never redraw the product or unrelated ad copy.':'';
}
export function dimensionRepairMaskRule(prompt){
 return dimensionGeometryRepairRequested(prompt)?' For dimension-position repair, identify the requested old arrows, both arrowheads, extension lines and associated labels, plus narrow corridors where the corrected arrows and labels will be moved. Use separate compact polygons for old and intended new positions. Include the complete moved annotation, not just its center text. Locate the actual product corners as immutable context; protect the product silhouette, all unrelated headlines, prices, logos, contact text and surrounding design. Never select the whole product or advertisement merely to move dimension lines.':'';
}
