// 검은 배경 위에 층층이 놓인 부품 사진을 부품별 투명 그림으로 나눈다.
export type MotionLayer = { canvas: HTMLCanvasElement; x: number; y: number; w: number; h: number };

type Band = { top: number; bottom: number };

export function layerBands(
  luma: Uint8Array,
  width: number,
  height: number,
  count: number
): Band[] | undefined {
  if (count < 1 || width < 1 || height < 1 || luma.length < width * height) return undefined;

  // 행 단위로 검은 배경이 아닌 픽셀 수를 세어 점유 구간을 만든다.
  const need = Math.max(3, width * 0.004);
  const runs: Band[] = [];
  let inRun = false, top = 0;
  for (let y = 0; y < height; y++) {
    let n = 0, o = y * width;
    for (let x = 0; x < width; x++) if (luma[o + x] > 28) n++;
    const occ = n > need;
    if (occ && !inRun) { top = y; inRun = true; }
    if ((!occ || y === height - 1) && inRun) {
      runs.push({ top, bottom: occ && y === height - 1 ? y : y - 1 });
      inRun = false;
    }
  }

  // 아주 작은 검은 틈은 같은 부품으로 보고 합친다.
  const tinyGap = height * 0.006;
  const merged: Band[] = [];
  for (const r of runs) {
    const p = merged[merged.length - 1];
    if (p && r.top - p.bottom - 1 < tinyGap) p.bottom = r.bottom;
    else merged.push({ top: r.top, bottom: r.bottom });
  }

  // 먼지 같은 얇은 구간 제거.
  const minH = height * 0.008;
  const bands = merged.filter(r => r.bottom - r.top + 1 >= minH);
  if (bands.length < count) return undefined;

  // 너무 많이 나뉜 경우 가장 가까운 이웃끼리 차례로 병합.
  while (bands.length > count) {
    let bi = 0, bg = Infinity;
    for (let i = 0; i < bands.length - 1; i++) {
      const g = bands[i + 1].top - bands[i].bottom - 1;
      if (g < bg) { bg = g; bi = i; }
    }
    bands[bi].bottom = bands[bi + 1].bottom;
    bands.splice(bi + 1, 1);
  }
  return bands.length === count ? bands : undefined;
}

export function cutLayers(
  image: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  count: number
): MotionLayer[] | undefined {
  const width = "naturalWidth" in image ? image.naturalWidth || image.width : image.width;
  const height = "naturalHeight" in image ? image.naturalHeight || image.height : image.height;
  if (count < 1 || width < 1 || height < 1) return undefined;

  // 원본 픽셀은 한 번만 읽는다.
  const src = document.createElement("canvas");
  src.width = width; src.height = height;
  const ctx = src.getContext("2d", { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.drawImage(image, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;

  const luma = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    luma[i] = r > g ? (r > b ? r : b) : (g > b ? g : b);
  }

  const bands = layerBands(luma, width, height, count);
  if (!bands) return undefined;

  const out: MotionLayer[] = [];
  const minOpaque = width * height * 0.002;
  const maxPad = Math.floor(height * 0.01);

  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const gapTop = i ? b.top - bands[i - 1].bottom - 1 : b.top;
    const gapBot = i + 1 < bands.length ? bands[i + 1].top - b.bottom - 1 : height - 1 - b.bottom;
    const padTop = Math.min(maxPad, Math.floor(Math.max(0, gapTop) / 2), b.top);
    const padBot = Math.min(maxPad, Math.floor(Math.max(0, gapBot) / 2), height - 1 - b.bottom);
    const topY = b.top - padTop, botY = b.bottom + padBot, rh = botY - topY + 1;
    const base = topY * width, size = width * rh;

    // 밴드 테두리와 연결된 어두운 픽셀만 배경으로 홍수 채우기.
    const bg = new Uint8Array(size);
    const q = new Int32Array(size);
    let head = 0, tail = 0;
    const push = (n: number): void => {
      if (!bg[n] && luma[base + n] <= 22) { bg[n] = 1; q[tail++] = n; }
    };
    for (let x = 0; x < width; x++) { push(x); push((rh - 1) * width + x); }
    for (let y = 1; y < rh - 1; y++) { push(y * width); push(y * width + width - 1); }
    while (head < tail) {
      const n = q[head++], x = n % width, y = (n / width) | 0;
      if (x > 0) push(n - 1);
      if (x + 1 < width) push(n + 1);
      if (y > 0) push(n - width);
      if (y + 1 < rh) push(n + width);
    }

    const alpha = new Uint8Array(size);
    let minX = width, minY = rh, maxX = -1, maxY = -1, opaque = 0;

    const nearBg = (n: number, x: number, y: number): boolean => {
      if (x === 0 || y === 0 || x === width - 1 || y === rh - 1) return true;
      return !!(bg[n - 1] || bg[n + 1] || bg[n - width] || bg[n + width] ||
        bg[n - width - 1] || bg[n - width + 1] || bg[n + width - 1] || bg[n + width + 1]);
    };
    const smooth = (v: number): number => {
      const t = v <= 10 ? 0 : v >= 60 ? 1 : (v - 10) / 50;
      return t * t * (3 - 2 * t);
    };

    // 배경 인접 픽셀만 휘도 기반으로 부드럽게 투명화한다.
    for (let y = 0, n = 0; y < rh; y++) for (let x = 0; x < width; x++, n++) {
      if (bg[n]) continue;
      const a = nearBg(n, x, y) ? Math.round(255 * smooth(luma[base + n])) : 255;
      if (!a) continue;
      alpha[n] = a; opaque++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }

    if (opaque < minOpaque || maxX < minX) return undefined;

    const w = maxX - minX + 1, h = maxY - minY + 1;
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const c2 = canvas.getContext("2d");
    if (!c2) return undefined;
    const img = c2.createImageData(w, h);
    const dst = img.data;

    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = (minY + y) * width + minX + x, a = alpha[n];
      if (!a) continue;
      const s = (base + n) * 4, d = (y * w + x) * 4;
      dst[d] = data[s]; dst[d + 1] = data[s + 1]; dst[d + 2] = data[s + 2]; dst[d + 3] = a;
    }
    c2.putImageData(img, 0, 0);
    out.push({ canvas, x: minX, y: topY + minY, w, h });
  }
  return out;
}
