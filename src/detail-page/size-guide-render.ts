import type {SpecBlock} from './schema.ts';

// Four columns at most per panel. Repeat the size key so a wide table still
// works in a phone screenshot or a JPEG, without horizontal scrolling.
export function renderSizeGuide(b:SpecBlock, esc:(s:string)=>string) {
  const g=b.sizeGuide!;
  let panels='';
  for(let c=1;c<g.columns.length;c+=3) {
    const cols=[0,...g.columns.slice(c,c+3).map((_,j)=>c+j)];
    panels+='<table><thead><tr>'+cols.map(i=>'<th scope="col">'+esc(g.columns[i])+'</th>').join('')+
      '</tr></thead><tbody>'+g.rows.map(row=>'<tr><th scope="row">'+esc(row[0])+'</th>'+
        cols.slice(1).map(i=>'<td>'+esc(row[i])+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  }
  return '<div class="size-guide"><div class="sg-caption">SIZE GUIDE</div><h2>'+
    (b.title?.length?b.title:['사이즈 가이드']).map(esc).join('<br>')+'</h2>'+panels+'</div>';
}

export const sizeGuideCss=`
.size-guide{--sg-ink:var(--dark,var(--pr-bg,#211d1c));color:var(--sg-ink);text-align:left;line-height:1.35;overflow-wrap:anywhere;letter-spacing:-.025em}
.folio .size-guide{padding:68px 54px;background:var(--paper)}
.size-guide .sg-caption{font-size:25px;font-weight:750;letter-spacing:.13em;display:flex;align-items:center;gap:15px}
.size-guide .sg-caption:before{content:"";width:42px;height:4px;background:currentColor}
.page .size-guide h2{margin:19px 0 40px;font:800 55px/1.18 P,sans-serif;letter-spacing:-.045em;text-align:left;color:inherit}
.size-guide table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:35px;text-align:center;font-variant-numeric:tabular-nums;background:#fff;color:#201e1d}
.size-guide table+table{margin-top:38px}
.size-guide th,.size-guide td{padding:21px 10px;vertical-align:middle}
.size-guide thead th{background:var(--sg-ink);color:white;font-size:32px;font-weight:650;line-height:1.32}
.size-guide tbody th{font-weight:700}
.size-guide tbody tr:nth-child(even){background:#0000000b}
`;
