import {shoeReferenceFace} from '../server/carousel-card-policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {productEditDescriptors,productReviewPasses} from '../server/edit-product-evidence.mjs';

test('a worn product uses only the planned variant and its complementary views',()=>{
 const views=['side','top','poster','other'].map(sha256=>({sha256}));
 const referenceRoles=views.map(({sha256},index)=>({referenceId:sha256,role:index===2?'style':'subject',productGroup:index===3?2:1}));
 const request={subjectType:'physical-product',batchDirection:{referenceIds:['side','poster'],referenceRoles}};
 assert.deepEqual(productEditDescriptors(request,views),views.slice(0,2));
 assert.deepEqual(productEditDescriptors({subjectType:'physical-product'},views),views);
 assert.equal(productReviewPasses({}),false);
 assert.equal(productReviewPasses({outlineAndPanels:'match',colorsAndMaterials:'match',logoSideAndOrientation:'occluded',markingsAndPlacement:'unclear'}),false);
});

test('both worn shoes must match their own camera-facing surface',()=>{
 const report={outlineAndPanels:'match',colorsAndMaterials:'match',logoSideAndOrientation:'match',markingsAndPlacement:'match',visibleWornShoes:2};
 const front={expected:'outer',observed:'outer'};
 assert.equal(productReviewPasses({...report,shoeFaces:[front,{expected:'inner',observed:'outer'}]}),false);
 assert.equal(productReviewPasses({...report,shoeFaces:[front]}),false);
 assert.equal(productReviewPasses({...report,shoeFaces:[front,{expected:'inner',observed:'unclear'}]}),false);
 assert.equal(productReviewPasses({...report,shoeFaces:[front,{expected:'inner',observed:'inner'}]}),true);
});

test('a verified shoe photo view travels with its own reference ID only',()=>{
 assert.equal(shoeReferenceFace('[medial] small mark on inner black panel'),'medial');
 assert.equal(shoeReferenceFace('[lateral] large mark, lettering on heel'),'lateral');
 assert.equal(shoeReferenceFace('[undetermined] frontal crop'),'undetermined');
 assert.equal(shoeReferenceFace('toe faces left'),undefined);
});
