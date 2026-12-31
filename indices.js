'use strict';

const fs = require('node:fs');
const path = require('node:path');

const sh = ['sh','上证指数','000001.SH','1.000001','sh000001','aShare'];
const sz = ['sz','深证成指','399001.SZ','0.399001','sz399001','aShare'];
const cyb = ['cyb','创业板指','399006.SZ','0.399006','sz399006','aShare'];
const hsi = ['hsi','恒生指数','HSI.HK','100.HSI','hkHSI','hk'];
const groups = {
  asia: [sh,hsi,cyb],
  ashare: [sh,sz,cyb],
  us: [
    ['spx','标普 500','SPX','^GSPC','us.INX','us'],
    ['ixic','纳斯达克综合','IXIC','^IXIC','us.IXIC','us'],
    ['dji','道琼斯工业','DJI','^DJI','us.DJI','us']
  ]
};
const scales = {
  aShare:[241,'09:30','10:30','11:30 / 13:00','14:00','15:00'],
  hk:[331,'09:30','10:30','12:00 / 13:00','14:30','16:00'],
  us:[391,'09:30','11:00','13:00','14:30','16:00']
};
const ny = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
function usClock(now = new Date()) {
  const stamp = ny.format(now), date = stamp.slice(0,10), time = stamp.slice(11,16);
  const weekend = [0,6].includes(new Date(date).getUTCDay());
  const us = weekend ? '休市' : time < '09:30' ? '盘前' : time < '16:00' ? '盘中' : '盘后';
  return {us,nyTime:stamp};
}
const positive = x => Number.isFinite(x) && x > 0;
const number = x => x != null && x !== '' && Number.isFinite(+x) ? +x : null;
const stampOK = s => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) && Number.isFinite(Date.parse(s.replace(' ','T')+'Z'));

function makeQuote(quoteTime,last,prevClose,open,high,low,volume,amount,change,changePct) {
  if (!stampOK(quoteTime) || !positive(last)) return null;
  if (!positive(prevClose)) prevClose = null;
  return {quoteTime,last,prevClose,open,high,low,volume,amount,
    change:change ?? (prevClose ? last-prevClose : null),
    changePct:changePct ?? (prevClose ? (last-prevClose)*100/prevClose : null)};
}

// 报价和分时独立解析。即使只有一路可用，也保留有效数据。
async function east(cfg, get, bjTimeStr) {
  const [q,t] = await Promise.allSettled([
    get('https://push2.eastmoney.com/api/qt/stock/get?secid='+cfg.secid+'&fields=f43,f44,f45,f46,f47,f48,f57,f58,f59,f60,f86,f169,f170'),
    get('https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid='+cfg.secid+'&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=1&iscr=0')
  ]);
  const d=q.value?.data, line=t.value?.data, code=cfg.secid.split('.')[1];
  const scale=10**(number(d?.f59) ?? 2);
  const price=x=>number(x)===null?null:+x/scale;
  const quote=d && positive(+d.f86) && (!d.f57 || d.f57===code) ? makeQuote(bjTimeStr(d.f86),price(d.f43),price(d.f60),
    price(d.f46),price(d.f44),price(d.f45),number(d.f47),number(d.f48),price(d.f169),
    number(d.f170)===null?null:+d.f170/100) : null;
  const rows=Array.isArray(line?.trends) && (!line.code || line.code===code) ? line.trends : [];
  const date=String(rows[0]||'').slice(0,10);
  const points=[];
  for(const row of rows) {
    const [s,,last,,,vol,amount,avg]=String(row).split(',');
    if(s.slice(0,10)!==date || !positive(+last)) continue;
    points.push({time:s.slice(11,16),price:+last,volume:number(vol),amount:number(amount),avg:number(avg)});
  }
  return {source:'东方财富',quote,date,points,preClose:number(line?.preClose)};
}

async function tencent(cfg,get) {
  const us=cfg.session==='us', symbol=cfg.symbol;
  const url='https://web.ifzq.gtimg.cn/appstock/app/'+(us?'UsMinute':'minute')+'/query?code='+symbol;
  const stock=(await get(url)).data?.[symbol], q=stock?.qt?.[symbol];
  if (!q || q[2]!==symbol.slice(2)) return null;
  const time=q[30].replaceAll('/','-').replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/,'$1-$2-$3 $4:$5:$6');
  const date=String(stock.data?.date||'').replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
  const points=[];
  let volume=0,amount=0;
  for(const row of stock.data?.data || []) {
    const [hhmm,last,v,a]=row.split(/\s+/);
    if(!/^\d{4}$/.test(hhmm)||!positive(+last)||!(+v>=volume)) continue;
    // 午休边界重复，去掉冗余刻度，保留累计量差。美股 13:00 正常交易。
    if(!us && hhmm==='1300' && +v===volume) continue;
    points.push({time:hhmm.slice(0,2)+':'+hhmm.slice(2),price:+last,avg:null,
      volume:+v-volume,amount:!us && +a>=amount ? +a-amount : null});
    volume=+v;
    amount=number(a);
  }
  const quote=makeQuote(time,number(q[3]),number(q[4]),number(q[5]),number(q[33]),number(q[34]),
    number(q[6]),!us && date===time.slice(0,10) && points.length ? amount : null,number(q[31]),number(q[32]));
  return {source:'腾讯',quote,date,points,preClose:number(q[4])};
}

