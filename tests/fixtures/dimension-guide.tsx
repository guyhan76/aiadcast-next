import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import '@fontsource-variable/noto-sans-kr';
import '../../src/style.css';
import '../../src/simple-ad-result.css';
import {DimensionGuide} from '../../src/DimensionGuide';
import type {GeneratedAsset} from '../../src/generated';
import {UiLanguageProvider} from '../../src/ui-language';

const root=createRoot(document.getElementById('fixture')!);
// This test page is not a product entry point. It renders the preserved
// historical diagram from the exact result accepted in the actual app.
Object.assign(window,{renderHistoricalGuide(result:GeneratedAsset){
 flushSync(()=>root.render(<UiLanguageProvider><DimensionGuide result={result}/></UiLanguageProvider>));
}});
