import type {SyntheticEvent} from 'react';

/** 표지가 없는 영상은 첫 장면을 보여 준다. 안드로이드 앱은 재생 전에 회색 재생 그림을 늘려 놓는데, 자리를 옮기면 그 그림이 사라진다. */
export const showFirstFrame=(e:SyntheticEvent<HTMLVideoElement>)=>{const video=e.currentTarget;if(!video.currentTime)video.currentTime=.01;};
