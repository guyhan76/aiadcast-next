import {paintManualDimensions} from '../src/manual-dimension-render.ts';
import {annotationIncomplete,manualBaseExport} from '../src/dimension-annotation.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newProject,exportErrors} from '../src/model.ts';
import {freshManualPlacement,manualSnapshot,manualPlan,manualIncomplete,parseManualPlacement} from '../src/manual-dimensions.ts';
function fixture(mode='main'){
 const p=newProject();p.format='1:1';p.locale='ko';p.generation.mode='creative';p.dimensions={...p.dimensions,width:'364',depth:'266',height:'30.23',displayUnit:'mm'};p.dimensionAnnotation={method:'manual',mode,snapshot:''};p.generated={asset:{sha256:'a'.repeat(64),data:'data:image/png;base64,AA==',width:1000,height:1000},composition:'complete-ad',compositionKey:JSON.stringify({manualDimensionBase:true}),role:'creative'};
 const m=freshManualPlacement(p);m.axes={width:{start:[.25,.6],end:[.7,.6],offset:.06},depth:{start:[.7,.6],end:[.8,.35],offset:.06},height:{start:[.25,.6],end:[.25,.3],offset:-.06}};m.clearBase=true;m.confirmed=true;if(mode==='inset'){m.crop=[.2,.2,.65,.5];m.inset=[.2,.1,.65,.75];}p.dimensionAnnotation.manual=m;return p;
}
test('new placement guesses no product coordinates and cannot be exported',()=>{const p=fixture(),m=freshManualPlacement(p);assert.deepEqual(m.axes,{});assert.equal(m.confirmed,false);p.dimensionAnnotation.manual=m;assert.ok(manualIncomplete(p));});
test('main overlay keeps exact values and joins both physical endpoints to offset arrows',()=>{const p=fixture(),plan=manualPlan(p,p.dimensionAnnotation.manual);assert.deepEqual(plan.planned.map(e=>e.text),['364 mm','266 mm','30.23 mm']);for(const edge of plan.planned){assert.notDeepEqual(edge.start,edge.a);assert.notDeepEqual(edge.end,edge.b);assert.ok(Math.abs((edge.end[0]-edge.start[0])-(edge.b[0]-edge.a[0]))<1e-8);assert.ok(Math.abs((edge.end[1]-edge.start[1])-(edge.b[1]-edge.a[1]))<1e-8);}assert.equal(manualIncomplete(p),null);});
test('unit conversion preserves stored measurements and fractional label',()=>{const p=fixture();p.dimensions.displayUnit='cm';p.dimensionAnnotation.manual.snapshot=manualSnapshot(p);assert.deepEqual(manualPlan(p,p.dimensionAnnotation.manual).planned.map(e=>e.text),['36.4 cm','26.6 cm','3.023 cm']);assert.equal(p.dimensions.height,'30.23');});
test('source, size, unit, layout and output changes invalidate the confirmation',()=>{for(const mutate of [p=>p.generated.asset.sha256='b'.repeat(64),p=>p.dimensions.depth='267',p=>p.dimensions.displayUnit='cm',p=>p.dimensionAnnotation.mode='inset',p=>p.format='9:16',p=>p.generated.compositionKey=JSON.stringify({manualDimensionBase:true,newInput:true})]){const p=fixture();mutate(p);assert.ok(manualIncomplete(p));assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/SOURCE_CHANGED/);}});
test('stored baked AI arrows never become a clean base',()=>{const p=fixture();p.generated.dimensionDisplay={method:'ai'};assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/SOURCE_CHANGED/);delete p.generated.dimensionDisplay;p.generated.compositionKey='{}';p.dimensionAnnotation.manual.snapshot=manualSnapshot(p);assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/CLEAN_BASE_REQUIRED/);});
test('out of bounds, degenerate and overlapping geometry cannot be confirmed',()=>{let p=fixture();p.dimensionAnnotation.manual.axes.width={start:[.25,.9],end:[.7,.9],offset:.25};assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/OUT_OF_BOUNDS|LABEL_COLLISION/);p=fixture();p.dimensionAnnotation.manual.axes.width.end=[.25,.6];assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/TOO_SHORT/);p=fixture();p.dimensionAnnotation.manual.axes.depth=structuredClone(p.dimensionAnnotation.manual.axes.width);assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/LABEL_COLLISION/);});
test('inset uses user-selected crop and uniform mapping without stretching product',()=>{const p=fixture('inset'),plan=manualPlan(p,p.dimensionAnnotation.manual),crop=p.dimensionAnnotation.manual.crop;assert.ok(plan.inset);assert.ok(Math.abs(plan.inset[2]/plan.inset[3]-crop[2]/crop[3])<1e-9);assert.equal(manualIncomplete(p),null);p.dimensionAnnotation.manual.axes.width.start=[.1,.6];assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/OUTSIDE_CROP/);});
test('inset has no guessed crop; unconfirmed clean base blocks export',()=>{const p=fixture('inset');delete p.dimensionAnnotation.manual.crop;assert.throws(()=>manualPlan(p,p.dimensionAnnotation.manual),/CROP_REQUIRED/);const q=fixture();q.dimensionAnnotation.manual.clearBase=false;assert.ok(manualIncomplete(q));q.dimensionAnnotation.manual.clearBase=true;q.dimensionAnnotation.manual.confirmed=false;assert.ok(manualIncomplete(q));});
test('parser accepts partial user edits but strips unknown fields and rejects invalid points',()=>{const p=fixture(),m=p.dimensionAnnotation.manual;const copied=parseManualPlacement({...m,private:'not stored',axes:{width:{start:[.3,.4],offset:0,private:'ignored'}}});assert.deepEqual(copied.axes,{width:{start:[.3,.4],offset:0}});assert.equal(copied.private,undefined);assert.throws(()=>parseManualPlacement({...m,axes:{width:{start:[-1,.5],offset:0}}}),/INVALID/);assert.throws(()=>parseManualPlacement({...m,axes:{width:{start:[.5,.5],offset:NaN}}}),/INVALID/);});
test('flat and cylindrical products require only their actual axes',()=>{for(const [specType,expected] of [['flat',['width','depth']],['cylindrical',['width','height']]]){const p=fixture();p.productProfile.specType=specType;p.dimensionAnnotation.manual.snapshot=manualSnapshot(p);assert.deepEqual(manualPlan(p,p.dimensionAnnotation.manual).planned.map(e=>e.axis),expected);}});

