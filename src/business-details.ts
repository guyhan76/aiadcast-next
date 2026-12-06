import type {Project} from './model.ts';

// Normalize optional advertiser fields at submission, keeping visibility choices
// and the customer's independent ad copy available when the form is reopened.
export function trimBusinessDetails(project:Project):Project {
  const copy={...project.copy[project.locale]};
  for(const field of ['company','contact','email','website'] as const){
    copy[field]=copy[field]?.trim()??'';
  }
  return {...project,copy:{...project.copy,[project.locale]:copy}};
}
