import React,{useLayoutEffect,useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/noto-sans-kr';
import '../../src/style.css';
import {DimensionAnnotationPanel} from '../../src/DimensionAnnotationPanel';
import {SimpleAdResult} from '../../src/SimpleAdResult';
import {UiLanguageProvider} from '../../src/ui-language';
import type {Project} from '../../src/model';

const key='test-only.historical-annotation';
function Fixture({initial}:{initial:Project}){
 const [project,change]=useState(initial);
 useLayoutEffect(()=>{sessionStorage.setItem(key,JSON.stringify(project));},[project]);
 return <UiLanguageProvider>
  <DimensionAnnotationPanel project={project} change={change}/>
  <SimpleAdResult project={project} change={change} onEdit={()=>{}} onCreativeDraft={async()=>{}} onAutoHandled={()=>{}}/>
 </UiLanguageProvider>;
}
const root=createRoot(document.getElementById('fixture')!);
function renderHistoricalAnnotation(project:Project){
 flushSync(()=>root.render(<Fixture key={project.id} initial={project}/>));
}
Object.assign(window,{renderHistoricalAnnotation});
const saved=sessionStorage.getItem(key);
if(saved)renderHistoricalAnnotation(JSON.parse(saved));
