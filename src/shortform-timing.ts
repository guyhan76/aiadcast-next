export const shortformFps=24;

// Allocate whole frames against the total duration. Rounding every scene
// independently can turn an allowed 60-second composition into 60.125 seconds.
export function shortformFrameCounts(durations:readonly number[]):number[] {
  if(durations.some(value=>!Number.isFinite(value)||value<0||value>60))throw Error('INVALID_SHORTFORM_DURATION');
  const exact=durations.map(seconds=>seconds*shortformFps),frames=exact.map(Math.floor);
  let remaining=Math.round(durations.reduce((sum,value)=>sum+value,0)*shortformFps)-frames.reduce((sum,value)=>sum+value,0);
  const order=exact.map((value,index)=>({index,remainder:value-frames[index]})).sort((a,b)=>b.remainder-a.remainder||a.index-b.index);
  for(const item of order){if(remaining--<=0)break;frames[item.index]++;}
  return frames;
}
