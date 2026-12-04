import type {Project} from './model.ts';
import type {GenerationJob} from './generation-client.ts';
import {completeAdKey} from './complete-ad.ts';
import {getImageFormat} from './formats.ts';
import {isServiceCategory} from './product.ts';
import {hasUsableCreative} from './generated.ts';

export function isEditableCarouselProduct(project:Project):boolean {
 const generated=project.generated;
 if(!project.storyCarousel||!generated||!project.product||isServiceCategory(project.productProfile.category)||
    !hasUsableCreative(project)||generated.composition!=='complete-ad'||generated.dimensionDisplay||project.textEdit||
    project.exactTextVersion||project.dimensionControl||project.dimensionAnnotation&&project.dimensionAnnotation.mode!=='none')return false;
 const size=getImageFormat(project.format);
 return size.width*generated.asset.height===size.height*generated.asset.width;
}

export function acceptedEditSourceMatches(project:Project,job:GenerationJob,allowReady=false):boolean {
 const generated=project.generated;
 const parent=generated?.editParent;
 const sourceMatches=parent&&isEditableCarouselProduct(project)
   ?job?.selectiveEdit?.sourceJobId===parent.jobId&&job.selectiveEdit.sourceHash===parent.artifactId&&job.selectiveEdit.sourceProjectId===parent.projectId&&job.sourceHash===parent.artifactId
   :job?.sourceHash===generated?.sourceHash;
 return !!generated&&hasUsableCreative(project)&&!!job&&job.id===generated.jobId&&job.projectId===project.id&&(job.state==='accepted'||allowReady&&job.state==='ready'&&(job.creditUnit==='credit-v2'||job.creditPolicy==='admin-unlimited'||job.creditCost===0))&&job.mode===generated.mode
  &&job.composition==='complete-ad'&&job.compositionKey===completeAdKey(project)&&sourceMatches
  &&job.artifactId===generated.asset.sha256&&job.artifact?.sha256===generated.asset.sha256&&job.artifact.id===generated.asset.sha256
  &&job.artifact.width===generated.asset.width&&job.artifact.height===generated.asset.height
  &&!job.inputMode&&!job.dimensionDisplay&&!job.planarReport&&!project.textEdit&&!project.exactTextVersion
  &&(!project.dimensionAnnotation||project.dimensionAnnotation.mode==='none');
}
