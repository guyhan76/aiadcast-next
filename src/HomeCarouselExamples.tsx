import {useState} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {ImageReview} from './ImageReview';
import {useUiLanguage} from './ui-language';
import gallery from './assets/home-carousel-gallery.json';
import './home-carousel-examples.css';

type Series={key:string;label:string[];cards:number};
const examples:Series[]=gallery;
const assets=import.meta.glob('./assets/home-series/*/*.webp',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
const image=(entry:Series,page:number)=>assets['./assets/home-series/'+entry.key+'/'+String(page+1).padStart(2,'0')+'.webp'];

export function HomeCarouselExamples(){
  const {t}=useUiLanguage();
  const [selected,setSelected]=useState<Series|null>(null),[page,setPage]=useState(0);
  if(!examples.length)return null;
  const label=(item:Series)=>t(item.label[0],item.label[1]);
  function turn(step:number){
    if(selected)setPage(current=>Math.max(0,Math.min(selected.cards-1,current+step)));
  }
  return <section className="home-series" aria-label={t('캐러셀 광고 예시','Carousel ad examples')}>
    <div className="showcase-heading"><strong>{t('캐러셀 광고 예시','Carousel ad examples')}</strong></div>
    <ul className="home-series-covers">{examples.map(entry=><li key={entry.key}>
      <button type="button" aria-haspopup="dialog" onClick={()=>{setPage(0);setSelected(entry);}}>
        <img src={image(entry,0)} loading="lazy" decoding="async" alt=""/>
        <span>{label(entry)}</span><small>{t(entry.cards+'장',entry.cards+' cards')}</small>
      </button>
    </li>)}</ul>
    {selected&&<ImageReview label={label(selected)} onClose={()=>setSelected(null)} onPageChange={turn} navigation={
      <div className="home-series-paging">
        <button type="button" disabled={page===0} onClick={()=>turn(-1)} aria-label={t('이전 카드','Previous card')}><ChevronLeft size={20}/></button>
        <span aria-live="polite">{page+1} / {selected.cards}</span>
        <button type="button" disabled={page===selected.cards-1} onClick={()=>turn(1)} aria-label={t('다음 카드','Next card')}><ChevronRight size={20}/></button>
      </div>}>
      <img src={image(selected,page)} alt={t(label(selected)+' 광고 '+(page+1)+'번째 카드',label(selected)+' advertisement, card '+(page+1))}/>
    </ImageReview>}
  </section>;
}
