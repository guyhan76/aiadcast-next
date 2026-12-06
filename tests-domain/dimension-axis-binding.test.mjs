import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAxisMeasurements,validAxisAssignments,matchesIndependentAxes,preservesAxisSpan} from '../src/dimension-axis-binding.mjs';
import {projectedArrow} from '../src/dimension-landmarks.mjs';
// User's corrected axis assignment on original 1480x1536 MiniPC photo (manually selected landmarks).
// The source photo is not committed; these normalized coordinates are not AI outputs.
const point=(x,y)=>[x/1480,y/1536];
const original=[
 {axis:'width',start:point(276,1490),end:point(764,1490)},
 {axis:'depth',start:point(764,1490),end:point(1202,1486)},
 {axis:'height',start:point(1194,76),end:point(1202,1486)}
];
const dimensions=[{axis:'width',value:'206.3',unit:'mm'},{axis:'depth',value:'77.1',unit:'mm'},{axis:'height',value:'222.1',unit:'mm'}];
const audit={certain:true,assignments:[{span:'A',axis:'width'},{span:'B',axis:'depth'},{span:'C',axis:'height'}]};
test('MiniPC exact supplied values and correct left-side/front physical spans',()=>{
 assert.deepEqual(normalizeAxisMeasurements(dimensions,'rectangular'),dimensions);
 assert.equal(matchesIndependentAxes(original,audit,'rectangular'),true);
 for(const e of original){
  const arrow=projectedArrow(e.start,e.end,e.axis==='height'?-62/1480:62/1480,1480,1536);
  assert.ok(Math.abs(arrow.gap-62)<1e-8);
  assert.ok(Math.abs(Math.hypot(arrow.a[0]-arrow.start[0],arrow.a[1]-arrow.start[1])-62)<1e-8);
  assert.ok(Math.abs(Math.hypot(arrow.b[0]-arrow.end[0],arrow.b[1]-arrow.end[1])-62)<1e-8);
 }
});
test('swapped width/depth is rejected despite both spans being valid geometry',()=>{
 const reversed=original.map(e=>({...e,axis:e.axis==='width'?'depth':e.axis==='depth'?'width':e.axis}));
 assert.equal(matchesIndependentAxes(reversed,audit,'rectangular'),false);
 assert.equal(matchesIndependentAxes(original,{certain:false,assignments:[]},'rectangular'),false);
 assert.equal(validAxisAssignments({certain:true,assignments:[{span:'A',axis:'width'},{span:'A',axis:'depth'},{span:'C',axis:'height'}]},'rectangular'),false);
});
test('mirroring a photo reverses visual order but never changes physical axis identity',()=>{
 const mirrored=original.map(e=>({...e,start:[1-e.start[0],e.start[1]],end:[1-e.end[0],e.end[1]]}));
 const independent={certain:true,assignments:[{span:'A',axis:'height'},{span:'B',axis:'depth'},{span:'C',axis:'width'}]};
 assert.equal(matchesIndependentAxes(mirrored,independent,'rectangular'),true);
 assert.equal(matchesIndependentAxes(mirrored,audit,'rectangular'),false);
});
test('precision edits preserve verified span and reject axis exchange or shortened segment',()=>{
 const width=original[0],depth=original[1];
 assert.equal(preservesAxisSpan(width,{...width,start:[width.start[0]+.003,width.start[1]]}),true);
 assert.equal(preservesAxisSpan(width,{...width,start:width.end,end:width.start}),true);
 assert.equal(preservesAxisSpan(width,{...depth,axis:'width'}),false);
 assert.equal(preservesAxisSpan(width,{...width,end:[(width.start[0]+width.end[0])/2,width.end[1]]}),false);
});
test('flat and cylindrical dimensions retain distinct semantics; invalid units or duplicates rejected',()=>{
 assert.deepEqual(normalizeAxisMeasurements([{axis:'diameter',value:'20.5',unit:'mm'},{axis:'height',value:'100',unit:'mm'}],'cylindrical').map(a=>a.axis),['width','height']);
 assert.deepEqual(normalizeAxisMeasurements(dimensions.slice(0,2),'flat').map(a=>a.axis),['width','depth']);
 assert.throws(()=>normalizeAxisMeasurements([dimensions[0],dimensions[0],dimensions[2]],'rectangular'),/INVALID_AXIS/);
 assert.throws(()=>normalizeAxisMeasurements(dimensions,'constructor'),/INVALID_AXIS/);
 assert.throws(()=>normalizeAxisMeasurements([{...dimensions[0],unit:'cm'},...dimensions.slice(1)],'rectangular'),/INVALID_AXIS/);
});
