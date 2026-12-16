import type {RenderOptions} from './render.ts';

// 상세페이지 글꼴(Pretendard, OFL). 미리보기·저장 이미지가 같은 글꼴로 보이도록 data URL 로 넣는다.
// 자주 쓰는 한글 2,350자 묶음이라 드문 글자는 기기 글꼴로 보인다.
const files = {400: 'Regular', 700: 'Bold', 800: 'ExtraBold', 900: 'Black', metric:'Manrope',racing:'BarlowCondensed'} as const;
let loading: Promise<NonNullable<RenderOptions['fonts']>> | undefined;

export function pageFonts(): Promise<NonNullable<RenderOptions['fonts']>> {
  loading ??= Promise.all(Object.entries(files).map(async ([w, n]) => {
    const extra=w==='metric'||w==='racing';
    const path=extra?'detail/'+n+'.woff2':'pretendard/Pretendard-'+n+'.subset.woff2';
    const res = await fetch(`${import.meta.env.BASE_URL}fonts/${path}`).catch(()=>undefined);
    if(extra && !res?.ok)return [w,undefined] as const;
    if(!res)throw Error('FONT');
    if (!res.ok) throw Error('FONT');
    const blob = await res.blob();
    const url = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(new Blob([blob], {type: 'font/woff2'})); });
    return [w, url] as const;
  })).then(Object.fromEntries).catch(() => { loading = undefined; return {}; });
  return loading;
}
