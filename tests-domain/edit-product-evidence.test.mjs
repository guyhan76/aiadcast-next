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