test('explicit base export bypasses only unfinished manual placement without mutating saved data',()=>{
 const p=fixture();p.dimensionAnnotation.manual.confirmed=false;const before=JSON.stringify(p),missing=annotationIncomplete(p);assert.equal(manualBaseExport(p),true);
 const strict=exportErrors(p),base=exportErrors(p,true);assert.ok(strict.includes(missing));assert.deepEqual(base,strict.filter(e=>e!==missing));assert.ok(base.length>0,'invalid artifact/source guards remain');assert.equal(JSON.stringify(p),before);
 p.dimensionAnnotation.manual.confirmed=true;assert.equal(manualBaseExport(p),false);assert.deepEqual(exportErrors(p,true),exportErrors(p));
 p.dimensionAnnotation.method='verified';assert.equal(manualBaseExport(p),false);assert.deepEqual(exportErrors(p,true),exportErrors(p));
});

test('final export paints high-contrast arrow and numeric label strokes without opaque label boxes',async()=>{
 const p=fixture(),strokes=[],fills=[],labels=[],paths=[],ctx={
  save(){},restore(){},translate(){},beginPath(){paths.push([]);},moveTo(...pt){paths.at(-1).push(pt);},lineTo(...pt){paths.at(-1).push(pt);},closePath(){},
  stroke(){strokes.push([this.strokeStyle,this.lineWidth]);},fill(){fills.push(this.fillStyle);},
  strokeText(text){labels.push(['outline',text,this.strokeStyle]);},fillText(text){labels.push(['fill',text,this.fillStyle]);},
  fillRect(){throw Error('opaque label box');}
 };
 await paintManualDimensions({getContext:()=>ctx},p);
 assert.ok(strokes.some(([color,width])=>color==='#fff'&&width>=3.5));
 assert.ok(strokes.some(([color])=>color==='rgba(0,0,0,.88)'));
 assert.equal(fills.filter(c=>c==='#fff').length,6);
 assert.deepEqual(labels.filter(l=>l[0]==='fill').map(l=>l[1]),['364 mm','266 mm','30.23 mm']);
 assert.ok(labels.filter(l=>l[0]==='fill').every(l=>l[2]==='#fff'));
 const plan=manualPlan(p,p.dimensionAnnotation.manual);for(const e of plan.planned)assert.ok(paths.some(path=>path.length===2&&JSON.stringify(path)===JSON.stringify([e.a,e.b])));
});
