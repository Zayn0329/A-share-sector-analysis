'use strict';
// Inputs are dated session aggregates. Never read future returns or trade logs.
const fs=require('node:fs');
const path=require('node:path');
const validDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&new Date(d).toISOString().slice(0,10)===d;
const grade=(x,bands)=>bands.filter(v=>x>=v).length*5;
function classify(score,up,down){
  if(score==null)return '数据不足';
  if(up===3)return '上涨确认';
  if(down===3)return '下跌确认';
  return score>=80?'上涨候选':score>=65?'震荡偏强':score>=40?'震荡':score>=25?'震荡偏弱':'下跌候选';
}
function calculate(days){
  const rows=[];
  let e,w,up=0,down=0;
  for(const [i,x] of days.entries()){
    const {date,c,h,l,amt,n,above,amv}=x;
    if(!validDate(date)||date<=days[i-1]?.date||![c,h,l,amt].every(a=>Number.isFinite(a)&&a>0)||h<c||l>c)
      throw Error('指数日期或行情异常');
    const recent=k=>days.slice(Math.max(0,i+1-k),i+1);
    const mean=(k,key)=>recent(k).reduce((s,b)=>s+b[key],0)/k;
    e=(e??c)+(c-(e??c))*2/11;
    w=(w??c)+(e-(w??c))*2/11;
    const y=i>=113?[14,28,57,114].reduce((s,k)=>s+mean(k,'c'),0)/4:null;
    const prev=rows[i-5];
    const a=recent(20),b=a.slice(0,10),z=a.slice(10);
    const high=t=>Math.max(...t.map(r=>r.h)),low=t=>Math.min(...t.map(r=>r.l));
    const rising=i>=19&&high(z)>high(b)&&low(z)>low(b);
    const trend=i>=118?6*[c>w,w>y,w>prev.w,y>prev.y,rising].filter(Boolean).length:null;
    const width=Number.isInteger(n)&&n>0&&Number.isInteger(above)&&above>=0&&above<=n?above/n:null;
    const wide=width===null?null:grade(width,[.3,.4,.5,.6,.7]);
    const ratio=i>=19?mean(5,'amt')/mean(20,'amt'):null;
    const volume=ratio===null?null:c>prev.c?(ratio>=1.05?15:10):c<prev.c?(ratio>=1.05?0:5):7.5;
    const settled=a.filter(r=>Number.isInteger(r.done)&&Number.isInteger(r.wins)&&r.wins>=0&&r.done>=r.wins);
    const done=settled.reduce((s,r)=>s+r.done,0),wins=settled.reduce((s,r)=>s+r.wins,0);
    const win=done?wins/done:null;
    const b1=settled.length===20&&done>=30?grade(win,[.35,.45,.55,.65]):null;
    const active=[0,5,10].includes(amv)?amv:null;
    const missing=[];
    if(trend===null||volume===null)missing.push('指数预热不足119日');
    if(wide===null)missing.push('缺当日沪深宽度');
    if(b1===null)missing.push(settled.length!==20?'B1 结算覆盖 '+settled.length+'/20 日':'B1 仅 '+done+' 笔，需30笔');
    if(active===null)missing.push('缺当日 0AMV');
    const score=missing.length?null:trend+wide+volume+b1+active;
    up=score>=80&&w>y&&w>prev.w&&y>prev.y&&width>=.6?Math.min(3,up+1):0;
    down=score!==null&&score<=24&&w<y&&w<prev.w&&y<prev.y&&width<=.4?Math.min(3,down+1):0;
    rows.push({date,c,w,y,rising,trend,n:n??null,above:above??null,width,wide,ratio,volume,done,wins,win,
      coverage:settled.length,b1,active,score,up,down,state:classify(score,up,down),missing:missing.join('；'),
      source:x.source||(x.captured?'盘后采集':'待补采'),captured:x.captured||null,universe:x.universe??null,eligible:x.eligible??null});
  }
  return rows;
}

// Only completed daily counts supplied by the operator enter the rolling window.
function withCounts(days,dir){
  const file=path.join(dir,'settlements.csv');
  const byDate=new Map();
  let warning='';
  try{
    const lines=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    if(lines.shift()!=='date,done,wins')throw Error();
    for(const line of lines){
      const [date,d,w,...extra]=line.split(',').map(x=>x.trim());
      if(extra.length||!validDate(date)||byDate.has(date)||!/^\d{1,6}$/.test(d)||!/^\d{1,6}$/.test(w)||+w>+d)throw Error();
      byDate.set(date,{done:+d,wins:+w});
    }
  }catch(err){
    byDate.clear();
    warning=err.code==='ENOENT'?'B1 待提供 settlements.csv':'B1 汇总格式异常，请核对日期、完结数和盈利数';
  }
  const rows=days.map(({done,wins,...day})=>({...day,...byDate.get(day.date)}));
  return {rows,warning};
}
module.exports={calculate,withCounts,classify,grade};
