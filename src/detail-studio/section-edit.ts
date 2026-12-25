import {apiRequest} from '../generation-client';
import {photoJpeg} from '../motion-ad-create';
import {posterRoles, splitPoster, type PosterRole} from '../motion-poster';
import {applyEdits, drawEdited, hasEdits, type PosterEdits} from '../poster-edits';
import type {EditorSource} from '../PosterEditor';
import {hex, type SectionSplit, type StudioShot} from './client';

// 상세페이지 섹션의 글자를 고객이 직접 고친다. AI는 글자 자리와 글자 없는 배경을 한 번만 찾아 주고(무료),
// 고친 글자는 이 기기에서 다시 그린다. 손대지 않은 곳은 원본 픽셀 그대로다.

/** 지금 이미지에 맞는 나눈 결과. 섹션을 다시 만들었으면 쓰지 않는다. */
export function splitFor(shot: StudioShot): SectionSplit | undefined {
  return shot.split && shot.image && (shot.image === shot.split.base || shot.image === shot.split.result) ? shot.split : undefined;
}
export async function splitSection(image: string, signal: AbortSignal): Promise<SectionSplit> {
  const {proposal} = await apiRequest<{proposal: unknown}>('/api/motion-ads/proposals',
    {mode: 'text-split', kind: 'page', requestId: 'mpr' + hex(16), image: await photoJpeg(image, 1792, 1_850_000)}, AbortSignal.any([signal, AbortSignal.timeout(150_000)]));
  const p = proposal as Partial<SectionSplit> | undefined, unit = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1;
  const blocks = (Array.isArray(p?.blocks) ? p.blocks : []).filter(b => posterRoles.includes(b?.role as PosterRole) && typeof b.text === 'string' && [b.x, b.y, b.w, b.h].every(unit));
  if (typeof p?.plate !== 'string' || !p.plate.startsWith('data:image/jpeg;base64,') || !blocks.length) throw Error('TEXT_SPLIT_FAILED');
  const {naturalWidth: width, naturalHeight: height} = await load(image);
  return {base: image, plate: p.plate, width, height, blocks};
}
const load = async (src: string) => { const i = new Image(); i.src = src; await i.decode(); return i; };
export async function sectionSource(split: SectionSplit): Promise<EditorSource & {base: HTMLImageElement}> {
  const [base, plate] = await Promise.all([load(split.base), load(split.plate)]);
  return {base, plate, logo: [], layers: splitPoster(base, plate, split.blocks, true)};
}
export async function bakeSection(split: SectionSplit, edits: PosterEdits): Promise<string> {
  if (!hasEdits(edits)) return split.base;
  const {base, layers} = await sectionSource(split), c = document.createElement('canvas');
  c.width = split.width; c.height = split.height;
  const g = c.getContext('2d');
  if (!g) throw Error('SHORTFORM_CANVAS');
  drawEdited(g, base, layers, await applyEdits(layers, edits, c.width, c.height, split.blocks.map(b => b.text)), edits);
  return c.toDataURL('image/jpeg', .94);
}
