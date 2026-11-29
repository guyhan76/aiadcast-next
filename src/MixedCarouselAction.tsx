import {createContext,useContext,useEffect,useRef,useState} from 'react';
import type {Project} from './model';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';

export type CarouselImageImport={id:string;files:File[];title?:string;brief?:string;captions?:string[]};
export const OpenMixedCarousel=createContext<((input:CarouselImageImport)=>void)|null>(null);

export function MixedCarouselAction({project,getFiles,disabled}:{project:Project;getFiles:()=>File[];disabled?:boolean}){
  const open=useContext(OpenMixedCarousel),{t}=useUiLanguage();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  if(!open)return null;
  async function importImages(){
    if(!open||busy||disabled)return;
    const owner=storageNamespace();setBusy(true);setError('');
    try{
      const files=getFiles();
      if(!files.length||files.length>10||files.some(file=>!file.size||!file.type.startsWith('image/')))throw Error('INVALID_CAROUSEL_IMAGES');
      if(!active.current||owner!==storageNamespace())return;
      open({id:crypto.randomUUID(),files,title:project.productName,brief:project.productProfile.material});
    }catch{if(active.current&&owner===storageNamespace())setError(t('선택한 이미지를 가져오지 못했어요. 다시 시도해 주세요.','Could not import the selected images. Please retry.'));}
    finally{if(active.current)setBusy(false);}
  }
  return <><button type="button" className="video-open" disabled={disabled||busy} onClick={()=>void importImages()}>{t('이미지·영상으로 편집','Edit with images and video')}</button>{error&&<p role="alert">{error}</p>}</>;
}
