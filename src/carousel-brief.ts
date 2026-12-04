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
