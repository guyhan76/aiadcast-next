import {apiRequest} from '../generation-client';
import {storageNamespace} from '../beta-session';
import type {DetailPage} from './schema.ts';

export type AccountPage = {id: string; name: string; updatedAt: string; expiresAt: string};
const endpoint = '/api/membership/detail-pages';
const requestId = /^dp[0-9a-f]{32}$/;

function check(scope: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (scope === 'guest' || scope !== storageNamespace()) throw Error('SESSION_CHANGED');
}

export async function accountPages(scope: string, signal: AbortSignal): Promise<AccountPage[]> {
  check(scope, signal);
  const {pages} = await apiRequest<{pages: AccountPage[]}>(endpoint, undefined, signal);
  check(scope, signal);
  return pages.filter(p => requestId.test(p?.id) && typeof p.name === 'string' &&
    Number.isFinite(Date.parse(p.updatedAt)) && Number.isFinite(Date.parse(p.expiresAt)));
}

export async function accountPage(scope: string, id: string, signal: AbortSignal) {
  check(scope, signal);
  if (!requestId.test(id)) throw Error('NOT_FOUND');
  const {page,updatedAt} = await apiRequest<{page: DetailPage; updatedAt: string}>(endpoint + '/' + id, undefined, signal);
  check(scope, signal);
  if (!Number.isFinite(Date.parse(updatedAt)) || page?.projectId !== id || !page.product?.offer || !Array.isArray(page.images) ||
      !Array.isArray(page.blocks) || !page.blocks.length) throw Error('INVALID_DETAIL_PAGE_REQUEST');
  return {page,updatedAt};
}
