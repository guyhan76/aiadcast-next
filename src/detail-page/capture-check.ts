// 업로드한 사진이 글자가 많이 박힌 완성 상세페이지·광고 캡처인지 기기 안에서 어림한다(무료, 서버 호출 없음).
// 가로로 밝기가 자주 바뀌는 줄(글자 줄)이 많고 전체 경계 밀도가 높으면 캡처로 본다.
// 오탐이 있을 수 있어 막지 않고 안내만 하며, 판매자가 '그대로 쓰기'를 고를 수 있다.
// 기준값은 랑콤 공식 상세페이지 캡처 8장(6장 감지, 흰 배경 제품컷·글자 적은 모델컷은 통과), 홈 광고 이미지(감지),
// 글자 없는 상품·풍경 사진(자갈길 달리기 사진 포함, 모두 통과)으로 맞췄다.

export const CAPTURE_SAMPLE_W = 240;
const EDGE = 40, ROW_EDGES = 14, TEXT_ROWS = 0.08, DENSITY = 0.03;

/** gray: 폭 w 의 회색조(0~255) 값. */
export function captureScore(gray: ArrayLike<number>, w: number, h: number): {rows: number; density: number; capture: boolean} {
  let textRows = 0, edges = 0;
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w - 1; x++) if (Math.abs(gray[y * w + x + 1] - gray[y * w + x]) > EDGE) n++;
    edges += n;
    if (n >= ROW_EDGES) textRows++;
  }
  const rows = textRows / Math.max(1, h), density = edges / Math.max(1, (w - 1) * h);
  return {rows, density, capture: rows >= TEXT_ROWS && density >= DENSITY};
}

/** 원본을 폭 240 회색조로 줄인다. 브라우저 축소는 자갈·잔디 같은 무늬를 글자처럼 거칠게 만들기 때문에 면적 평균으로 직접 줄인다. */
export function grayThumb(rgba: ArrayLike<number>, W: number, H: number, w = CAPTURE_SAMPLE_W): {gray: Float32Array; w: number; h: number} {
  const h = Math.max(1, Math.round(H * w / Math.max(1, W)));
  const sum = new Float32Array(w * h), cnt = new Float32Array(w * h);
  for (let y = 0; y < H; y++) {
    const ty = Math.min(h - 1, Math.floor(y * h / H));
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, t = ty * w + Math.min(w - 1, Math.floor(x * w / W));
      sum[t] += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      cnt[t]++;
    }
  }
  for (let i = 0; i < sum.length; i++) sum[i] = cnt[i] ? sum[i] / cnt[i] : 255;
  return {gray: soften(sum, w, h), w, h};
}

/** [1,2,1] 가로·세로 흐림. 사진의 잔무늬(자갈·잔디·니트)는 지우고 굵은 글자 경계는 남긴다. */
function soften(g: Float32Array, w: number, h: number): Float32Array {
  const a = new Float32Array(g.length), b = new Float32Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    a[i] = (g[y * w + Math.max(0, x - 1)] + 2 * g[i] + g[y * w + Math.min(w - 1, x + 1)]) / 4;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    b[i] = (a[Math.max(0, y - 1) * w + x] + 2 * a[i] + a[Math.min(h - 1, y + 1) * w + x]) / 4;
  }
  return b;
}

export function looksLikeCapture(img: CanvasImageSource, width: number, height: number): boolean {
  // 계산량을 줄이려고 먼저 폭 960 이하로 그린 뒤 면적 평균으로 줄인다.
  const k = Math.min(1, 960 / Math.max(1, width));
  const W = Math.max(1, Math.round(width * k)), H = Math.max(1, Math.round(height * k));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', {willReadFrequently: true});
  if (!g) return false;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.drawImage(img, 0, 0, W, H);
  const t = grayThumb(g.getImageData(0, 0, W, H).data, W, H);
  return captureScore(t.gray, t.w, t.h).capture;
}
