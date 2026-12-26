import {createContext,useCallback,useContext,useEffect,useMemo,useState} from 'react';
import type {ReactNode} from 'react';
import {Globe2} from 'lucide-react';
import {uiEnglish} from './ui-translations';
import './i18n.css';

export type UiLanguage='ko'|'en';
export const uiLanguageStorageKey='aiadcast.ui-language';
// Earlier versions stored their built-in English default as if the user had chosen it.
const uiLanguageChoiceKey='aiadcast.ui-language-choice';
const supported=(value:string|null|undefined):value is UiLanguage=>value==='ko'||value==='en';
// Unsupported languages are skipped; English remains the fallback for global visitors.
export function deviceUiLanguage(languages:readonly string[],nativeApp=false):UiLanguage {
 const preferred=languages.map(tag=>tag.toLowerCase().split(/[-_]/)[0]).filter(supported);
 // Android may move English ahead of the phone's first language when the APK has no
 // Korean resources, so inside the app any Korean entry means a Korean reader.
 if(nativeApp&&preferred.includes('ko'))return 'ko';
 return preferred[0]??'en';
}
export function initialUiLanguage():UiLanguage {
 const requested = new URLSearchParams(window.location.search).get('lang');
 if (supported(requested)) return requested;
 try {const saved=localStorage.getItem(uiLanguageStorageKey);if(saved==='ko'||saved==='en'&&localStorage.getItem(uiLanguageChoiceKey))return saved;} catch {/* Browsers may block storage. */}
 return deviceUiLanguage(navigator.languages?.length?navigator.languages:[navigator.language??''],'AiadcastNative' in window);
}
// Drop that automatic English once; from then on every stored value is a real choice.
function forgetAutomaticEnglish(){try{if(localStorage.getItem(uiLanguageChoiceKey))return;if(localStorage.getItem(uiLanguageStorageKey)==='en')localStorage.removeItem(uiLanguageStorageKey);localStorage.setItem(uiLanguageChoiceKey,'1');}catch{/* Browsers may block storage. */}}
// Only a choice is stored. A detected language keeps following the device.
function rememberUiLanguage(language:UiLanguage){try{localStorage.setItem(uiLanguageStorageKey,language);}catch{/* Keep the choice in memory when storage is unavailable. */}}
type UiContext={language:UiLanguage;setLanguage:(language:UiLanguage)=>void;t:(ko:string,en:string)=>string;text:(ko:string)=>string};
const UiLanguageContext=createContext<UiContext|null>(null);
export function UiLanguageProvider({children}:{children:ReactNode}){
 const [language,updateLanguage]=useState<UiLanguage>(initialUiLanguage);
 const setLanguage=useCallback((next:UiLanguage)=>{rememberUiLanguage(next);updateLanguage(next);},[]);
 useEffect(() => {
  forgetAutomaticEnglish();
  const url = new URL(window.location.href);
  const requested = url.searchParams.get('lang');
  if (supported(requested)) {
   rememberUiLanguage(requested);
   url.searchParams.delete('lang');
   window.history.replaceState(window.history.state, '', url.href);
  }
 }, []);
 useEffect(()=>{document.documentElement.lang=language;},[language]);
 const value=useMemo<UiContext>(()=>({language,setLanguage,t:(ko,en)=>language==='ko'?ko:en,text:ko=>language==='ko'?ko:(uiEnglish[ko]??(uiEnglish[ko.trim()]!==undefined?ko.replace(ko.trim(),uiEnglish[ko.trim()]):ko))}),[language,setLanguage]);
 return <UiLanguageContext.Provider value={value}>{children}</UiLanguageContext.Provider>;
}
export function useUiLanguage(){const context=useContext(UiLanguageContext);if(!context)throw new Error('UiLanguageProvider is required.');return context;}
export function LanguageSwitcher(){
 const {language,setLanguage,t}=useUiLanguage();
 return <label className="ui-language-switch"><Globe2 size={16} aria-hidden="true"/><span className="sr-only">{t('앱 언어','App language')}</span><select aria-label={t('앱 언어','App language')} value={language} onChange={e=>setLanguage(e.target.value as UiLanguage)}><option value="ko">한국어</option><option value="en">English</option></select></label>;
}

// Reuse shared controls where the destination of the action has a different
// name (for example, applying an edit to a photo instead of a video opening).
export function UiCopyScope({labels,children}:{labels:ReadonlyMap<string,readonly [string,string]>;children:ReactNode}){
 const context=useUiLanguage();
 const value=useMemo<UiContext>(()=>({...context,t:(ko,en)=>{
  const replacement=labels.get(ko);
  return replacement?context.t(...replacement):context.t(ko,en);
 }}),[context,labels]);
 return <UiLanguageContext.Provider value={value}>{children}</UiLanguageContext.Provider>;
}
