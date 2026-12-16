// 상세페이지 스튜디오 실제 생성 시험 (OpenAI 유료 호출).
// 사용: OPENAI_API_KEY=... node scripts/detail-studio-sample.mjs <사진폴더> <출력폴더> "<상품명>" "<설명>" [섹션수] [ai]
// 긴 캡처 이미지는 세로로 나눠 넣는다. 결과: plan.json, section-XX.jpg, full.jpg(폭 860)
import {readdir, readFile, writeFile, mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import sharp from 'sharp';
import {planStudio, paintSection, normalizePlanRequest, normalizeSectionRequest, STUDIO_MAX_PHOTOS} from '../server/detail-studio.mjs';

const [dir, out, productName = '', description = '', count = '10', mode = ''] = process.argv.slice(2);
const apiKey = process.env.OPENAI_API_KEY;
if (!dir || !out || !apiKey) { console.error('usage: node scripts/detail-studio-sample.mjs <photos> <out> <name> <desc> [sections] [ai]'); process.exit(1); }
await mkdir(out, {recursive: true});

async function prepare(file) {
  const img = sharp(await readFile(file)).rotate();
  const {width, height} = await img.metadata();
  const pieces = [];
  const step = Math.round(width * 1.6);
  if (height > width * 2.2) {
    for (let top = 0; top < height && pieces.length < 8; top += step) {
      const h = Math.min(step, height - top);
      if (h < width * 0.3) break;
      pieces.push(await sharp(await readFile(file)).extract({left: 0, top, width, height: h}).resize({width: 1024, withoutEnlargement: true}).jpeg({quality: 86}).toBuffer());
    }
  } else pieces.push(await img.resize({width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true}).jpeg({quality: 88}).toBuffer());
  return pieces;
}
const files = (await readdir(dir)).filter(f => /\.(jpe?g|png|webp)$/i.test(f)).sort();
const photos = [];
for (const f of files) for (const b of await prepare(join(dir, f))) if (photos.length < STUDIO_MAX_PHOTOS) photos.push({id: 'p' + (photos.length + 1), src: 'data:image/jpeg;base64,' + b.toString('base64')});
console.log('photos', photos.length);

const id = p => p + randomBytes(16).toString('hex');
let t = Date.now();
import {existsSync} from 'node:fs';
const plan = existsSync(join(out, 'plan.json')) ? {page: JSON.parse(await readFile(join(out, 'plan.json'), 'utf8')), costMicros: 0} : await planStudio(normalizePlanRequest({requestId: id('dsp'), productName, description, sections: Number(count), nameMode: mode === 'ai' ? 'ai' : 'given', photos}), {apiKey});
console.log('plan', ((Date.now() - t) / 1000).toFixed(0) + 's', '$' + (plan.costMicros / 1e6).toFixed(3));
await writeFile(join(out, 'plan.json'), JSON.stringify(plan.page, null, 2));
const page = plan.page;
const design = [page.design.concept, 'Palette: ' + page.design.palette, 'Typography: ' + page.design.typography, 'Mood: ' + page.design.mood, page.design.system].join('\n');
const product = (page.brand ? page.brand + ' ' : '') + page.productName + '. ' + page.productIdentity;
const byId = new Map(photos.map(p => [p.id, p]));
let total = plan.costMicros;
const results = [];
let next = 0;
async function worker() {
  for (;;) {
    const i = next++;
    if (i >= page.sections.length) return;
    const s = page.sections[i];
    const r = normalizeSectionRequest({requestId: id('dss'), index: i, total: page.sections.length, product, design,
      previous: page.sections[i - 1]?.title ?? '', next: page.sections[i + 1]?.title ?? '',
      refs: s.refs.map(x => byId.get(x)).filter(Boolean), section: s});
    const t0 = Date.now();
    try {
      const res = await paintSection(r, {apiKey});
      total += res.costMicros;
      const buf = Buffer.from(res.page.image.split(',')[1], 'base64');
      await writeFile(join(out, `section-${String(i + 1).padStart(2, '0')}.jpg`), buf);
      results[i] = buf;
      console.log(`#${i + 1} ${s.kind} ${((Date.now() - t0) / 1000).toFixed(0)}s $${(res.costMicros / 1e6).toFixed(3)} text=${res.page.textCheck} attempts=${res.page.attempts}`, res.page.problems.join(' | '));
    } catch (e) { console.log(`#${i + 1} failed`, e.code ?? e.message); }
  }
}
t = Date.now();
await Promise.all([worker(), worker(), worker()]);
console.log('sections', ((Date.now() - t) / 1000).toFixed(0) + 's', 'total $' + (total / 1e6).toFixed(2));
const parts = [];
for (const b of results.filter(Boolean)) parts.push(await sharp(b).resize({width: 860}).toBuffer({resolveWithObject: true}));
const H = parts.reduce((n, p) => n + p.info.height, 0);
let y = 0;
const composite = parts.map(p => { const o = {input: p.data, top: y, left: 0}; y += p.info.height; return o; });
await sharp({create: {width: 860, height: H, channels: 3, background: '#ffffff'}}).composite(composite).jpeg({quality: 88}).toFile(join(out, 'full.jpg'));
console.log('done', H);
