#!/usr/bin/env node
// 상세페이지 데이터(JSON) → 미리보기 HTML, 판매용 HTML, 쇼핑몰용 긴 JPG·구역별 JPG.
// 사용: node --experimental-strip-types scripts/detail-page-render.mjs page.json --out dir [--fonts dir] [--export] [--force]
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {dirname, resolve, extname, join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {renderDetailPage} from '../src/detail-page/render.ts';
import {validatePage, hasErrors} from '../src/detail-page/rules.ts';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
if (!file) { console.error('page.json 경로가 필요합니다.'); process.exit(2); }
const out = resolve(opt('--out') ?? 'detail-page-out');
const base = dirname(resolve(file));
const page = JSON.parse(readFileSync(file, 'utf8'));
mkdirSync(out, {recursive: true});

const issues = validatePage(page);
for (const i of issues) console.log(`${i.level === 'error' ? '✗' : '·'} [${i.block}] ${i.message}`);
if (hasErrors(issues) && !args.includes('--force')) { console.error('검수 오류가 있어 출력하지 않습니다.'); process.exit(1); }

const mime = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2'};
const dataUrl = p => `data:${mime[extname(p).toLowerCase()] ?? 'application/octet-stream'};base64,${readFileSync(p).toString('base64')}`;
const resolveImage = im => (/^(data:|https?:)/.test(im.src) ? im.src : dataUrl(resolve(base, im.src)));
const fontDir = opt('--fonts');
const fonts = {};
if (fontDir) for (const [w, n] of [[400, 'Regular'], [500, 'Medium'], [700, 'Bold'], [800, 'ExtraBold'], [900, 'Black']]) {
  const p = join(resolve(fontDir), `Pretendard-${n}.woff2`);
  if (existsSync(p)) fonts[w] = dataUrl(p);
}

const write = (name, html) => { writeFileSync(join(out, name), html); return join(out, name); };
const preview = write('preview.html', renderDetailPage(page, {mode: 'live', review: true, issues, fonts, resolveImage}));
write('page.html', renderDetailPage(page, {mode: 'live', fonts, resolveImage}));
const staticPage = write('static.html', renderDetailPage(page, {mode: 'static', fonts, resolveImage}));
console.log(`미리보기: ${preview}`);

if (args.includes('--export') || args.includes('--motion')) {
  // 저장소의 Playwright 로 정지 이미지와 모션을 같은 화면 코드에서 뽑는다 (웹 미리보기와 결과가 같도록)
  const {chromium} = await import('playwright-core');
  const sharp = (await import('sharp')).default;
  const browser = await chromium.launch({executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox']});
  try {
    const ctx = await browser.newContext({viewport: {width: 860, height: 1200}, deviceScaleFactor: 1});
    const tab = await ctx.newPage();
    if (args.includes('--export')) {
      // 1) 쇼핑몰용 긴 JPG + 구역별 JPG (모션 구간은 펼친 정지 화면)
      await tab.goto(`file://${staticPage}`);
      await tab.evaluate(() => document.fonts.ready);
      const full = await tab.locator('#page').screenshot({type: 'png'});
      await sharp(full).jpeg({quality: 88}).toFile(join(out, 'detail-page-full.jpg'));
      mkdirSync(join(out, 'sections'), {recursive: true});
      const names = await tab.$$eval('section[data-section]', s => s.map(e => e.dataset.section));
      for (const name of names) await tab.locator(`section[data-section="${name}"]`).screenshot({path: join(out, 'sections', `${name}.jpg`), type: 'jpeg', quality: 88});
      console.log(`정지 이미지: detail-page-full.jpg + 구역 ${names.length}장`);
      // 쇼핑몰별 분할본. 규격은 2026-12-11 조사값(Gemini)이며 판매자센터 공식 안내로 재확인이 필요하다.
      const channels = {coupang: {width: 780, maxHeight: 3000}, smartstore: {width: 860, maxHeight: 5000}};
      const tops = await tab.$$eval('section[data-section]', s => s.map(e => e.offsetTop));
      const meta = await sharp(full).metadata();
      for (const [ch, spec] of Object.entries(channels)) {
        const scale = spec.width / 860, dir = join(out, `channel-${ch}`);
        mkdirSync(dir, {recursive: true});
        const resized = await sharp(full).resize({width: spec.width}).png().toBuffer();
        const H = Math.round(meta.height * scale);
        const cuts = [...tops.map(y => Math.round(y * scale)), H];
        let start = 0, part = 1;
        while (start < H) {
          // 최대 높이 안에서 가장 아래쪽 구역 경계에서 자르고, 경계가 없으면 최대 높이로 자른다
          const limit = start + spec.maxHeight;
          const end = limit >= H ? H : (cuts.filter(c => c > start + 400 && c <= limit).pop() ?? limit);
          await sharp(resized).extract({left: 0, top: start, width: spec.width, height: end - start}).jpeg({quality: 88}).toFile(join(dir, `${String(part++).padStart(2, '0')}.jpg`));
          start = end;
        }
        console.log(`쇼핑몰 분할: ${ch} ${spec.width}px, ${part - 1}장`);
      }
    }
    if (args.includes('--motion')) {
      // 2) 모션 구간마다 MP4·GIF 와 대표 정지 프레임
      const fps = Number(opt('--fps') ?? 15);
      await tab.goto(`file://${join(out, 'page.html')}`);
      await tab.evaluate(() => document.fonts.ready);
      const only = opt('--only');
      const motions = (await tab.$$eval('section[data-motion]', s => s.map(e => [e.dataset.section, e.dataset.motion, Number(e.dataset.seconds)])))
        .filter(([name]) => !only || only.split(',').some(k => name.endsWith(`-${k}`)));
      mkdirSync(join(out, 'motion'), {recursive: true});
      for (const [name, kind, seconds] of motions) {
        const frames = join(out, 'motion', `.frames-${name}`);
        mkdirSync(frames, {recursive: true});
        const el = tab.locator(`section[data-section="${name}"]`);
        await el.scrollIntoViewIfNeeded();
        const n = Math.round(seconds * fps);
        // 장면 전환은 첫 장면이 완전히 보인 시점부터 한 바퀴를 저장한다 (반복 재생 시 이음매 없음)
        const offset = kind === 'callouts' ? 0 : 0.3;
        for (let f = 0; f < n; f++) {
          // 모든 애니메이션을 같은 시각으로 맞춰 멈춘 뒤 찍는다 → 매번 같은 결과
          await tab.evaluate(([sel, ms]) => {
            const root = document.querySelector(sel);
            for (const a of document.getAnimations()) {
              const target = a.effect && a.effect.target;
              if (target && root.contains(target)) { a.pause(); a.currentTime = ms; }
            }
          }, [`section[data-section="${name}"]`, (offset + f / fps) * 1000]);
          await el.screenshot({path: join(frames, `${String(f).padStart(4, '0')}.png`), animations: 'allow'});
        }
        const mp4 = join(out, 'motion', `${name}.mp4`), gif = join(out, 'motion', `${name}.gif`);
        const ff = a => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
        ff(['-framerate', String(fps), '-i', join(frames, '%04d.png'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', mp4]);
        ff(['-framerate', String(fps), '-i', join(frames, '%04d.png'), '-vf', `fps=10,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a`, '-loop', '0', gif]);
        execFileSync('rm', ['-rf', frames]);
        console.log(`모션: ${name} (${kind}, ${seconds}초) → motion/${name}.mp4 · .gif`);
      }
    }
  } finally {
    await browser.close();
  }
}
