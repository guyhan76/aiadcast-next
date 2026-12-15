import {draftPattern, interruptedCampaign} from './interrupted-campaign.ts';
import type {CampaignDirection} from './campaign.ts';
import {apiRequest, verifiedArtifact, type GenerationJob} from '../generation-client';
import {storageNamespace} from '../beta-session';
import type {DetailPage} from './schema.ts';

export type AccountPage = {id: string; name: string; updatedAt: string; expiresAt: string; count?: number; requested?: number};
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
    return {page:interruptedCampaign(id,direction,sources), updatedAt:summary.updatedAt};
  }
  if (!requestId.test(id)) throw Error('NOT_FOUND');
  const {page,updatedAt} = await apiRequest<{page: DetailPage; updatedAt: string}>(endpoint + '/' + id, undefined, signal);
  check(scope, signal);
  if (!Number.isFinite(Date.parse(updatedAt)) || page?.projectId !== id || !page.product?.offer || !Array.isArray(page.images) ||
      !Array.isArray(page.blocks) || !page.blocks.length) throw Error('INVALID_DETAIL_PAGE_REQUEST');
  return {page,updatedAt};
}
