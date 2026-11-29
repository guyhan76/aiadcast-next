import {useUiLanguage} from './ui-language';
import type {StoryPlan,StoryCard} from './story-carousel';

export function CarouselEditor({plan,onChange,busy}:{plan:StoryPlan;onChange:(plan:StoryPlan)=>void;busy:boolean}){
  const {t}=useUiLanguage();
  const count=plan.cards.length;
  const label=(index:number)=>index===0?t('첫 장 · 관심 끌기','Opening · hook'):index===count-1?(plan.cards[index].purpose==='closing'?t('마지막 장 · 핵심 정리','Closing · takeaway'):t('마지막 장 · 행동 안내','Closing · next step')):t('이야기 전개','Story');
  function edit(index:number,field:keyof StoryCard,value:string){
    onChange({...plan,cards:plan.cards.map((card,i)=>i===index?{...card,[field]:value}:card)});
  }
  const shared=<label>{t('공통 연출','Shared visual direction')}<textarea value={plan.continuity} maxLength={320} onChange={e=>onChange({...plan,continuity:e.target.value})}/></label>;
  return <fieldset disabled={busy} className="carousel-editor">
    {plan.version===2?<details className="carousel-direction"><summary>{t('전체 연출 조정','Adjust shared direction')}</summary>{shared}</details>:shared}
    {plan.cards.map((card,i)=><section key={i}>
      <h3><span>{i+1} / {count}</span>{label(i)}</h3>
      <label>{t('이미지에 넣을 문구','On-image caption')}<input maxLength={plan.version===2?60:80} value={card.caption} onChange={e=>edit(i,'caption',e.target.value)}/></label>
      {plan.version===2&&<label>{t('짧은 설명','Supporting copy')}<textarea rows={2} maxLength={140} value={card.body??''} onChange={e=>edit(i,'body',e.target.value)}/></label>}
      <label>{t('장면','Scene')}<textarea rows={3} maxLength={360} value={card.scene} onChange={e=>edit(i,'scene',e.target.value)}/></label>
      {plan.version===2&&<details className="carousel-direction"><summary>{t('배치·움직임 조정','Adjust layout and motion')}</summary>
        <label>{t('화면 배치','Layout')}<select value={card.layout} onChange={e=>edit(i,'layout',e.target.value)}><option value="immersive">{t('이미지를 크게','Large visual')}</option><option value="editorial">{t('설명과 이미지 나란히','Text beside the visual')}</option></select></label>
        <label>{t('영상으로 만들 때의 움직임','Motion when used in a video')}<input maxLength={120} value={card.motion??''} onChange={e=>edit(i,'motion',e.target.value)}/></label>
      </details>}
    </section>)}
  </fieldset>;
}
