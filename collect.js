'use strict';
// Runs in a worker. Dated snapshots stay under the local profile, outside the web root.
const fs=require('node:fs'),path=require('node:path');
const {parentPort,workerData}=require('node:worker_threads');
const {calculate,withCounts}=require('./environment');
const {active}=require('./active');
const {parseQuotes}=require('./indicators');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const tell=message=>parentPort?.postMessage({message});
const read=(file,empty)=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):empty;
function write(file,data){
  const tmp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(data));fs.renameSync(tmp,file);
}
async function request(url,encoding='utf8'){
  const res=await fetch(url,{signal:AbortSignal.timeout(12000),headers:{'User-Agent':'Mozilla/5.0'}});
  if(!res.ok)throw Error('行情源 HTTP '+res.status);
  return new TextDecoder(encoding).decode(await res.arrayBuffer());
}
async function indexDays(cutoff,saved){
  try{return await eastIndex(cutoff);}catch{
    const rows=new Map();
    for(const root of roots()){
      const file=path.join(root,'sh','lday','sh000300.day');
      if(!fs.existsSync(file))continue;
      const buf=fs.readFileSync(file);
      for(let i=Math.max(0,buf.length-320*32);i+32<=buf.length;i+=32){
        const date=String(buf.readUInt32LE(i)).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
        if(date<=cutoff)rows.set(date,{date,c:buf.readUInt32LE(i+16)/100,h:buf.readUInt32LE(i+8)/100,
          l:buf.readUInt32LE(i+12)/100,amt:buf.readFloatLE(i+20)});
      }
    }
    const a=(await request('https://qt.gtimg.cn/q=sh000300')).split('~');
    const date=a[30].slice(0,8).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
    if(date<=cutoff&&a[30].slice(8)>='150000'){
      const cal=JSON.parse(await request('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000300,day,,,320,qfq')).data.sh000300.day;
      const i=cal.findIndex(r=>r[0]===date);
      if(i>0&&(rows.has(cal[i-1][0])||saved.has(cal[i-1][0])))rows.set(date,{date,c:+a[3],h:+a[33],l:+a[34],amt:+a[35].split('/')[2]});
    }
    return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
  }
}
async function eastIndex(cutoff){
  const url='https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000300&klt=101&fqt=0&lmt=320&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57';
  const {data}=JSON.parse(await request(url));
  if(data?.code!=='000300'||!data.klines?.length)throw Error('沪深300日线不可用');
  return data.klines.map(line=>{
    const [date,,c,h,l,,amt]=line.split(',');
    return {date,h:+h,l:+l,c:+c,amt:+amt};
  }).filter(r=>r.date<=cutoff);
}
function roots(){
  const base=process.env.LOCALAPPDATA;
  return [process.env.MONEY_TDX,base&&path.join(base,'VirtualStore','Program Files (x86)','new_tdx','vipdoc'),
    'C:/Program Files (x86)/new_tdx/vipdoc','C:/new_tdx/vipdoc','D:/new_tdx/vipdoc']
    .filter(dir=>dir&&fs.existsSync(path.join(dir,'sh','lday')));
}
function localBars(symbol,date){
  const file=path.join(symbol.slice(0,2),'lday',symbol+'.day');
  let bars=[];
  for(const root of roots()){
    const name=path.join(root,file);
    if(!fs.existsSync(name))continue;
    const raw=fs.readFileSync(name),list=[];
    for(let i=Math.max(0,raw.length-32*325);i+32<=raw.length;i+=32){
      const day=String(raw.readUInt32LE(i)).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
      const v=raw.readUInt32LE(i+24);
      if(day>=date||!v)continue;
      list.push([day,...[4,16,8,12].map(k=>raw.readUInt32LE(i+k)/100),v]);
    }
    if(list.length&&(!bars.length||list.at(-1)[0]>bars.at(-1)[0]))bars=list;
  }
  return bars;
}
async function directory(){
  const symbols=new Set();
  for(const root of roots())for(const market of ['sh','sz']){
    const dir=path.join(root,market,'lday');
    if(fs.existsSync(dir))for(const file of fs.readdirSync(dir)){
      if(/^(sh60|sh68|sz00|sz30)\d{4}\.day$/.test(file))symbols.add(file.slice(0,8));
    }
  }
  if(symbols.size>=5000)return [...symbols].sort();
  for(let page=1;page<=100;page++){
    const list=JSON.parse(await request('https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page='+page+'&num=80&sort=symbol&asc=1&node=hs_a'));
    if(!Array.isArray(list))throw Error('沪深目录缺页');
    for(const {symbol} of list)if(/^(sh60|sh68|sz00|sz30)\d{4}$/.test(symbol))symbols.add(symbol);
    if(list.length<80&&symbols.size>=4000)return [...symbols];
    if(page%10===0)tell('读取沪深目录 · '+page+' 页');
    await wait(150);
  }
  throw Error('沪深目录覆盖不足');
}
async function quotes(date){
  const symbols=await directory(),stocks={};
  let received=0;
  for(let i=0;i<symbols.length;i+=90){
    const part=symbols.slice(i,i+90);
    let text;
    for(let attempt=0;attempt<3;attempt++){
      try{
        text=await request('https://qt.gtimg.cn/q='+part.join(','),'gbk');
        if(text.includes('~'))break;
      }catch{ /* retry a transient missing batch */ }
      await wait(1200);
    }
    if(!text?.includes('~'))throw Error('快照覆盖不足');
    const volume=new Map([...text.matchAll(/v_(\w+)="([^"]+)"/g)].map(m=>[m[1],Number(m[2].split('~')[6])*100]));
    received+=volume.size;
    for(const r of parseQuotes(text,part)){
      if(r.date!==date||r.time<'15:00:00'||!/^(sh60|sh68|sz00|sz30)\d{4}$/.test(r.symbol))continue;
      stocks[r.symbol]=[r.open,r.price,r.high,r.low,volume.get(r.symbol),r.prev];
    }
    tell('复核收盘状态 · '+Math.min(i+90,symbols.length)+' / '+symbols.length);
    await wait(220);
  }
  if(received<symbols.length*.95||Object.keys(stocks).length<symbols.length*.85)
    throw Error('当日有效报价覆盖不足，等待盘后数据');
  return {stocks,universe:symbols.length};
}
// Earlier local bars only warm up indicators. Only date-matched quotes can qualify.
function observe(days,snapshots){
  const today=days.at(-1),date=today.date;
  const stocks=snapshots.at(-1).stocks;
  let n=0,above=0;
  const calendar=new Map(days.map((d,i)=>[d.date,i]));
  for(const [symbol,values] of Object.entries(stocks)){
    try{
      const history=new Map(localBars(symbol,date).map(b=>[b[0],b]));
      for(const s of snapshots){
        const row=s.stocks[symbol];
        if(row)history.set(s.date,[s.date,...row]);
      }
      const bars=[...history.values()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-320);
      if(bars.length<20||calendar.get(bars.at(-2)[0])!==days.length-2)continue;
      // Keep cached raw closes on today's scale across known ex-right reference changes.
      let factor=1;
      for(let j=bars.length-1;j>=0;j--){
        const bar=bars[j],ref=bar[6];
        for(let k=1;k<=4;k++)bar[k]*=factor;
        if(j&&ref&&calendar.get(bar[0])===calendar.get(bars[j-1][0])+1)factor*=ref/bars[j-1][2];
      }
      n++;
      if(values[1]>bars.slice(-20).reduce((s,b)=>s+b[2],0)/20+1e-10)above++;
    }catch{ /* Invalid or unreadable histories never enter the denominator. */ }
  }
  const eligible=Object.keys(stocks).length;
  return {date,eligible,n:n>=eligible*.95?n:null,above};
}
async function run({home,dir,cutoff,now,offline=false}){
  fs.mkdirSync(dir,{recursive:true});
  const db=path.join(dir,'sessions.json'),file=path.join(dir,'history.json');
  const saved=read(db,[]);
  const map=new Map(saved.map(x=>[x.date,x]));
  let countsWarning='';
  let warning='';
  const previous=read(file,[]);
  function save(){
    const stamp=offline?now:new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' ');
    const days=[...map.values()].filter(d=>d.date<=cutoff).sort((a,b)=>a.date.localeCompare(b.date));
    const old=new Map(previous.map(r=>[r.date,r]));
    const counts=withCounts(days,dir);
    countsWarning=counts.warning;
    const rows=calculate(counts.rows).filter(r=>r.date>='2024-01-01').map(r=>{
      const before=old.get(r.date);
      const change=before&&JSON.stringify({...before,recorded:null})===JSON.stringify({...r,recorded:null});
      return {...r,recorded:change?before.recorded:stamp};
    });
    if(days.length&&days.length>=saved.length&&rows.length>=previous.length){
      write(db,days);write(file,rows);
    }
    return days;
  }
  if(saved.length)save();
  if(!offline){
    try{
      const idx=await indexDays(cutoff,map);
      if(!idx.length)throw Error('指数数据延迟');
      const last=[...map.keys()].sort().at(-1);
      if(last&&last<idx[0].date)throw Error('缺少连续指数日历');
      for(const r of idx)if(!last||r.date>last)map.set(r.date,r);
      if(last&&idx.at(-1).date<last)warning='指数源延迟，保留已核验日期';
    }catch{warning='沪深300更新失败，保留已核验日期';}
  }
  const am=await active(home,cutoff);
  for(const a of am.rows){
    const day=map.get(a.date);
    if(day)day.amv=a.next==null?5:a.next*10;
  }
  const days=save(),day=days.at(-1);
  if(day&&!offline&&!warning&&(!day.captured||!day.n)){
    const snapshot=d=>path.join(dir,d.date+'.json');
    const latest=read(snapshot(day),null)||{date:day.date,...await quotes(day.date),
      stamp:new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' ')};
    write(snapshot(day),latest);
    tell('计算 MA20 宽度');
    const sessions=days.slice(-160,-1).map(d=>read(snapshot(d),null));
    sessions.push(latest);
    Object.assign(latest,observe(days,sessions.filter(Boolean)));
    write(snapshot(day),latest);
    Object.assign(day,{n:latest.n,above:latest.above,universe:latest.universe,eligible:latest.eligible,
      captured:latest.stamp});
    save();
    if(!latest.n)warning='日线预热不足，请更新通达信日线';
  }
  return [warning||'已核对盘后数据',countsWarning].filter(Boolean).join(' · ');
}
module.exports={run,observe};
if(parentPort)run(workerData).then(message=>tell(message)).catch(e=>{
  tell('待补采 · '+(e.message.includes('覆盖不足')?e.message:'请检查行情网络、本地日线和存档目录'));
  process.exitCode=1;
});