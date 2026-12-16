import {applyPalette, GIFEncoder, quantize} from 'gifenc';

// 섹션 모션 영상(MP4)을 오픈마켓 상세페이지에 올릴 수 있는 움직이는 이미지(GIF)로 바꾼다.
// 스마트스토어·쿠팡 등은 상세 설명에 영상 대신 GIF를 넣는 방식이 가장 넓게 통하므로, 한 장당 용량 한도 아래로 맞춘다.
export const GIF_MAX_BYTES = 9_500_000;
const TRIES: [number, number][] = [[640, 8], [560, 8], [480, 8], [420, 7], [360, 6]];

async function frames(video: Blob, width: number, fps: number, signal?: AbortSignal) {
  const url = URL.createObjectURL(video), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise<void>((ok, fail) => { v.onloadeddata = () => ok(); v.onerror = () => fail(Error('VIDEO_DECODE')); });
    const height = Math.round(width * v.videoHeight / v.videoWidth) & ~1;
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const g = c.getContext('2d', {willReadFrequently: true})!;
    const count = Math.max(1, Math.floor((v.duration || 8) * fps)), out: Uint8ClampedArray[] = [];
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted();
      await new Promise<void>(ok => { v.onseeked = () => ok(); v.currentTime = Math.min(v.duration - 0.01, (i + 0.5) / fps); });
      g.drawImage(v, 0, 0, width, height);
      out.push(g.getImageData(0, 0, width, height).data);
    }
    return {out, width, height};
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}

function encode({out, width, height}: {out: Uint8ClampedArray[]; width: number; height: number}, fps: number) {
  // 여러 프레임에서 뽑은 한 가지 색표(255색 + 투명 1색)를 쓰고, 앞 프레임과 거의 같은 픽셀은 투명으로 둬서 용량을 줄인다.
  const sample = new Uint8ClampedArray(out.length >= 4 ? width * height * 4 : out[0].length);
  const picks = [0, Math.floor(out.length / 3), Math.floor(out.length * 2 / 3), out.length - 1];
  const stripe = Math.floor(height / picks.length) * width * 4;
  picks.forEach((f, k) => sample.set(out[f].subarray(k * stripe, (k + 1) * stripe), k * stripe));
  const palette = quantize(sample, 255);
  while (palette.length < 255) palette.push([0, 0, 0]);
  const T = palette.length; palette.push([0, 0, 0]);
  const gif = GIFEncoder(), shown = new Uint8Array(width * height), delay = Math.round(1000 / fps);
  for (const [n, rgba] of out.entries()) {
    const index = applyPalette(rgba, palette);
    if (n === 0) { shown.set(index); gif.writeFrame(index, width, height, {palette, delay, repeat: 0}); continue; }
    for (let p = 0; p < index.length; p++) {
      const old = palette[shown[p]], o = p * 4;
      const d = Math.abs(rgba[o] - old[0]) + Math.abs(rgba[o + 1] - old[1]) + Math.abs(rgba[o + 2] - old[2]);
      if (d < 24) index[p] = T; else shown[p] = index[p];
    }
    gif.writeFrame(index, width, height, {delay, transparent: true, transparentIndex: T, dispose: 1});
  }
  gif.finish();
  return new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], {type: 'image/gif'});
}

/** 용량 한도 안에 드는 가장 선명한 크기로 GIF를 만든다. */
export async function motionGif(video: Blob, signal?: AbortSignal, onTry?: (width: number) => void) {
  let last: Blob | undefined;
  for (const [width, fps] of TRIES) {
    onTry?.(width);
    last = encode(await frames(video, width, fps, signal), fps);
    if (last.size <= GIF_MAX_BYTES) return last;
    await new Promise(r => setTimeout(r, 0));
  }
  return last!;
}
