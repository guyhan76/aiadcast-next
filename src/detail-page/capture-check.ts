// 업로드한 사진이 글자가 많이 박힌 완성 상세페이지·광고 캡처인지 기기 안에서 어림한다(무료, 서버 호출 없음).
// 가로로 밝기가 자주 바뀌는 줄(글자 줄)이 많고 전체 경계 밀도가 높으면 캡처로 본다.
// 캡처와 도면은 새 상세페이지에 사진으로 배치하지 않는다.
export const CAPTURE_SAMPLE_W = 240;
const EDGE = 40, ROW_EDGES = 14, TEXT_ROWS = 0.08, DENSITY = 0.03;
// 제목 한두 줄만 있는 모델컷·광고(랑콤 텍스처 컷 0.065/0.028, 의자 광고 0.119/0.029)도 잡고, 글자 없는 사진 모음(최대 0.056)과
// 상품명이 인쇄된 흰 배경 제품컷(랑콤 병 0.079/0.023)은 통과.
const LIGHT_ROWS = 0.06, LIGHT_DENSITY = 0.025;

// A size guide has small isolated words repeated in aligned columns. Counting
// strong edges alone misses them after mobile screenshots are downsampled.
// Ignore margins, light stripes, horizontal rules and floating controls.
export function hasTableRows(gray: ArrayLike<number>, w:number, h:number): boolean {
  const lines: {top:number; bottom:number; left:number; right:number; count:number}[]=[];
  for(let y=0;y<h;y++) {
    let left=-1,right=-1, gap=0,count=0,light=0;
    for(let x=0;x<w;x++) {
      const v=gray[y*w+x];
      if(v>226) light++;
      if(v>=213) continue;
      if(left<0) left=x;
      else gap=Math.max(gap,x-right-1);
      right=x;
      count++;
    }
    if(light<w*.60 || count<3 || count>w*.38 || right-left<w*.15 || gap<w*.055) continue;
    const last=lines.at(-1);
    if(last && y<=last.bottom+2) {
      last.bottom=y;
      if(count>last.count) Object.assign(last,{left,right,count});
    } else lines.push({top:y,bottom:y,left,right,count});
  }
  const rows=lines.filter(l=>l.bottom-l.top<=w*.11);
  for(let i=0;i+3<rows.length;i++) {
    const first=rows[i], step=rows[i+1].top-first.top;
    if(step<5 || step>w*.32) continue;
    const series=rows.slice(i+1,i+4);
    if(series.every((r,j)=>Math.abs(r.top-rows[i+j].top-step)<=Math.max(2,step*.26)
      && Math.abs(r.left-first.left)<w*.082 && Math.abs(r.right-first.right)<w*.082)) return true;
  }
  return false;
}

/** gray: 폭 w 의 회색조(0~255) 값. */
export function captureScore(gray: ArrayLike<number>, w: number, h: number): {rows: number; density: number; capture: boolean} {
  let textRows = 0, edges = 0, paper = 0, bands = 0, busy = 0, wide = 0;
  let previousInk = 0;
  for (let y = 0; y < h; y++) {
    let n = 0, ink = 0, faint = 0;
    for (let x = 0; x < w; x++) {
      const v = gray[y*w+x];
      if (v>=248) paper++;
      if (v<225) ink++;
      if (x>0) {
        const diff=Math.abs(v-gray[y*w+x-1]);
        if (diff>EDGE) n++;
        if (diff>22) faint++;
      }
    }
    if (ink>10 && previousInk<=10) bands++;
    if (ink>w*0.42) wide++;
    if (faint>=12) busy++;
    previousInk=ink;
    edges += n;
    if (n >= ROW_EDGES) textRows++;
  }
  const rows = textRows / Math.max(1, h), density = edges / Math.max(1, (w - 1) * h);
  // White shopping screens have isolated rows, diagrams have thin sparse
  // strokes. A woven product typically has one large, continuous foreground.
  const white = paper / Math.max(1,w*h);
  const document = white>0.75 && bands>=8 && busy>h*0.16;
  const drawing = white>0.88 && bands>=3 && busy>h*0.06 && wide<h*0.03;
  return {rows, density, capture: document || drawing || hasTableRows(gray,w,h) || (rows >= TEXT_ROWS && density >= DENSITY) || (rows >= LIGHT_ROWS && density >= LIGHT_DENSITY)};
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

export function looksLikeCapture(img: CanvasImageSource, width: number, height: number, tableOnly=false): boolean {
  // A page-length screenshot can be tens of thousands of pixels tall. Bound the
  // analysis canvas and the aspect ratio of the grayscale sampling buffer.
  if (height >= 1536 && height >= 6 * width) return !tableOnly;
  const k = Math.min(1, 960 / Math.max(1, width), 4096 / Math.max(1, height));
  const W = Math.max(1, Math.round(width * k)), H = Math.max(1, Math.round(height * k));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', {willReadFrequently: true});
  if (!g) return false;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.drawImage(img, 0, 0, W, H);
  const t = grayThumb(g.getImageData(0, 0, W, H).data, W, H);
  return tableOnly ? hasTableRows(t.gray,t.w,t.h) : captureScore(t.gray, t.w, t.h).capture;
}
