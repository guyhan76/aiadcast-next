import {industryDirections,productCategories} from '../src/industry.ts';

// Drafts saved by earlier app versions can still carry these stock lines as copy.
const stockLines=new Set(['일상에 더하는 새로운 가치','A distinctive everyday presence.','Details that make the difference.','Thoughtfully prepared for your everyday.',
 ...productCategories.flatMap(([category])=>industryDirections(category).flatMap(d=>[d.description,d.headline]))]);
const filled=value=>typeof value==='string'&&value.trim().length>0;
const isStock=value=>filled(value)&&stockLines.has(value.trim());

export function describedByCustomer(request){
 return filled(request.productProfile?.material)||filled(request.copy?.description)&&!isStock(request.copy.description);
}
export function claimLockPrompt(request){
 const subject=request.subjectType==='service'?'service':'product';
 const stock=[request.copy?.title,request.copy?.description].filter(isStock);
 const internal='\nCLAIM LOCK: creativeDirection labels and descriptions, industry names, target audiences, marketing plans and production briefs are internal planning notes. Never print them or treat them as facts.'+(stock.length?` These lines are stock examples, not customer copy; do not print them: ${JSON.stringify(stock)}.`:'');
 if(describedByCustomer(request))return internal+` Every printed benefit, feature, material, performance, origin, delivery or certification statement must be stated in the customer's own description, copy, attributes or request. Use fewer lines or icons instead of filling a space with an unsupplied benefit.`;
 const headline=request.creativeDirection?.copyMode==='manual'
  ? 'Print the supplied title as written and add no other advertising line.'
  : `You may add at most ONE short mood headline that says nothing checkable about the ${subject}.`;
 return internal+` NO DESCRIPTION WAS SUPPLIED for this ${subject}. This overrides every general instruction to write supporting copy, benefits or feature groups. Print the ${subject} name, supplied business fields, and only those facts the customer states in their own request text or attributes. ${headline} Do not print a benefit, feature list, icon caption, material, quality, durability, comfort, performance, origin, freshness, delivery, popularity, guarantee or certification claim, and do not turn what the reference photograph seems to show into a claim. Build the page with the subject, light, colour and generous space; never leave an empty panel or placeholder. Separately requested dimension labels follow their own rules.`;
}
