import type {Project} from './model';
import {dimensionAxes} from './product';
import {dimensionUnit,fromMillimeters,validMillimeters} from './dimension-units';
import {approvedReference} from './reference-span-registration.mjs';
import {buildVectorRepairPrompt,type VectorMeasure} from './dimension-vector-request.mjs';
export function dimensionVectorPrompt(project:Project){
 if(project.dimensionAnnotation?.mode!=='main'&&project.dimensionAnnotation?.mode!=='inset')return undefined;
 const axes=dimensionAxes(project.productProfile),unit=dimensionUnit(project.dimensions.displayUnit);
 if(!axes.length||axes.some(a=>!validMillimeters(project.dimensions[a])))return undefined;
 const measurements:VectorMeasure[]=axes.map(a=>({axis:a==='width'&&project.productProfile.specType==='cylindrical'?'diameter':a,value:fromMillimeters(project.dimensions[a],unit),unit}));
 const source=project.product;
 const knownView=!!source&&approvedReference(source.sha256,project.productProfile.specType,[project.dimensions.width,project.dimensions.depth,project.dimensions.height],source.width/source.height);
 return buildVectorRepairPrompt(project.locale,measurements,knownView)||undefined;
}
