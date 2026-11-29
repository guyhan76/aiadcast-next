import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/noto-sans-kr';
import '../../src/style.css';
import '../../src/brand-theme.css';
import '../../src/mobile-shell.css';
import {ShortformStudio} from '../../src/ShortformStudio';
import {createShortformDraft} from '../../src/shortform';
import {UiLanguageProvider} from '../../src/ui-language';

// The production component, media reader, canvas overlays and export client run unchanged.
// The Playwright spec owns authentication/capability fixtures and the local FFmpeg bridge.
function Fixture(){
  const [draft,change]=useState(createShortformDraft);
  return <UiLanguageProvider>
    <main className="app-shell" style={{maxWidth:760,margin:'0 auto',padding:16,containerType:'inline-size',containerName:'app-shell'}}>
      <ShortformStudio draft={draft} change={change} onNew={()=>change(createShortformDraft())}/>
    </main>
  </UiLanguageProvider>;
}

createRoot(document.getElementById('fixture')!).render(<Fixture/>);
