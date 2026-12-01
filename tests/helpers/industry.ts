import {expect,type Locator,type Page} from '@playwright/test';
import {industryKindFor,productCategories,type ProductCategory} from '../../src/industry';
import {adFields} from '../../src/ad-fields';

/** Select through the customer-facing search in either the wizard or compact editor. */
export async function selectIndustry(page:Page,category:string,container?:Locator){
 const label=productCategories.find(([id])=>id===category)?.[1];
 if(!label)throw Error(`Unknown industry: ${category}`);
 if(container){const options=container.locator('.quiet-details').first();if(await options.getAttribute('open')===null)await options.locator(':scope > summary').click();}
 if(container&&await container.locator('.industry-simple').count()){
  const kind=industryKindFor(category as ProductCategory);
  const subject=container.locator('.ad-subject-kind').getByRole('button',{name:kind==='product'?'상품':'서비스',exact:true});
  if(await subject.getAttribute('aria-pressed')!=='true')await subject.click();
  const select=container.getByRole('combobox',{name:'업종',exact:true});
  await select.selectOption(category);
  await expect(select).toHaveValue(category==='other'||category==='services'?'':category);
  return;
 }
 const details=page.locator('.editor-details');if(!container&&await details.count()&&await details.getAttribute('open')===null)await details.locator(':scope > summary').click();
 const picker=(container??page.locator('.editor-container:visible')).getByRole('group',{name:'업종 선택',exact:true});
 const toggle=picker.getByRole('button',{name:/업종 변경/});
 if(await toggle.count()&&await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 const kind=industryKindFor(category as ProductCategory);
 const branch=picker.getByRole('button',{name:kind==='product'?'실물·규격 상품':'서비스',exact:true});
 if(await branch.getAttribute('aria-pressed')!=='true')await branch.click();
 await picker.getByRole('searchbox',{name:'업종 찾기',exact:true}).fill(label);
 await picker.getByRole('button',{name:label,exact:true}).click();
 if(await toggle.count())await expect(toggle).toContainText(label);
 else await expect(picker.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
}


/** Drive the current creation UI, never write project state to simulate a choice. */
export async function selectCreationIndustry(form:Locator,category:string){
 const candidates=adFields.flatMap(field=>field.items.filter(item=>item.category===category).map(item=>({field,item})));
 const selection=candidates.find(({item})=>item.id===category)??candidates[0];
 if(!selection)throw Error('No current creation choice for '+category);
 const {field,item}=selection,picker=form.locator('.ad-field-picker');
 const type=picker.getByRole('button',{name:field.kind==='product'?/^(상품|Product)$/:/^(서비스|Service)$/,exact:true});
 await expect(type).toBeVisible();if(await type.getAttribute('aria-pressed')!=='true')await type.click();
 const fields=picker.getByRole('combobox',{name:/^(분야|Field)$/});await fields.selectOption(field.id);await expect(fields).toHaveValue(field.id);
 const items=picker.getByRole('combobox',{name:/^(세부 업종|Industry)$/});await items.selectOption(item.id);await expect(items).toHaveValue(item.id);
}
