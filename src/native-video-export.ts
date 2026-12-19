import {readNativeVersion} from './app-version';
import {hasNativeExport} from './batch-export';

// 앱 124 이하(0.2.122 무렵, 구글플레이 심사 빌드)는 사진첩에 사진(png·jpg·webp)만 저장한다.
// 영상(mp4·webm) 저장은 그 뒤 빌드부터 있다. 저장 통로(batch-export.ts)는 잠금 파일이라 여기서 판단한다.
export const LAST_PHOTO_ONLY_NATIVE_BUILD = 124;
export function canExportVideo() {
  if (!hasNativeExport()) return true;
  const code = readNativeVersion()?.versionCode;
  return code !== undefined && code > LAST_PHOTO_ONLY_NATIVE_BUILD;
}
