import {compareCarouselSignatures} from './carousel-evidence.mjs';

// A conservative, inexpensive review hint. It never certifies creative quality,
// rejects an output or triggers another paid generation automatically.
export function carouselBatchReview(jobs){
 const directed=jobs.filter(job=>job.carousel?.version===3&&['ready','accepted'].includes(job.state));
 if(!directed.length)return null;
 const similarPairs=[];
 for(let left=0;left<jobs.length;left++)for(let right=left+1;right<jobs.length;right++){
  const a=jobs[left],b=jobs[right];
  if(!directed.includes(a)||!directed.includes(b))continue;
  const comparison=compareCarouselSignatures(a.carousel.visualSignature,b.carousel.visualSignature);
  if(comparison.nearDuplicate)similarPairs.push({first:left+1,second:right+1,kind:comparison.exactDuplicate?'identical':'similar'});
 }
 const copyIssues=jobs.flatMap((job,index)=>job.carousel?.copyReview?[{position:index+1,reason:job.carousel.copyReview}]:[]);
 return {...(copyIssues.length?{copyIssues}:{}),version:1,method:'coarse-image-comparison',similarPairs,review:'human-review-required'};
}