async function yahoo(cfg,get) {
  const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(cfg.secid)+'?interval=1m&range=1d';
  const data=(await get(url)).chart?.result?.[0], m=data?.meta;
  if(m?.symbol!==cfg.secid) return null;
  const quote=makeQuote(ny.format(m.regularMarketTime*1000),m.regularMarketPrice,m.chartPreviousClose,
    number(data.indicators?.quote?.[0]?.open?.[0]),number(m.regularMarketDayHigh),number(m.regularMarketDayLow),
    number(m.regularMarketVolume),null);
  const series=data.indicators?.quote?.[0], points=[];
  const date=quote?.quoteTime.slice(0,10);
  for(const [i,ts] of (data.timestamp||[]).entries()){
    const s=ny.format(ts*1000), time=s.slice(11,16);
    if(s.slice(0,10)===date && time>='09:30' && time<='16:00' && positive(series?.close?.[i]))
      points.push({time,price:series.close[i],volume:number(series.volume?.[i]),amount:null,avg:null});
  }
  return {source:'Yahoo Finance',quote,date,points,preClose:m.chartPreviousClose};
}

function normalize(raw,cfg) {
  if(!raw || (raw.key && raw.key!==cfg.key) || !['腾讯','东方财富','Yahoo Finance'].includes(raw.source)) return null;
  let {quote,date,points,preClose,source}=raw;
  if(!Array.isArray(points) || !stampOK(date+' 00:00:00') || points.length>cfg.minutes+1 ||
     !points.every((p,i)=>positive(p?.price) && /^\d\d:\d\d$/.test(p.time) && (!i || p.time>points[i-1].time))) points=[];
  if(!positive(quote?.last)||!stampOK(quote.quoteTime)) quote=null;
  if(quote && quote.quoteTime.slice(0,10)!==date) {
    if(points.length && date>quote.quoteTime.slice(0,10)) quote=null;
    else points=[];
  }
  const minuteOnly=!!raw.minuteOnly || !quote;
  if(!quote && points.length) {
    const tail=points.at(-1);
    quote=makeQuote(date+' '+tail.time+':00',tail.price,preClose,null,null,null,null,null);
  }
  if(!quote) return null;
  return {source,quote,date:quote.quoteTime.slice(0,10),points,minuteOnly,
    preClose:(points.length && positive(preClose)) ? preClose : quote.prevClose};
}

