#!/usr/bin/env node
// 상품 입력(JSON) → 기획 AI → 검수·자동 수정(최대 2회) → 상세페이지 데이터(page.json).
// 실제 OpenAI 호출이 일어난다 (OPENAI_API_KEY 필요). 앱 연결 전 품질 확인용 도구다.
// 사용: node --experimental-strip-types scripts/detail-page-plan.mjs input.json --out page.json
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve, extname} from 'node:path';
import sharp from 'sharp';
import {normalizeDetailPageRequest, detailPagePlanPayload, detailPageRepairPayload, normalizeDetailPagePlan} from '../server/detail-page-planner.mjs';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const outIdx = args.indexOf('--out');
const out = resolve(outIdx >= 0 ? args[outIdx + 1] : 'page.json');
if (!file || !process.env.OPENAI_API_KEY) { console.error('입력 JSON 경로와 OPENAI_API_KEY 가 필요합니다.'); process.exit(2); }
const base = dirname(resolve(file));
const input = JSON.parse(readFileSync(file, 'utf8'));

// 사진은 모델에 보낼 때만 작게 줄인 JPEG 데이터로 바꾸고, 페이지에는 원래 경로를 남긴다
const originalSrc = new Map();
for (const photo of input.photos) {
  originalSrc.set(photo.id, photo.src);
  const buf = await sharp(resolve(base, photo.src)).flatten({background: '#ffffff'}).resize({width: 768, withoutEnlargement: true}).jpeg({quality: 78}).toBuffer();
  photo.src = `data:image/jpeg;base64,${buf.toString('base64')}`;
}
const request = normalizeDetailPageRequest(input);

async function call(payload) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if (!res.ok) throw Error(`OpenAI ${res.status}: ${body.error?.message ?? ''}`);
  console.log(`  모델 ${body.model}, 토큰 입력 ${body.usage?.prompt_tokens} / 출력 ${body.usage?.completion_tokens}`);
  return body.choices[0].message.content;
}

let raw = await call(detailPagePlanPayload(request));
let result = normalizeDetailPagePlan(request, raw);
for (let attempt = 1; !result.page && attempt <= 2; attempt++) {
  console.log(`검수 오류 ${result.issues.filter(i => i.level === 'error').length}개 → 자동 수정 ${attempt}회차`);
  for (const i of result.issues.filter(i => i.level === 'error')) console.log(`  ✗ [${i.block}] ${i.message}`);
  raw = await call(detailPageRepairPayload(request, raw, result.issues));
  result = normalizeDetailPagePlan(request, raw);
}
writeFileSync(out.replace(/\.json$/, '.raw.json'), typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2));
if (!result.page) {
  for (const i of result.issues) console.log(`${i.level === 'error' ? '✗' : '·'} [${i.block}] ${i.message}`);
  console.error('검수를 통과하지 못해 고객에게 보여주지 않습니다.');
  process.exit(1);
}
for (const im of result.page.images) im.src = originalSrc.get(im.id) ?? im.src;
if (extname(out) !== '.json') throw Error('출력은 .json 이어야 합니다.');
writeFileSync(out, JSON.stringify(result.page, null, 2));
console.log(`통과: ${out} (구역 ${result.page.blocks.length}개, 판매자 확인 ${result.issues.filter(i => i.level === 'warn').length}건)`);
