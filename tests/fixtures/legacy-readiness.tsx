import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {GenerationPanel} from '../../src/GenerationPanel';
import type {Project} from '../../src/model';
import {UiLanguageProvider} from '../../src/ui-language';

function Fixture({initial}:{initial:Project}){
 const [project,change]=useState(initial),[intent,setIntent]=useState<string>(),[open,setOpen]=useState(false);
 return <UiLanguageProvider>
  <label>테스트 상품명<input value={project.productName} onChange={event=>change({...project,productName:event.target.value})}/></label>
  <button type="button" onClick={()=>{setIntent(crypto.randomUUID());setOpen(true);}}>이전 방식 생성 요청</button>
  <a href="/#home">테스트 화면 나가기</a>
  {open?<GenerationPanel project={project} change={change} simple autoRequest={intent} onAutoHandled={()=>setIntent(undefined)}/>:null}
 </UiLanguageProvider>;
}
const root=createRoot(document.getElementById('fixture')!);
Object.assign(window,{loadLegacyReadiness(project:Project){
 flushSync(()=>root.render(<Fixture initial={project}/>));
}});
