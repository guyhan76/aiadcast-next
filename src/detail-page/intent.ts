// Input fields can contain a request instead of a catalogue value. This file is
// shared by the browser and the planner. Re-evaluate on the server before billing.
const pack = (s:string) => s.normalize('NFKC').replace(/[\s"'“”‘’.,!?·。]/gu,'').toLowerCase();
const naming = /브랜드|상품명|제품명|상품이름|제품이름|네이밍|상표명/;
const invent = /가상|가칭|허구|창작|새로운|새롭게|임의|신규/;
const ask = /(?:만들어(?:줘|주|봐|보|달|줄|라|$)|지어|정해|작성해|생성해|추천해|제안해|구성해|제작해|붙여|생각해|바꿔|뽑아|고안해|작명|부탁|해줘|해주세요|작성$|생성$|추천$|제안$|제작$)/;
const image = /이미지|사진|첨부|레퍼런스|참고자료|참조자료/;
const use = /참고|참조|바탕|분석|보고|기반|활용/;
const referOnly = /참[고조](?:용으로|로)?만|(?:원본|첨부)(?:사진|이미지)?(?:은|을|는|를)?(?:그대로)?(?:(?:사용|노출)(?:하지|금지)|넣지|쓰지|빼|제외|금지)|(?:사진|이미지)(?:를|을|는|은)?(?:새로|다시)(?:만들|제작|생성|찍)/;
const keep = /(?:원본|원본사진|첨부사진|첨부이미지)(?:을|를|은|는)?그대로(?:사용|써|쓰|넣|유지)|원본만사용|사진추가없이/;
const excludeOriginals = /(?:원본(?:사진|이미지)?|첨부(?:사진|이미지)?|참조(?:사진|이미지)?)(?:은|을|는|를|도)?(?:그대로)?(?:(?:사용|노출|포함|삽입)(?:은|는)?(?:하지|금지|없이|말)|(?:넣|쓰|실|보이|보여주)지(?:는)?(?:마|말|않)|빼|제외|금지)/;
const instructionEnding=/(?:부탁(?:해|드려|드립니다)|해주(?:세요|셔요|십시오|실래요|시겠어요|시기바랍니다)|해줘|만들어(?:줘|주세요|봐)|지어(?:줘|주세요)|(?:지|하지)(?:마세요|말아주세요|말아줘|마))$/;
export function nameInstruction(value:string) {
  const s=pack(value);
  return (naming.test(s) && (ask.test(s) || (invent.test(s) && /(?:브랜드(?:명)?|상품명|제품명|이름|네이밍)(?:으로|로)?$/.test(s)))) ||
    /^(?:ai)?(?:자동|알아서)?(?:추천|작명|지어줘|만들어줘|만들어주세요|너가정해|네가정해|정해줘|지어주세요|추천해줘)$/.test(s) ||
    (/(?:이름|브랜딩|작명|네이밍)/.test(s) && (ask.test(s) || instructionEnding.test(s)));
}
export function photoInstruction(value:string) {
  const s=pack(value);
  return image.test(s) && (use.test(s) || referOnly.test(s)) && (ask.test(s) || referOnly.test(s) || /(?:참[고조]|기반|바탕)(?:해|해서|으로|로)?(?:알아서)?$/.test(s));
}
export function isDetailCommand(value:string) {
  const s=pack(value);
  return nameInstruction(s) || photoInstruction(s) || excludeOriginals.test(s) || instructionEnding.test(s) ||
    (/(?:가상|임의)(?:의)?(?:장점|특징)/.test(s) && ask.test(s)) ||
    /(?:만들어|지어|작성해|추천해|생성해|제작해|참고해|참조해|분석해|정해|제안해)(?:줘|주세요|주시기바랍니다|주십시오)$/.test(s);
}
export function detailIntent(name:string, description='', request='') {
  const all=pack([name,description,request].join(' '));
  const suggestName=isDetailCommand(name);
  const fictional=suggestName && invent.test(pack(name));
  const visual=photoInstruction(description) || photoInstruction(request) || photoInstruction(name);
  const benefitsOnly=/(?:장점|특징|문구|카피|설명)(?:만(?:만들|생성)|(?:만|을|를)?(?:추출|분석|요약|정리|작성|추천|알려))/.test(all);
  const exclude=referOnly.test(all) || excludeOriginals.test(all);
  const keepOriginals=!exclude && keep.test(all);
  const referenceOnly=exclude || (!keepOriginals && (fictional || (visual && !benefitsOnly)));
  return {suggestName,referenceOnly,visual,keepOriginals,luxury:/명품|하이엔드|럭셔리|고급|프리미엄/.test(all)};
}
// Instructions can sit beside a confirmed spec or offer in the same field.
// Keep them available to the planner without treating them as product facts.
export function descriptionInstructions(s:string) {
  return s.split(/\r?\n|(?<=[.!?。])\s+/u).map(v=>v.trim()).filter(v=>v && isDetailCommand(v));
}
// Keep factual lines alongside instructions, never turn a request into a claim.
export function cleanDescription(s:string) {
  return s.split(/\r?\n|(?<=[.!?。])\s+/u).map(v=>v.trim()).filter(v=>v && !isDetailCommand(v)).join('\n');
}
