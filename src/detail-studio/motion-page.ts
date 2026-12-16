import {dataUrlBlob, stitch} from './client';
import {motionGif} from './motion-gif';

// 모션이 들어간 상세페이지 내보내기.
// 오픈마켓(스마트스토어·쿠팡·11번가 등)은 상세 설명에 이미지를 순서대로 올리는 방식이라, 영상 자리는 움직이는 이미지(GIF)로 넣는다.
// 자사몰·웹 링크용으로는 영상이 그 자리에서 재생되는 웹페이지(HTML)도 함께 만든다.
export type MotionPart = {title: string; image: string; motion?: Blob};

const pad = (n: number) => String(n).padStart(2, '0');
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]!);

export function motionPageHtml(title: string, items: {kind: 'image' | 'video'; src: string; poster?: string; alt: string}[]) {
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} 상세페이지</title>
<style>html,body{margin:0;background:#f2f2f2}main{max-width:860px;margin:0 auto;background:#fff}img,video{display:block;width:100%;height:auto;margin:0;border:0}</style>
</head><body><main>
${items.map(i => i.kind === 'image'
    ? `<img src="${esc(i.src)}" alt="${esc(i.alt)}" loading="lazy">`
    : `<video src="${esc(i.src)}"${i.poster ? ` poster="${esc(i.poster)}"` : ''} autoplay muted loop playsinline preload="metadata" aria-label="${esc(i.alt)}"></video>`).join('\n')}
</main></body></html>
`;
}

export function uploadGuide(title: string, order: string[], hasMotion: boolean) {
  return [`${title} 상세페이지`, '',
    hasMotion ? '■ 오픈마켓(스마트스토어·쿠팡·11번가 등)에 올릴 때' : '■ 쇼핑몰에 올릴 때',
    '아래 순서대로 이미지를 상세 설명에 차례로 넣어 주세요. -motion.gif 파일은 움직이는 이미지라 그대로 재생돼요.',
    ...order.map((name, i) => `${i + 1}. ${name}`), '',
    '■ 한 장으로 올리는 곳이면: 00-full.jpg (움직임 없는 긴 이미지)',
    ...(hasMotion ? ['■ 자사몰·웹 링크·미리보기: detail-page.html 을 열면 영상이 섹션 자리에서 재생돼요. 같은 폴더의 파일과 함께 올려 주세요.',
      '■ -motion.mp4 는 원본 영상이에요. 스마트스토어 대표 동영상·쇼츠·릴스에 따로 써도 좋아요.'] : []),
  ].join('\n');
}

/** 섹션 이미지 + 모션(GIF·MP4) + 웹페이지 + 올리는 순서 안내를 파일 묶음으로 만든다. */
export async function motionPageFiles(title: string, parts: MotionPart[], opts: {batch: string; html: boolean; signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void}) {
  const name = (s: string) => `aiadcast-${opts.batch}-${s}`;
  const files: File[] = [new File([await stitch(parts.map(p => p.image))], name('00-full.jpg'), {type: 'image/jpeg'})];
  const order: string[] = [], items: Parameters<typeof motionPageHtml>[1] = [];
  const total = parts.filter(p => p.motion).length;
  let done = 0;
  for (const [i, p] of parts.entries()) {
    const n = pad(i + 1), img = name(n + '.jpg');
    files.push(new File([await dataUrlBlob(p.image)], img, {type: 'image/jpeg'}));
    order.push(img); items.push({kind: 'image', src: img, alt: p.title});
    if (!p.motion) continue;
    opts.onProgress?.(done, total);
    const gif = name(n + '-motion.gif'), mp4 = name(n + '-motion.mp4');
    files.push(new File([await motionGif(p.motion, opts.signal)], gif, {type: 'image/gif'}));
    files.push(new File([p.motion], mp4, {type: 'video/mp4'}));
    order.push(gif); items.push({kind: 'video', src: mp4, alt: p.title + ' 모션'});
    opts.onProgress?.(++done, total);
  }
  if (opts.html) {
    files.push(new File([motionPageHtml(title, items)], 'detail-page.html', {type: 'text/html'}));
    files.push(new File(['﻿' + uploadGuide(title, order, total > 0)], 'upload-guide.txt', {type: 'text/plain'}));
  }
  return {files, motions: total, sections: parts.length};
}
