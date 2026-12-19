import {useEffect, useRef, useState} from 'react';
import {Clapperboard, Download} from 'lucide-react';
import {apiRequest} from './generation-client';
import {exportBatch, hasNativeExport} from './batch-export';
import {canExportVideo} from './native-video-export';
import {storageNamespace} from './beta-session';
import {videoDraft} from './VideoDurationEditor';
import {promptBrief} from './video-prompt';
import {requestAiVideo} from './video-ai-client';
import {feedMotionSeconds} from './video-duration';
import type {StudioSection} from './detail-studio/client';

// 섹션 장면을 8초 세로 영상(9:16)으로 만든다. 기존 원페이지 모션과 같은 영상 주문·과금 경로를 쓴다.
// 완성된 섹션 디자인과 장면 설명을 참고로 실제로 움직이는 광고 컷을 촬영한다(글자는 넣지 않음).

type Access = {feedMotionVideo?: {available: boolean; credits?: number}; wallet?: {unlimited?: boolean}};
const key = (image: string) => 'aiadcast.detail-studio.motion.' + storageNamespace() + '.' + image.length + '.' + image.slice(-48);

export function motionShots(section: StudioSection, productName: string): [string, string, string] {
  const scene = section.visual.slice(0, 600);
  return [
    `Open on the same scene as the first reference image (a ${section.kind} section of a premium detail page for ${productName}). ${scene}`.slice(0, 900),
    `Slow cinematic push-in with gentle parallax. Light sweeps across the product surface, soft particles and reflections drift, fabrics and hair move subtly. Keep the real product label, shape and colours exactly as in the references.`,
    `End on a clean, centred hero frame of the product with a glowing rim light, calm and premium, holding still for the last second.`,
  ];
}

/** 만든 영상은 상세페이지 프로젝트에 함께 보관한다(onVideo). 저장된 영상이 있으면 섹션 바로 아래에서 재생한다. */
export function DetailStudioMotion({image, section, productName, motion, onVideo, onRemove}: {image: string; section: StudioSection; productName: string;
  motion?: Blob; onVideo: (video: Blob) => void; onRemove: () => void}) {
  const [access, setAccess] = useState<Access>();
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'failed'>('idle');
  const [video, setVideo] = useState<string>();
  const [message, setMessage] = useState('');
  const abort = useRef<AbortController>(undefined);
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(key(image)) : null;

  useEffect(() => {
    const url = motion ? URL.createObjectURL(motion) : undefined;
    setVideo(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [motion]);
  useEffect(() => () => abort.current?.abort(), []);

  async function start(recover: boolean) {
    const ctl = new AbortController(); abort.current = ctl;
    setState('running'); setMessage('영상을 만들고 있어요 (2~4분)');
    try {
      const status = access ?? await apiRequest<Access>('/api/status', undefined, ctl.signal);
      setAccess(status);
      const credits = status.wallet?.unlimited ? 0 : status.feedMotionVideo?.credits;
      if (!status.feedMotionVideo?.available || credits === undefined) throw Error('VIDEO_TRIAL_UNAVAILABLE');
      const requestId = recover && saved ? saved : crypto.randomUUID();
      localStorage.setItem(key(image), requestId);
      const sources = [{name: 'section.jpg', kind: 'image' as const, media: image}];
      const base = {...videoDraft(sources, {kind: 'product', style: 'product', title: productName.slice(0, 80), description: section.copy.headline.replace(/\n/g, ' ').slice(0, 200), emphasis: '', contact: ''}),
        ratio: '9:16' as const, aiMusic: false, aiVoice: false};
      const draft = {...base, review: {briefKey: JSON.stringify(promptBrief(base, feedMotionSeconds)), sources, shots: motionShots(section, productName),
        captions: ['', '', ''] as [string, string, string], showCaptions: false, music: false, voice: false, musicMood: '', narration: '', contact: ''}};
      const blob = await requestAiVideo(draft, feedMotionSeconds, ctl.signal, () => undefined, [], credits, undefined, requestId, recover, 'feed-motion');
      onVideo(blob); setState('done'); setMessage('');
    } catch (e) {
      if (ctl.signal.aborted) return;
      const code = e instanceof Error ? e.message : '';
      setState('failed');
      setMessage(code === 'VIDEO_WAIT' ? '아직 만드는 중이에요. 잠시 뒤 "영상 다시 받기"를 눌러 주세요.' :
        code === 'NO_TEST_CREDITS' ? '크레딧이 부족해요.' : code === 'VIDEO_TRIAL_UNAVAILABLE' ? '지금은 영상 만들기를 쓸 수 없어요.' : '영상을 만들지 못했어요. 실패한 영상은 차감되지 않아요.');
    }
  }

  async function save() {
    if (!motion) return;
    const file = new File([motion], 'aiadcast-' + crypto.randomUUID().slice(0, 8) + '-01.mp4', {type: 'video/mp4'});
    await exportBatch([file], 'save', new AbortController().signal).catch(() => setMessage('저장하지 못했어요.'));
  }

  if (video) return <div className="dst-motion">
    <video src={video} autoPlay loop muted playsInline controls aria-label={section.title + ' 모션'}/>
    <p className="dst-motion-note">이 영상은 상세페이지에서 이 섹션 바로 아래에 들어가요.</p>
    {canExportVideo()
      ? <button type="button" onClick={() => void save()}><Download size={16}/>{hasNativeExport() ? '영상만 저장' : '영상만 받기'}</button>
      : <p className="dst-motion-note">이 앱 버전은 영상을 사진첩에 저장하지 못해요. 앱을 업데이트하면 저장할 수 있어요.</p>}
    <button type="button" onClick={onRemove}>상세페이지에서 빼기</button>
  </div>;
  return <>
    <button type="button" disabled={state === 'running'} onClick={() => void start(false)}><Clapperboard size={16}/>{state === 'running' ? '영상 만드는 중' : '영상으로'}</button>
    {saved && state !== 'running' && <button type="button" onClick={() => void start(true)}>영상 다시 받기</button>}
    {message && <p className="dst-motion-note" role="status">{message}</p>}
  </>;
}
