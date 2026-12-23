import {test} from 'node:test';
import assert from 'node:assert/strict';
import React,{useState} from 'react';
import {act,create} from 'react-test-renderer';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import ts from 'typescript-compiler';
import {carouselRecipeIds,validStoryPlan,validStoryReferences} from '../src/story-carousel.ts';

const require=createRequire(import.meta.url);
let source=await readFile(new URL('../src/CarouselEditor.tsx',import.meta.url),'utf8');
source=source.replace("import {useUiLanguage} from './ui-language';",'const useUiLanguage=()=>({t:ko=>ko});').replace("import './carousel-editor.css';",'');
// Quick edits call the network; the component contract here only needs their pure helpers.
source=source.replace(/import \{[^}]*\} from '\.\/carousel-rewrite';/,'const requestRewrite=async()=>null,rewriteLimitPerPlan=20,applyShorten=plan=>({plan,changed:0}),applyHook=plan=>plan,applyClosing=plan=>plan;');
for(const name of ['model','product','carousel-evidence-layout','story-carousel','carousel-action-presets'])source=source.replace(`from './${name}'`,`from ${JSON.stringify(new URL('../src/'+name+'.ts',import.meta.url).href)}`);
const code=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace(/from ["'](react(?:\/jsx-runtime)?)["']/g,(_,name)=>`from ${JSON.stringify(pathToFileURL(require.resolve(name)).href)}`);
const {CarouselEditor}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const photos=[{sha256:'a'.repeat(64),name:'model.png',data:'data:image/png;base64,bW9kZWw=',width:640,height:800},
  {sha256:'b'.repeat(64),name:'staff.png',data:'data:image/png;base64,c3RhZmY=',width:400,height:600},
  {sha256:'c'.repeat(64),name:'comparison.png',data:'data:image/png;base64,Y29tcGFyaXNvbg==',width:941,height:1672}];
const project={product:photos[0],references:photos.slice(1),productProfile:{category:'hospital'}};
const plan=()=>({version:3,style:'service',continuity:'원본 사진을 각 역할에 맞게 사용합니다.',compositionPolicy:'varied',referenceRoles:photos.map((photo,i)=>({referenceId:photo.sha256,role:['model','identity','before-after'][i],summary:'첨부한 원본 '+i})),
  cards:Array.from({length:4},(_,i)=>({scene:'장면 '+i,caption:'문구 '+i,body:'설명 '+i,purpose:i===0?'hook':i===3?'closing':'explain',layout:'immersive',motion:'',primarySkill:carouselRecipeIds[i],accentSkills:[],composition:['hero','comparison','editorial','closing'][i],modelPolicy:['new','none','preserve','none'][i],referenceIds:i<3?[photos[[0,2,1][i]].sha256]:[],protectedRegions:i===1?[{referenceId:photos[2].sha256,kind:'before-after',crop:{x:830,y:782,width:95,height:48}}]:i===2?[{referenceId:photos[1].sha256,kind:'identity',crop:{x:0,y:0,width:1000,height:1000}}]:[]}))});
async function render(initial=plan(),p=project){
  const state={plan:initial,renderer:undefined};
  function Harness(){const [value,setValue]=useState(initial),[busy,setBusy]=useState(false);state.plan=value;state.setBusy=setBusy;return React.createElement(CarouselEditor,{plan:value,project:p,busy,onChange:setValue});}
  await act(()=>{state.renderer=create(React.createElement(Harness));});return state;
}
// Copy fields are named by aria-label; other fields by their visible label text.
const labelled=(node,text,type)=>node.findAllByType('label').find(label=>label.children.includes(text))?.findByType(type)??node.findAll(item=>item.type===type&&item.props['aria-label']===text)[0];

test('original review binds by source hash and crop edits keep immutable originals and valid boundaries',async()=>{
  const original=structuredClone(project),state=await render(),root=state.renderer.root;
  try{
    const card=root.findByProps({'aria-label':'2번 카드 구성'}),preview=()=>card.findByProps({className:'carousel-original-preview'});
    assert.equal(preview().props.viewBox,'781 1307 90 81');
    assert.equal(preview().findByType('image').props.href,photos[2].data);
    assert.equal(root.findByProps({alt:'참조 사진 1'}).props.src,photos[0].data);
    await act(()=>labelled(card,'왼쪽 위치','input').props.onChange({target:{value:'10000'}}));
    assert.deepEqual(state.plan.cards[1].protectedRegions[0].crop,{x:905,y:782,width:95,height:48});
    assert.equal(validStoryPlan(state.plan),true);
    await act(()=>card.findAllByType('button').find(button=>button.children.includes('사진 전체 사용')).props.onClick());
    assert.equal(preview().props.viewBox,'0 0 941 1672');
    await act(()=>labelled(card,'가로 범위','input').props.onChange({target:{value:'-10'}}));
    await act(()=>labelled(card,'왼쪽 위치','input').props.onChange({target:{value:'9999'}}));
    assert.deepEqual(state.plan.cards[1].protectedRegions[0].crop,{x:980,y:0,width:20,height:1000});
    assert.equal(validStoryPlan(state.plan),true);assert.equal(validStoryReferences(state.plan,photos.map(asset=>({id:asset.sha256,purpose:'subject'}))),true);
    assert.equal(preview().findByType('image').props.href,photos[2].data);
    assert.deepEqual(project,original);
  }finally{await act(()=>state.renderer.unmount());}
});

test('new model choice remains editable after selecting none while staff identity never exposes replacement',async()=>{
  const state=await render(),root=state.renderer.root;
  try{
    const card=root.findByProps({'aria-label':'1번 카드 구성'}),staff=root.findByProps({'aria-label':'3번 카드 구성'});
    const choice=()=>labelled(card,'광고 속 인물','select');
    assert.deepEqual(choice().findAllByType('option').map(option=>option.children[0]),['원본 인물 유지','새 광고 모델','인물 없이']);
    await act(()=>choice().props.onChange({target:{value:'none'}}));assert.equal(choice().props.value,'none');
    await act(()=>choice().props.onChange({target:{value:'preserve'}}));assert.equal(state.plan.cards[0].modelPolicy,'preserve');
    assert.equal(staff.findAllByType('label').filter(label=>label.children.includes('광고 속 인물')).length,0);
    assert.equal(state.plan.cards[2].modelPolicy,'preserve');
    const visible=JSON.stringify(state.renderer.toJSON());for(const recipe of state.plan.cards.map(card=>card.primarySkill))assert.equal(visible.includes(recipe),false);
    await act(()=>state.setBusy(true));assert.equal(root.findByType('fieldset').props.disabled,true);
  }finally{await act(()=>state.renderer.unmount());}
});

test('legacy cards keep their exact fields and v3 warnings do not invent preserved photos',async()=>{
  const v3=plan();
  for(const version of [1,2]){
    const previous={...(version===2?{version:2,style:'service'}:{}),continuity:v3.continuity,cards:v3.cards.map(({scene,caption,body,purpose,layout,motion})=>version===2?{scene,caption,body,purpose,layout,motion}:{scene,caption})};
    const state=await render(previous);
    try{
      const card=state.renderer.root.findByProps({'aria-label':'1번 카드 구성'}),input=labelled(card,'이미지에 넣을 문구','input');
      assert.equal(input.props.maxLength,version===2?60:80);
      await act(()=>input.props.onChange({target:{value:'수정한 이전 문구'}}));
      assert.deepEqual(Object.keys(state.plan.cards[0]).sort(),Object.keys(previous.cards[0]).sort());
      assert.equal(state.plan.cards[0].caption,'수정한 이전 문구');assert.equal(validStoryPlan(state.plan),true);
    }finally{await act(()=>state.renderer.unmount());}
  }
  const repeated=plan();repeated.cards=repeated.cards.map(card=>({...card,composition:'hero',primarySkill:carouselRecipeIds[0]}));
  const state=await render(repeated,{...project,references:[photos[1]]});
  try{
    const root=state.renderer.root,visible=JSON.stringify(state.renderer.toJSON());
    assert.ok(visible.includes('비슷한 구성이 반복됩니다. 장면을 조정할 수 있어요.'));
    assert.ok(visible.includes('이 구성에 연결된 원본 사진을 찾을 수 없어요. 사진을 다시 첨부해 주세요.'));
    assert.equal(root.findByProps({'aria-label':'2번 카드 구성'}).findAllByType('svg').filter(svg=>svg.props.role==='img').length,0,'only the decorative pencil remains');
    assert.equal(root.findByType('fieldset').props.disabled,false);
  }finally{await act(()=>state.renderer.unmount());}
});
