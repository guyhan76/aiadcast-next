import type {StoryPlan,StoryReferenceInput} from './story-carousel.ts';
import type {FooterField,Project} from './model.ts';
import {creativeSettings,carouselText} from './creative.ts';
import {findAdField} from './ad-fields.ts';
import {industryGroupFor,industryKindFor,industryLabel} from './industry.ts';

// New planning only. Historical generation requests and their fingerprints stay
// unchanged; new explicit actions also bind the final rendering contract.
// Includes JSON escaping (up to six characters per input unit) and business fields.
export const carouselBriefLimit = 48000;
export const carouselActionLimit = 400;

export function carouselPlanningBrief(project:Project){
  const profile=project.productProfile,settings=creativeSettings(project),copy=project.copy[project.locale];
  const selected=findAdField(profile.category,profile.industryDetail),group=industryGroupFor(profile.category);
  const businessField=(field:FooterField)=>{
    const value=copy[field]?.trim()??'';
    const display=!!value&&(project.footer?.[field]??true);
    // A hidden contact is not sent to the planner where it could become public
    // caption/body/scene text. The explicit flag also forbids screenshot fallback.
    return display?{display,value}:{display};
  };
  return {
    version:1,
    ...(settings.carouselPrompt!==undefined?{authorPrompt:settings.carouselPrompt}:{}),
    product:project.productName,
    objective:settings.directionId==='brand'?'auto':settings.directionId,
    advertiser:{
      kind:industryKindFor(profile.category),
      field:{id:selected?.field.id??group.id,label:selected?.field[project.locale]??group.label},
      industry:{category:profile.category,label:selected?.item[project.locale]??industryLabel(profile.category),detail:profile.industryDetail??''}
    },
    business:{company:businessField('company'),contact:businessField('contact'),email:businessField('email'),website:businessField('website')},
    questions:{introduction:carouselText(project,'description'),emphasis:carouselText(project,'request'),action:project.carouselAction??''},
    ...(settings.copyMode==='manual'&&(copy.title.trim()||copy.description.trim())?{approvedCopy:{title:copy.title,description:copy.description}}:{})
  };
}

export {preserveCarouselOffers} from './carousel-offers.ts';

export function allowsVenueAddress(brief:{authorPrompt?:unknown;approvedCopy?:unknown;questions?:object}){
  const directions=Object.values(brief.questions??{}).filter(value=>typeof value==='string').join('\n');
  return brief.authorPrompt===undefined&&!brief.approvedCopy&&
    !/(?:주소|위치\s*정보|모든\s*문구|텍스트|글씨)(?:를|는|은|도)?\s*(?:표시하지|넣지|제외|숨김|빼|없이|금지)|(?:omit|hide|exclude|no|without)\s+(?:the\s+)?(?:street\s+address|address|text|lettering)\b/iu.test(directions);
}
const venueLine=/^\s*(?:방문\s*주소|Visit\s+address)\s*[:：]\s*/iu;

// Carry a legible venue address from a matching source into the editable closing body.
// Remove the private transcription before the plan is shown, saved or sent for rendering.
export function reviewVenueAddress(draft:StoryPlan,inputs:readonly StoryReferenceInput[],brief:ReturnType<typeof carouselPlanningBrief>):StoryPlan {
  if(!draft.referenceRoles?.some(ref=>ref.summary.split(/\r?\n/).some(line=>venueLine.test(line))))return draft;
  const addresses=new Set<string>();
  const referenceRoles=draft.referenceRoles.map(ref=>{
    const lines=ref.summary.split(/\r?\n/);
    const visible=lines.filter(line=>!venueLine.test(line));
    if(visible.length===lines.length)return ref;
    if((ref.role==='subject'||ref.role==='mixed')&&inputs.some(input=>input.id===ref.referenceId&&input.purpose==='subject')){
      for(const line of lines.filter(line=>venueLine.test(line))){
        const street=line.replace(venueLine,'').trim().replace(/[ \t]+/g,' ')
          .replace(/^대한민국\s+(?=[가-힣])/u,'')
          .replace(/^([가-힣]+(?:시|도)\s+[가-힣]+(?:구|군|시))\s+\1\s+/u,'$1 ');
        if(street&&street.length<=100&&!/[@]|https?:|www\.|(?:\+82|0\d{1,2})[- )]\d{3,4}[- ]\d{4}/iu.test(street))addresses.add(street);
      }
    }
    return {...ref,summary:visible.join('\n').trim()||'Venue reference'};
  });
  const plan={...draft,referenceRoles};
  if(!allowsVenueAddress(brief)||addresses.size!==1)return plan;
  // A typed location takes precedence over a transcription from a photo.
  if(Object.values(brief.questions??{}).some(value=>/(?:주소|address)\s*[:：]/iu.test(value)))return plan;
  const [address]=addresses;
  const last=plan.cards[plan.cards.length-1],body=last.body??'';
  const compact=(value:string)=>value.normalize('NFC').replace(/\s+/gu,'');
  if(compact(last.caption+'\n'+body).includes(compact(address)))return plan;
  const combined=[address,body].filter(Boolean).join('\n');
  return combined.length<=140?{...plan,cards:[...plan.cards.slice(0,-1),{...last,body:combined}]}:plan;
}
