import {useState} from 'react';
import type {Project} from './model';
import {useUiLanguage} from './ui-language';
import {carouselActionKinds,carouselActionLabels,carouselActionPreset,carouselActionSelection,carouselChannelLabels,carouselChannelMissing,carouselInquiryChannels,type CarouselActionKind,type CarouselInquiryChannel} from './carousel-action-presets';

/** One-tap closing actions above the free-text answer. Costs nothing: it only fills the text field. */
export function CarouselActionPicker({project,onPick,onOpenCompany}:{project:Project;onPick:(text:string)=>void;onOpenCompany:(field:'contact'|'website')=>void}){
  const {t}=useUiLanguage(),locale=project.locale;
  const selection=carouselActionSelection(project.carouselAction,locale);
  // Keep the inquiry row open after the customer edits the sentence, until another kind is chosen.
  const [inquiryOpen,setInquiryOpen]=useState(selection.kind==='inquiry');
  const kind=selection.kind??(inquiryOpen?'inquiry':undefined);
  const missing=selection.channel?carouselChannelMissing(project,selection.channel):null;
  function pickKind(next:CarouselActionKind){
    setInquiryOpen(next==='inquiry');
    onPick(carouselActionPreset(next,locale,selection.channel));
  }
  function pickChannel(channel:CarouselInquiryChannel){onPick(carouselActionPreset('inquiry',locale,channel));}
  return <div className="carousel-action-picker">
    <div className="carousel-action-chips" role="group" aria-label={t('마지막 행동 빠른 선택','Quick closing actions')}>
      {carouselActionKinds.map(item=><button type="button" key={item} aria-pressed={kind===item} onClick={()=>pickKind(item)}>{t(...carouselActionLabels[item])}</button>)}
    </div>
    {kind==='inquiry'&&<>
      <p className="carousel-action-sublabel">{t('어디로 문의받을까요?','Where should inquiries go?')}</p>
      <div className="carousel-action-chips sub" role="group" aria-label={t('문의받는 방법','Inquiry channel')}>
        {carouselInquiryChannels.map(channel=><button type="button" key={channel} aria-pressed={selection.channel===channel} onClick={()=>pickChannel(channel)}>{t(...carouselChannelLabels[channel])}</button>)}
      </div>
    </>}
    {missing&&<p className="carousel-action-missing" role="status">
      {missing==='contact'?t('전화번호가 없어요. 넣으면 마지막 장에 함께 보여요.','No phone number yet. Add one to show it on the last card.')
        :t('카카오톡 채널 주소가 없어요. 홈페이지 칸에 넣으면 마지막 장에 함께 보여요.','No KakaoTalk channel link yet. Add it as the website to show it on the last card.')}
      {' '}<button type="button" onClick={()=>onOpenCompany(missing==='contact'?'contact':'website')}>{t('회사 정보 추가하기','Add company details')}</button>
    </p>}
  </div>;
}
