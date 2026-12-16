import {useRef,useState} from 'react';
import {withDetailPhoto,detailPhotoSizeError} from './detail-page/photo-input.ts';
import {PrecisionEditAction} from './PrecisionEditAction';
import {UiCopyScope} from './ui-language';
import type {DetailPage,PageImage} from './detail-page/schema.ts';

// The shared editor handles the quote, explicit submission, recovery, comparison
// and verified acceptance. Give its destination the correct name in this flow.
const labels=new Map<string,readonly [string,string]>([
  ['첫 장면으로 사용',['이 사진에 적용','Apply to this photo']],
  ['원본 광고',['편집할 사진','Photo to edit']],
  ['예: 가격을 599,000원으로 변경, 상세 문구 수정, 무료배송 삭제, 가로 400mm로 변경',
    ['예: 옷을 검정 슈트로 바꾸고 상품과 배경은 유지해 주세요.','Example: Change the outfit to a black suit. Keep the product and background.']],
]);

function suggestion(page:DetailPage,photo:PageImage,caption:string){
  const i=page.images.indexOf(photo);
  const context=photo.alt+' '+caption;
  const preference=page.input?.request??'';
  if(!/손목시계|시계|\bwatch\b/i.test(page.product.name) ||
     !(page.campaign?.roles[i]==='use'||/착용|손목|wrist/i.test(context)))return '';
  const suit=/(?:슈트|수트|정장|\bsuit\b)/i.test(context);
  const side=/오른(?:쪽)?\s*(?:손|팔)|right wrist/i.test(preference) && !/왼(?:쪽)?\s*(?:손|팔)|left wrist/i.test(preference)?'오른':'왼';
  return (suit?'모델에게 검정 정장 재킷과 흰 셔츠를 입혀 주세요. ':'')+
    '모델 본인의 '+side+'쪽 손목에만 시계 한 개를 채워 주세요. 반대쪽 시계는 지우고 팔과 손을 자연스럽게 연결해 주세요. 사진을 좌우로 뒤집지 말고 다이얼, 로고, 시곗줄과 배경은 그대로 유지해 주세요.';
}

// The same per-section override can hold a finished photo from the device.
// Decoding to a fresh canvas strips metadata and keeps its full aspect ratio.
async function replacement(file:File){
  return withDetailPhoto(file,img=>{
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1920/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const g=canvas.getContext('2d')!;
    g.fillStyle='#fff';
    g.fillRect(0,0,canvas.width,canvas.height);
    g.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',0.96);
  });
}

export function DetailPhotoAction({page,photo,caption,edited,number,onApply,onReset,onSelect}:{
  page:DetailPage;photo:PageImage;caption:string;edited?:string;number?:number;
  onApply:(src:string)=>void;onReset:()=>void;onSelect:(src:string)=>void;
}){
  const file=useRef<HTMLInputElement>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const src=edited??photo.src;
  const choose=number?'사진 '+number+' 불러오기':'기기 사진 불러오기';
  const label=number?'사진 '+number+' 정밀편집':'정밀편집';
  return <div className="dcs-retouch">
    <img src={src} alt={number?'선택한 사진 '+number:'선택한 사진'}/>
    <div>
      <UiCopyScope labels={labels}>
        <PrecisionEditAction label={label} disabled={loading} getInput={()=>({data:src,name:page.product.name})}
          initialPrompt={edited?'':suggestion(page,photo,caption)}
          onUseImage={asset=>onApply(asset.data)}/>
      </UiCopyScope>
      <button type="button" className="dcs-link" disabled={loading} onClick={()=>file.current?.click()}>{loading?'사진 읽는 중':choose}</button>
      <input hidden type="file" ref={file} accept="image/png,image/jpeg,image/webp" aria-label={choose} onChange={async e=>{
        const input=e.currentTarget;
        const selected=input.files?.[0];input.value='';
        if(!selected)return;
        setLoading(true);setError('');
        try{
          const result=await replacement(selected);
          if(input===file.current)onSelect(result);
        }catch(err){setError(err instanceof Error && err.message==='PHOTO_TOO_LARGE'?detailPhotoSizeError:'사진을 읽지 못했어요. 다른 사진을 선택해 주세요.');}
        finally{setLoading(false);}
      }}/>
      {error && <p role="alert">{error}</p>}
      {edited && <button type="button" className="dcs-link" onClick={onReset}>원본으로 되돌리기</button>}
    </div>
  </div>;
}
