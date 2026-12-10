import type {IconName} from './schema.ts';

// 48×48 선 아이콘. stroke 색은 CSS 가 정한다.
export const iconPaths: Record<IconName, string> = {
  rain: '<path d="M14 30a9 9 0 0 1 1-18 12 12 0 0 1 22 3 7 7 0 0 1 0 15z"/><path d="M18 36l-2 5M26 36l-2 5M34 36l-2 5"/>',
  snow: '<path d="M24 6v36M8 15l32 18M8 33l32-18"/><path d="M20 8l4 4 4-4M20 40l4-4 4 4"/>',
  calendar: '<rect x="7" y="10" width="34" height="30" rx="4"/><path d="M7 19h34M16 6v8M32 6v8"/>',
  layers: '<path d="M6 18l18-9 18 9-18 9z"/><path d="M6 26l18 9 18-9M6 34l18 9 18-9"/>',
  drop: '<path d="M24 6s-12 14-12 23a12 12 0 0 0 24 0C36 20 24 6 24 6z"/>',
  leaf: '<path d="M10 38C10 20 22 10 40 8c-2 18-12 30-30 30z"/><path d="M10 38l16-16"/>',
  stack: '<ellipse cx="24" cy="12" rx="13" ry="5"/><ellipse cx="24" cy="24" rx="13" ry="5"/><ellipse cx="24" cy="36" rx="13" ry="5"/>',
  mountain: '<path d="M4 40l14-22 8 12 6-8 12 18z"/>',
  wave: '<path d="M4 30c6-4 10-4 16 0s10 4 16 0 8-4 8-4"/><path d="M4 22c6-4 10-4 16 0s10 4 16 0 8-4 8-4"/>',
  monitor: '<path d="M5 12q19-5 38 0v20q-19-5-38 0z"/><path d="M24 30v8M16 40h16"/>',
  split: '<rect x="5" y="10" width="38" height="24" rx="3"/><path d="M24 10v24M18 40h12"/>',
  speed: '<path d="M8 34a16 16 0 1 1 32 0"/><path d="M24 34l9-10"/><circle cx="24" cy="34" r="2.5"/>',
  palette: '<path d="M24 6a18 18 0 1 0 0 36c3 0 4-2 3-4s0-5 3-5h5a7 7 0 0 0 7-7C42 14 34 6 24 6z"/><circle cx="15" cy="21" r="2.5"/><circle cx="22" cy="14" r="2.5"/><circle cx="31" cy="15" r="2.5"/>',
  eye: '<path d="M4 24s7-12 20-12 20 12 20 12-7 12-20 12S4 24 4 24z"/><circle cx="24" cy="24" r="6"/>',
  plug: '<path d="M17 6v10M31 6v10M11 16h26v8a13 13 0 0 1-26 0z"/><path d="M24 37v6"/>',
  arrows: '<path d="M24 6v36M14 16l10-10 10 10M14 32l10 10 10-10"/>',
  truck: '<path d="M4 12h24v20H4zM28 20h9l7 7v5H28z"/><circle cx="12" cy="36" r="4"/><circle cx="36" cy="36" r="4"/>',
  shield: '<path d="M24 5l16 6v11c0 10-7 18-16 21C15 40 8 32 8 22V11z"/><path d="M17 24l5 5 9-10"/>',
  sparkle: '<path d="M24 6l4 14 14 4-14 4-4 14-4-14-14-4 14-4z"/>',
  sun: '<circle cx="24" cy="24" r="8"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6M10 10l4 4M34 34l4 4M10 38l4-4M34 14l4-4"/>',
  moon: '<path d="M36 30A16 16 0 0 1 18 8a16 16 0 1 0 18 22z"/>',
  hand: '<path d="M14 26V12a3 3 0 0 1 6 0v10M20 22V8a3 3 0 0 1 6 0v14M26 22V10a3 3 0 0 1 6 0v14M32 24v-6a3 3 0 0 1 6 0v10c0 9-6 15-14 15-6 0-9-3-12-8l-5-8a3 3 0 0 1 5-3l3 4"/>',
  clock: '<circle cx="24" cy="24" r="18"/><path d="M24 12v12l8 5"/>',
  chat: '<path d="M8 10h32v22H20l-8 7v-7H8z"/>',
  box: '<path d="M6 15l18-9 18 9v18l-18 9-18-9z"/><path d="M6 15l18 9 18-9M24 24v18"/>',
};

export const icon = (name: IconName, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true">${iconPaths[name] ?? iconPaths.sparkle}</svg>`;
