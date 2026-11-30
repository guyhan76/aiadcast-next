export type VectorMeasure={axis:'width'|'depth'|'height'|'diameter';value:string;unit:'mm'|'cm'|'inch';label?:string};
export function buildVectorRepairPrompt(locale:string,measurements:VectorMeasure[],knownView?:boolean):string;
export function parseVectorRepairPrompt(prompt:unknown):{locale:'ko'|'en';measurements:(VectorMeasure&{label:string})[];knownView:boolean}|null;
