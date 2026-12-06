import {findAdField} from '../src/ad-fields.ts';

const directions = {
  fashion: 'Show the actual silhouette on the body and the detail that determines fit. For footwear, use documented medial and lateral surfaces for the correct foot and reserve one readable detail view. A shopper may check available sizes.',
  beauty: 'For skincare or makeup, pair the real package with a supported texture or application detail. For supplements, show the supplied label, ingredients and use information. Avoid invented efficacy, results and before/after images.',
  food: 'Move from the appetite appeal of the actual food to a documented serving, ingredient or pack option. Keep portions, pack size and preparation faithful. A shopper can choose a serving or pack.',
  electronics: 'Show scale in use, then one supported feature in a closer demonstration. For TVs, preserve bezel, logo and mounting while varying on-screen content to demonstrate each card’s point. Put a single buying or installation decision on the final card.',
  home: 'Show the item in its intended space, then material, fit or storage detail. Use supplied dimensions only on the card where fit matters. Invite the viewer to check their space or choose a finish.',
  leisure: 'Show the real equipment, the activity it supports and one observable choice such as size or skill level. Match grip, stance and contact points to the activity and reference.',
  packaging: 'Show the empty pack, its construction or closure and the documented packed use. For wholesale, invite a size, sample or quote inquiry supported by the offer. Preserve printed artwork and exact supplied units.',
  industrial: 'Identify the application, show the actual component and explain a documented compatibility, specification or installation condition. Invite a specification check or quote inquiry. Do not invent tolerances or certifications.',
  'other-product': 'Identify what the photographed product does, show a use or distinguishing detail visible in the material, then give the buyer one practical choice.',
  'home-services': 'Show the customer’s task, the scope of the work and what to prepare. Use documented process photos. For home visits, a service area or quote is more useful than an office address.',
  dining: 'Lead with the featured dish or drink and use distinct food, preparation or venue photos. A dine-in guest needs a location; delivery needs a documented ordering option; catering needs an occasion and headcount inquiry.',
  travel: 'Identify the particular stay, destination or activity. For lodging, show arrival, courtyard or shared space, then actual rooms; close with a date or room choice and a verified address when available. For tours, use documented itinerary or meeting information.',
  education: 'Connect a learner’s goal with an actual exercise, lesson or syllabus. Then show a supplied level, schedule or delivery format so the viewer can choose a class. Avoid invented outcomes.',
  sports: 'Connect the participant’s level to one actual movement and the session format. Show plausible body position and correct equipment; use supplied location or schedule for a class inquiry.',
  health: 'For clinical services, introduce the patient question, documented service and consultation process without promising results. For biotech, show the documented method or product and address the professional buyer.',
  property: 'Identify the specific property or service, preserve the actual layout, and show one verifiable location, plan or viewing detail. Separate a property viewing from a brokerage consultation.',
  finance: 'Explain the decision using supplied eligibility, coverage, fees or terms. Attach relevant conditions to their claim; avoid invented returns, approvals or savings. Invite checking the actual terms.',
  'lease-rental': 'Show the actual asset, its use and one choice of term or configuration. Explain supplied deposit, duration or return conditions where relevant. Invite an availability or terms check.',
  logistics: 'Show the shipment type, documented collection or handoff and delivery scope. Use real coverage, timing and temperature conditions only when supplied. Close with one shipment inquiry.',
  'brand-pr': 'Show an identifiable brand detail, its work and a documented example. Close awareness stories with the brand’s distinctive takeaway. For a named event or vacancy, adapt to the visitor or applicant.',
  professional: 'Start with a client problem, illustrate the actual process or deliverable, and support it with a documented example. Where appropriate invite a project consultation.',
  recruitment: 'Distinguish an employer hiring applicants from a staffing agency serving employers. For a vacancy, prioritize role, work and supplied conditions before inviting an application. For placement, illustrate the staffing need and invite a staffing inquiry. Never invent pay or deadlines.',
  digital: 'Use actual interface or content references to show the user task, experience and supplied plan differences. Do not invent UI, subscription prices, free trials or features. End with a relevant plan or feature check.',
  fortune: 'Explain the consultation topic and how a session works. Use documented session or reading formats; avoid certainty about personal outcomes. Invite choosing a consultation topic when appropriate.',
  'other-service': 'Describe the customer’s situation, the documented service process and one decision the audience can actually make with the supplied information.'
};

export function automaticIndustryBrief(request){
  let brief;
  try { brief=JSON.parse(request.brief); } catch { return; }
  if(brief?.version===1 && brief.authorPrompt===undefined && !brief.approvedCopy)return brief;
}

export function industryDirection(brief){
  if(!brief)return '';
  const ad=brief.advertiser;
  if(!ad)return '';
  const field=ad.field?.id;
  const fallback=ad.kind==='product'?'other-product':'other-service';
  const guide=directions[Object.hasOwn(directions,field)?field:fallback];
  return 'Industry direction for this automatic storyboard: '+guide+
    ' Use the selected sub-industry, actual subject, audience and evidence to choose which details apply; these examples are private art direction. Each middle card should answer a different customer question with a distinct source, crop or demonstration. Select the available visual skills that serve that scene. On the last card choose one audience action for a transactional brief, or one specific brand takeaway for awareness. Use an editable text invitation once, without a decorative button or a heading that repeats it. Keep only the decision-critical fact beside it; keep requested disclosures and approved copy. Explicit wording and omissions take precedence.';
}

export function isVisitCampaign(brief){
  if(!brief)return false;
  const ad=brief.advertiser;
  const item=findAdField(ad?.industry?.category,ad?.industry?.detail)?.item.id;
  const subject=String(brief.product??'');
  const description=subject+' '+String(brief.questions?.introduction??'');
  if(ad?.kind==='product'||/온라인\s*전용|배달\s*전문|delivery.only|online.only/iu.test(description))return false;
  if(['logistics','recruitment','digital','finance','fortune','professional','lease-rental'].includes(ad?.field?.id))return false;
  if(['lodging','restaurant','cafe','hospital'].includes(ad?.industry?.category))return item!=='catering' && !/케이터링|출장\s*뷔페|\bcatering\b/iu.test(description);
  if(['catering','flights','staffing','saas'].includes(item))return false;
  return /호텔|게스트하우스|숙소|펜션|한옥스테이|식당|카페|매장\s*방문|오프라인\s*(?:매장|행사)|\b(?:hotel|guesthouse|restaurant|café|cafe|visit our store)\b/iu.test(description);
}
