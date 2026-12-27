'use strict';
const avg = a => a.reduce((s,x)=>s+x,0)/a.length;
const high = a => Math.max(...a.map(x=>x.h));
const low = a => Math.min(...a.map(x=>x.l));
const ema = (prev,x,n) => prev + 2*(x-prev)/(n+1);

// Process chronologically. Every observation uses only bars through this close.
function analyze(raw, cutoff) {
  const bars=[];
  let k=50,d=50,e,w,fast,slow;
  for (const [date,...values] of raw) {
    if (date>cutoff) continue;
    const [o,c,h,l,v]=values.slice(0,5).map(Number);
    const p=bars.at(-1);
    if (!/^\d{4}-\d\d-\d\d$/.test(date)||date<=p?.date||
        ![o,c,h,l,v].every(Number.isFinite)||l<=0||l>Math.min(o,c)||h<Math.max(o,c)||v<0)
      throw Error('日线异常');
    if (!v) continue;
    const x={date,o,c,h,l,v};
    const prev=n=>n ? bars.slice(-n) : [];
    const last=n=>[...prev(n-1),x];
    const ma=n=>avg(last(n).map(b=>b.c));
    const nine=last(9), min=low(nine), span=high(nine)-min;
    k=(2*k+(span?100*(c-min)/span:50))/3;
    d=(2*d+k)/3;
    e=ema(e??c,c,10);
    w=ema(w??c,e,10);
    fast=ema(fast??c,c,12);
    slow=ema(slow??c,c,26);
    const dif=fast-slow;
    const y=avg([14,28,57,114].map(ma));
    const j=3*k-2*d,change=100*(c/(p?.c||c)-1);
    Object.assign(x,{w,y,k,d,j,dif,change});
    bars.push(x);
  }
  if (bars.length<140) throw Error('有效日线不足 140 根');
  return bars.slice(-60);
}

function parseQuotes(text,symbols){
  const rows=[];
  for(const [,symbol,payload] of text.matchAll(/v_((?:sh60|sh68|sz00|sz30)\d{4})="([^"]+)"/g)){
    const a=payload.split('~'),name=a[1]?.trim(),stamp=a[30]||'';
    if(!symbols.includes(symbol)||a[2]!==symbol.slice(2)||!name||/ST|退/i.test(name)||!/[\u3400-\u9fff]/.test(name)||
       !/^\d{14}$/.test(stamp))continue;
    const [price,prev,open,high,low]=[3,4,5,33,34].map(i=>Number(a[i]));
    if(![price,prev,open,high,low].every(v=>Number.isFinite(v)&&v>0)||
       low>Math.min(open,price)||high<Math.max(open,price)||!(Number(a[6])>0))continue;
    const date=stamp.slice(0,8).replace(/(\d{4})(\d\d)(\d\d)/,'$1-$2-$3');
    rows.push({symbol,name,price,prev,open,high,low,date,time:stamp.slice(8).match(/../g).join(':')});
  }
  return rows;
}

// Chart annotations for the watch panel.
function study(bars){
  const x=bars.at(-1),p=bars.at(-2);
  const result={b101:x.w>x.y&&x.c>x.y&&x.w>p.w&&x.y>p.y&&x.j<13&&x.dif>0,
    gap:100*(x.c/x.y-1),wave:null};
  const big=b=>b.c>b.o&&b.change>=5-1e-8;
  const i=bars.findIndex((b,n)=>n>=bars.length-20&&big(b)&&b.v>=3*avg(bars.slice(n-5,n).map(v=>v.v)));
  if(i<0)return result;
  const last=bars.length-1;
  let end=i,peak=i;
  for(let n=i+1;n<=last;n++)if(bars[n].c>bars[end].c)end=n;
  if(end===i||last-end<2)return result;
  const build=bars.slice(i,end+1),pull=bars.slice(end+1);
  if(build.filter(big).length<2)return result;
  for(let n=i;n<=end;n++)if(bars[n].c>bars[n].o&&bars[n].v>bars[peak].v)peak=n;
  const base=bars[peak].v;
  let streak=0;
  for(let n=last;n>end&&bars[n].v<bars[n-1].v;n--)streak++;
  result.wave={start:bars[i].date,end:bars[end].date,peak:bars[peak].date,
    ratio:100*x.v/base,streak,
    pressure:100*Math.max(0,...bars.slice(peak+1).filter(b=>b.c<b.o).map(b=>b.v))/base,
    average:100*avg(pull.map(b=>b.v))/avg(build.map(b=>b.v))};
  return result;
}

function opening(series,date){
  if(!Array.isArray(series))return null;
  const parts=['0935','0940'].map(end=>series.filter(row=>row[0]===date+end));
  if(parts.some(part=>part.length!==1))return null;
  const bars=parts.map(([row])=>row.slice(1,6).map(Number));
  for(const bar of bars){
    const [o,c,h,l]=bar;
    if(bar.length!==5||!bar.every(v=>Number.isFinite(v)&&v>0)||l>Math.min(o,c)||h<Math.max(o,c))return null;
  }
  return {open:bars[0][0],low:Math.min(bars[0][3],bars[1][3])};
}
module.exports={analyze,parseQuotes,study,opening};