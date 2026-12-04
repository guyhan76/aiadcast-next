import {test} from 'node:test';import assert from 'node:assert/strict';
import {newProject} from '../src/model.ts';
import {acceptedEditSourceMatches,isEditableReferencedProduct} from '../src/selective-source.ts';
import {completeAdKey} from '../src/complete-ad.ts';
import {generatedCompatibilityKey} from '../src/generated.ts';
import {generationSourceHash} from '../src/generation-input.ts';
function fixture(){
 const p=newProject();p.generation.mode='creative';p.dimensions.visible=false;
 const hash='a'.repeat(64),asset={name:'ad.png',data:'data:image/png;base64,AA==',sha256:hash,width:1080,height:1920};
 p.generated={jobId:'accepted-job',mode:'creative',role:'creative',sourceHash:generationSourceHash(p),asset,model:'fixture',createdAt:new Date().toISOString(),specificationKey:generatedCompatibilityKey(p),composition:'complete-ad',compositionKey:completeAdKey(p)};
 const job={id:p.generated.jobId,projectId:p.id,state:'accepted',mode:'creative',sourceHash:p.generated.sourceHash,composition:'complete-ad',compositionKey:completeAdKey(p),artifactId:hash,artifact:{id:hash,sha256:hash,dataUrl:asset.data,width:1080,height:1920,role:'creative'}};
 return {p,job};
}
test('accepted edit uses only the exact saved job, project and verified artifact identity',()=>{
 const {p,job}=fixture();assert.equal(acceptedEditSourceMatches(p,job),true);
 for(const change of [{id:'different-job'},{projectId:'another-image'},{state:'ready'},{mode:'original'},{artifactId:'b'.repeat(64)},{sourceHash:'b'.repeat(64)},{compositionKey:'changed'},{artifact:{...job.artifact,width:941}},{artifact:null}])assert.equal(acceptedEditSourceMatches(p,{...job,...change}),false);
});
test('local text overlays and unverified input changes cannot edit a stale saved source',()=>{
 const {p,job}=fixture();for(const change of [{textEdit:{}},{exactTextVersion:1},{productName:'Changed product'}])assert.equal(acceptedEditSourceMatches({...p,...change},job),false);
});

for (const carousel of [true, false]) test(`a ${carousel?'carousel':'one-page'} product opens its own stored job for editing`,()=>{
 const {p,job}=fixture();
 p.storyCarousel=carousel;p.format='9:16';
 p.product={...p.generated.asset,sha256:'b'.repeat(64)};
 p.generated.sourceHash=job.sourceHash=generationSourceHash(p);
 p.generated.specificationKey=generatedCompatibilityKey(p);
 p.generated.compositionKey=job.compositionKey=completeAdKey(p);
 assert.equal(isEditableReferencedProduct(p),true);
 const ready={...job,state:'ready',creditUnit:'credit-v2'};
 assert.equal(acceptedEditSourceMatches(p,ready,true),true);
 assert.equal(acceptedEditSourceMatches(p,{...ready,creditUnit:'legacy-ticket',creditCost:1},true),false);
 assert.equal(acceptedEditSourceMatches(p,{...ready,projectId:'wrong-card'},true),false);
 assert.equal(isEditableReferencedProduct({...p,textEdit:{layers:[]}}),false);
 const parent={jobId:'prior-card',projectId:'prior-project',artifactId:'c'.repeat(64)};
 p.generated.editParent=parent;
 const edited={...job,sourceHash:parent.artifactId,selectiveEdit:{sourceJobId:parent.jobId,sourceProjectId:parent.projectId,sourceHash:parent.artifactId}};
 assert.equal(acceptedEditSourceMatches(p,edited),true);
 assert.equal(acceptedEditSourceMatches(p,{...edited,selectiveEdit:{...edited.selectiveEdit,sourceHash:job.artifactId}}),false);
});
