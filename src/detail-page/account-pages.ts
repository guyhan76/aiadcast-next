import {draftPattern, interruptedCampaign} from './interrupted-campaign.ts';
import type {CampaignDirection} from './campaign.ts';
import {apiRequest, verifiedArtifact, type GenerationJob} from '../generation-client';
import {storageNamespace} from '../beta-session';
import type {DetailPage} from './schema.ts';

export type AccountPage = {id: string; name: string; updatedAt: string; expiresAt: string; count?: number; requested?: number; resumeCount?: number};
const endpoint = '/api/membership/detail-pages';
const requestId = /^dp[0-9a-f]{32}$/;

function check(scope: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (scope === 'guest' || scope !== storageNamespace()) throw Error('SESSION_CHANGED');
}

export async function accountPages(scope: string, signal: AbortSignal): Promise<AccountPage[]> {
  check(scope, signal);
  const {pages, drafts=[]} = await apiRequest<{pages: AccountPage[]; drafts?: AccountPage[]}>(endpoint, undefined, signal);
  check(scope, signal);
  return [...pages.filter(p=>requestId.test(p?.id)),...drafts.filter(p=>draftPattern.test(p?.id) && p.count && p.count>0 && p.requested && p.requested>p.count && p.requested<=10)]
    .filter(p => typeof p.name === 'string' &&
    Number.isFinite(Date.parse(p.updatedAt)) && Number.isFinite(Date.parse(p.expiresAt)));
}

export async function accountPage(scope: string, id: string, signal: AbortSignal) {
  check(scope, signal);
  if (draftPattern.test(id)) {
    type Draft = {summary:AccountPage; images:{id:string; hash:string}[]; direction:CampaignDirection};
    const {draft} = await apiRequest<{draft:Draft}>(endpoint+'/'+id,undefined,signal);
    check(scope,signal);
    const {summary,images,direction}=draft;
    if (summary.id!==id || !Number.isFinite(Date.parse(summary.updatedAt)) || images.length!==summary.count ||
        images.length!==direction.shots.length || !images.length || images.length>10) throw Error('INVALID_DETAIL_DRAFT');
    const sources:string[]=[];
    for (const image of images) {
      check(scope,signal);
      if (!/^[a-zA-Z0-9_-]{8,100}$/.test(image.id)) throw Error('INVALID_DETAIL_DRAFT');
      const {job}=await apiRequest<{job:GenerationJob}>('/api/generations/'+image.id,undefined,signal);
      check(scope,signal);
      if (job.id!==image.id || job.state!=='accepted' || job.artifact?.role!=='creative' ||
          job.artifactId!==image.hash) throw Error('INVALID_DETAIL_DRAFT');
      sources.push((await verifiedArtifact(job)).data);
    }
    check(scope,signal);
    const page=interruptedCampaign(id,direction,sources);
    if(summary.resumeCount && summary.resumeCount===summary.requested && Number.isInteger(summary.resumeCount) &&
       summary.resumeCount>sources.length && summary.resumeCount<=10) page.resumeCount=summary.resumeCount;
    return {page, updatedAt:summary.updatedAt};
  }
  if (!requestId.test(id)) throw Error('NOT_FOUND');
  const {page,updatedAt} = await apiRequest<{page: DetailPage; updatedAt: string}>(endpoint + '/' + id, undefined, signal);
  check(scope, signal);
  if (!Number.isFinite(Date.parse(updatedAt)) || page?.projectId !== id || !page.product?.offer || !Array.isArray(page.images) ||
      !Array.isArray(page.blocks) || !page.blocks.length) throw Error('INVALID_DETAIL_PAGE_REQUEST');
  return {page,updatedAt};
}

// Fetch only the primary product views bound to this signed-in member's
// interrupted order. Preparing a larger order never starts generation.
export async function resumeSources(scope:string, page:DetailPage, signal:AbortSignal) {
  check(scope,signal);
  if (!draftPattern.test(page.projectId)) throw Error('INVALID_DETAIL_DRAFT');
  if(page.resumeDirection && page.resumeCount && page.input?.photos?.length &&
    page.resumeDirection.shots.length===page.images.length && page.images.length<page.resumeCount &&
    page.resumeCount<=10 && page.input.photos.every(p=>p.src?.startsWith('data:image/'))){
    return {direction:page.resumeDirection,photos:page.input.photos.map((p,i)=>({...p,id:'p'+(i+1),src:p.src!}))};
  }
  const url=endpoint+'/'+page.projectId;
  type Resume={summary:AccountPage; sourceSlots?:number[]; sources:string[]; images:{hash:string}[]; direction:CampaignDirection};
  const {draft}=await apiRequest<{draft:Resume}>(url,undefined,signal);
  check(scope,signal);
  const {sources,images,direction,summary}=draft;
  if (summary.id!==page.projectId || !images.length || images.length!==page.images.length ||
      (page.resumeCount ? (summary.resumeCount!==page.resumeCount || summary.requested!==page.resumeCount ||
        page.resumeCount<=images.length || page.resumeCount>10) : images.length!==3) ||
      direction.shots.length!==images.length || !sources?.length || sources.length>10) throw Error('INVALID_DETAIL_DRAFT');
  for (const [i,image] of page.images.entries()) {
    if (image.role!=='scene' || !image.src.startsWith('data:image/')) throw Error('INVALID_DETAIL_DRAFT');
    const bytes=await (await fetch(image.src,{signal})).arrayBuffer();
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    if(Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')!==images[i].hash)
      throw Error('INVALID_DETAIL_DRAFT');
  }
  const photos:{id:string;src:string}[]=[];
  for (const [i,hash] of sources.entries()) {
    check(scope,signal);
    const {artifact}=await apiRequest<{artifact:GenerationJob['artifact']}>(url+'/source/'+i,undefined,signal);
    check(scope,signal);
    const asset=await verifiedArtifact({id:'source-'+i,artifactId:hash,artifact});
    photos.push({id:'p'+(i+1),src:asset.data});
  }
  check(scope,signal);
  // The server's originals are deduplicated and ordered by first use.
  // Bind each prefix shot to its actual primary, not an old upload index.
  const slots=draft.sourceSlots;
  direction.shots=direction.shots.map((shot,i)=>{
    const index=slots?.[i]??Math.min(i,photos.length-1);
    if(!Number.isInteger(index) || !photos[index])throw Error('INVALID_DETAIL_DRAFT');
    return {...shot,views:['p'+(index+1)]};
  });
  return {direction,photos};
}