function createIndices({getJson,bjTimeStr,dir}) {
  const get=url=>getJson(url,1800);
  const saved=new Map(), pending=new Map(), written=new Map();
  const file=key=>path.join(dir,key+'.json');
  function read(key) {
    if(!saved.has(key)){
      try { saved.set(key,JSON.parse(fs.readFileSync(file(key),'utf8'))); }
      catch { saved.set(key,null); }
    }
    return saved.get(key);
  }
  function save(key,value,stamp) {
    saved.set(key,value);
    if(written.get(key)===stamp) return;
    try {
      fs.mkdirSync(dir,{recursive:true});
      const tmp=file(key)+'.'+process.pid+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify(value));
      fs.renameSync(tmp,file(key));
      written.set(key,stamp);
    } catch { /* 只读环境仍保留内存中的最近一次有效数据。 */ }
  }
  function once(key,fn) {
    if(!pending.has(key)) pending.set(key,fn().finally(()=>pending.delete(key)));
    return pending.get(key);
  }

  async function select(cfg,today,open) {
    const snapshot=normalize(read(cfg.key),cfg);
    const previous=snapshot?.date<=today?snapshot:null;
    const providers=cfg.session==='us' ? [tencent,yahoo] : [east,tencent];
    let best=null;
    for(const load of providers) {
      let item;
      try { item=normalize(await load(cfg,get,bjTimeStr),cfg); }
      catch { continue; }
      if(!item || item.date>today) continue;
      if(!best || item.date>best.date || (item.date===best.date &&
        (item.points.length>0 && !item.minuteOnly || item.quote.quoteTime>best.quote.quoteTime))) best=item;
      if(best.points.length && !best.minuteOnly && (!previous || best.date>=previous.date)
         && (!open || best.date===today)) break;
    }
    // 只复用同一交易日的分时，不能把昨日曲线接到今日报价。
    if(previous && (!best || previous.date>best.date))
      return {...previous,warning:'上次行情',stale:true};
    if(!best) throw Error('行情源暂不可用');
    if(previous?.date===best.date) {
      // 不同源的盘后结算时间不同。同一收盘价和完整曲线均有效。
      if(previous.quote.quoteTime>best.quote.quoteTime && previous.points.length>=best.points.length &&
         (previous.quote.last!==best.quote.last || best.points.length<cfg.minutes))
        return {...previous,warning:'上次行情',stale:true};
      if(previous.points.length>best.points.length && previous.points.at(-1).time>(best.points.at(-1)?.time||'')) {
        return {...best,points:previous.points,source:best.source+' / '+previous.source,
          warning:'分时缓存至 '+previous.points.at(-1).time,stale:true};
      }
    }
    const warning=best.minuteOnly?'分时报价':!best.points.length?'分时待恢复':'';
    save(cfg.key,{...best,key:cfg.key},best.quote.quoteTime.slice(0,16)+'/'+!!best.points.length+'/'+best.minuteOnly);
    return {...best,warning,stale:false};
  }

  async function one([key,name,code,secid,symbol,session],market,cached) {
    const [minutes,...axis]=scales[session];
    const cfg={key,name,code,secid,symbol,session,minutes,axis};
    const clock=session==='us'?market.nyTime:market.beijingTime;
    const today=clock.slice(0,10);
    try {
      const item=cached ? normalize(read(key),cfg) : await once(key,()=>select(cfg,today,market[session]==='盘中'));
      if(!item || item.date>today) throw Error('暂无缓存');
      if(cached) Object.assign(item,{warning:'上次行情',stale:true});
      const {quote,source,date,preClose}=item;
      const points=item.points.slice(), tail=points.at(-1);
      const delayed=market[session]==='盘中' && (date!==today ||
        Date.parse(clock.replace(' ','T')+'Z')-Date.parse(quote.quoteTime.replace(' ','T')+'Z')>120000);
      const warning=item.warning || (delayed?'行情滞后':'');
      const isLive=!warning && market[session]==='盘中' && session!=='us';
      let livePoint=null;
      if(isLive && tail && tail.time===quote.quoteTime.slice(11,16)){
        const extra=quote.volume-points.reduce((sum,p)=>sum+(p.volume||0),0);
        const add=!(session==='hk' && source==='腾讯') && extra>0 && extra<quote.volume*0.047;
        points[points.length-1]={...tail,price:quote.last,rawPrice:tail.price,live:true,
          volume:add?tail.volume+extra:tail.volume,liveVolume:add};
        livePoint={time:tail.time,price:quote.last,rawPrice:tail.price,quoteTime:quote.quoteTime};
      }
      return {...cfg,available:true,source,quote,warning,stale:item.stale,
        trends:{date,preClose,decimal:2,minutes,points,isLive,livePoint}};
    } catch(err) {
      return {...cfg,available:false,error:err.message,warning:'等待恢复'};
    }
  }

  async function indices(group,market,cached=false) {
    const indices=await Promise.all(groups[group].map(cfg=>one(cfg,market,cached)));
    const warnings=indices.filter(x=>x.warning && !(x.session==='us' && x.warning==='行情滞后')).map(x=>x.name+' '+x.warning);
    const source=[...new Set(indices.map(x=>x.source).filter(Boolean))].join('、');
    return {indices,source:source||'等待连接',upstreamError:warnings.join('，')};
  }

  function daily(cutoff) {
    return once('shdaily'+cutoff,async()=>{
      const {normalize}=require('./public/regime');
      let rows=[];
      try { rows=normalize(read('shdaily'),cutoff); } catch {}
      const providers=[
        async()=> (await getJson('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,day,,,251,qfq',3500)).data.sh000001.day,
        async()=> (await getJson('https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000001&klt=101&fqt=0&lmt=251&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56',3500)).data.klines.map(r=>r.split(','))
      ];
      for(const load of providers) {
        try {
          const raw=await load(), fresh=normalize(raw,cutoff);
          if(fresh.length<2 || fresh.at(-1).date<(rows.at(-1)?.date||'')) continue;
          save('shdaily',fresh.map(b=>[b.date,b.o,b.c,b.h,b.l]),JSON.stringify(fresh.at(-1)));
          return {rows:fresh,cutoff,stale:false};
        } catch { /* 尝试下一来源 */ }
      }
      if(rows.length>=2) return {rows,cutoff,stale:true};
      throw Error('上证日线暂不可用');
    });
  }
  return {indices,daily};
}

module.exports={createIndices,usClock};
