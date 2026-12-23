// Only for the model's first-stage studio output. Never rewrite seller input,
// evidence IDs, product features, shot order or a direction submitted for export.
const compact=value=>typeof value==='string'?value.trim().replace(/[ \t\r\n]+/gu,' '):value;
function clean(obj,keys){
  if(obj && typeof obj==='object')for(const key of keys)if(Object.hasOwn(obj,key))obj[key]=compact(obj[key]);
}
const rolePurpose=new Map([['detail','material'],['use','application'],['context','context'],
  ['alternate','experience'],['finish','finish']]);

export function prepareStudioDirection(raw){
  clean(raw,['brand','item','subject','identity','lighting']);
  if(Array.isArray(raw?.sourceViews))for(const v of raw.sourceViews)clean(v,['visible']);
  const c=raw?.concept;
  if(!c)return;
  clean(c,['motif','headline']);
  if(Array.isArray(c.ideas))c.ideas=c.ideas.map(compact);
  const shots=raw.shots;
  if(!Array.isArray(shots) || !shots.length || shots.length>10)return;
  for(const s of shots){
    clean(s,['label','scene','benefit','alternative']);
    clean(s?.substitute,['label','scene','benefit']);
  }
  // The role and the layout purpose are parallel descriptions of the scene.
  // Resolve redundant metadata only when the other description is unambiguous.
  if(!shots.every(s=>s?.art && typeof s.art==='object'))return;
  const [cover,...body]=shots;
  if(cover.role==='cover' && [...rolePurpose.values(),'ingredients','evidence'].includes(cover.art.purpose))
    cover.art.purpose='opening';
  if(shots.length>=3){
    for(const [role,purpose] of [['detail','material'],['use','application']]){
      if(body.some(s=>s.role===role))continue;
      const match=body.find(s=>['alternate','context'].includes(s.role) && s.art.purpose===purpose);
      if(match)match.role=role;
    }
  }
  for(const s of body){
    if(s.art.purpose==='opening' && rolePurpose.has(s.role))s.art.purpose=rolePurpose.get(s.role);
  }
  if(shots.length>=4 && new Set(shots.map(s=>s.art.purpose)).size<3){
    for(const s of body){
      if(['context','experience'].includes(s.art.purpose) && ['detail','use'].includes(s.role))
        s.art.purpose=rolePurpose.get(s.role);
    }
  }
}
