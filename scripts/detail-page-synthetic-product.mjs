// 합성 상품 사진(텀블러) 2장: 실제 상품·사람·브랜드가 아닌 시험용 그림. AI·네트워크 없이 sharp 로 그린다.
import sharp from 'sharp';
const out = process.argv[2] ?? 'tests/fixtures/detail-page';
const body = (cx, top, w, h) => `
 <defs><linearGradient id="steel" x1="0" x2="1"><stop offset="0" stop-color="#5d6b78"/><stop offset=".18" stop-color="#c9d3dc"/><stop offset=".34" stop-color="#8d9aa6"/><stop offset=".62" stop-color="#e9eef2"/><stop offset=".82" stop-color="#7c8994"/><stop offset="1" stop-color="#4b5662"/></linearGradient>
 <linearGradient id="lid" x1="0" x2="1"><stop offset="0" stop-color="#1f2937"/><stop offset=".45" stop-color="#4b5563"/><stop offset="1" stop-color="#111827"/></linearGradient>
 <radialGradient id="floor" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
 <ellipse cx="${cx}" cy="${top + h + 18}" rx="${w * 0.62}" ry="26" fill="url(#floor)"/>
 <path d="M${cx - w / 2} ${top + 90} L${cx - w / 2 + 14} ${top + h} Q${cx} ${top + h + 26} ${cx + w / 2 - 14} ${top + h} L${cx + w / 2} ${top + 90} Z" fill="url(#steel)"/>
 <rect x="${cx - w / 2 - 6}" y="${top + 40}" width="${w + 12}" height="64" rx="18" fill="url(#lid)"/>
 <rect x="${cx - w / 2 + 10}" y="${top}" width="${w - 20}" height="52" rx="22" fill="url(#lid)"/>
 <rect x="${cx + w / 2 - 70}" y="${top + 6}" width="46" height="30" rx="10" fill="#f59e0b"/>
 <rect x="${cx - w / 2 + 30}" y="${top + 160}" width="10" height="${h - 220}" rx="5" fill="#fff" opacity=".35"/>`;
const scene = (w, h, inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#f3f4f1"/>${inner}</svg>`);
await sharp(scene(1000, 1000, body(500, 160, 300, 680))).png().toFile(`${out}/tumbler-front.png`);
// 뚜껑 쪽을 크게 찍은 두 번째 원본 사진 (버튼 = 주황색)
await sharp(scene(1000, 1000, `<g transform="translate(-520 -80) scale(2.04)">${body(500, 160, 300, 680)}</g>`)).png().toFile(`${out}/tumbler-lid.png`);
console.log('ok');
