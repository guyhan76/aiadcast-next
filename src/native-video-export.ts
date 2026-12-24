import {readNativeVersion} from './app-version';
import {hasNativeExport} from './batch-export';

// 앱 124 이하(0.2.122 무렵, 구글플레이 심사 빌드)는 사진첩에 사진(png·jpg·webp)만 저장한다.
// 영상(mp4·webm) 저장은 그 뒤 빌드부터 있다. 저장 통로(batch-export.ts)는 잠금 파일이라 여기서 판단한다.
// 저장 통로는 공유도 같은 검사를 거쳐서, 옛 앱에서는 영상을 저장도 공유도 못 한다. 그래서 새 영상은 결제 전에 막는다.
export const oldAppVideoNotice = {ko: '이 앱 버전에서는 영상을 저장하거나 공유할 수 없어요. 앱을 업데이트한 뒤 만들어 주세요.', en: 'This app version cannot save or share videos. Update the app before creating one.'};
export const LAST_PHOTO_ONLY_NATIVE_BUILD = 124;
export function canExportVideo() {
  if (!hasNativeExport()) return true;
  const code = readNativeVersion()?.versionCode;
  return code !== undefined && code > LAST_PHOTO_ONLY_NATIVE_BUILD;
}
