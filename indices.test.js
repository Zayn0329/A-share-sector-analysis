'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// Exercise the actual HTTP routes without opening a port or starting the archive worker.
function service(fault, dir, Clock=Date, sectors=null) {
  let handler;
  const http = {createServer(fn) { handler = fn; return {listen() {}}; }};
  const fetch = async url => {
    if(sectors && url.includes('/clist/get'))return {ok:true,text:async()=>JSON.stringify({data:{total:sectors.length,diff:sectors}})};
    const sh = url.includes('1.000001')||url.includes('sh000001');
    const trend = url.includes('trends2');
    if (fault(url, sh, trend)) throw Error('模拟断连');
    const code = new URL(url).searchParams.get('secid')?.split('.')[1];
    const data = trend ? {preClose:3500,trends:['2025-12-29 09:30,3500,3501,3501,3500,25,10000,3500']}
      : {f57:code,f43:350100, f59:2, f60:350000, f86:Date.parse('2025-12-29T09:30:02+08:00')/1000};
    return {ok:true,text:async()=>JSON.stringify({data})};
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'server.js'),'utf8'), {
    require: name=>name==='node:http'?http:require(name),
    Date:Clock, __dirname, process:{env:{LOCALAPPDATA:dir},argv:[]}, fetch, Buffer, URL,
    AbortController, AbortSignal, setTimeout, clearTimeout, console
  });
  return (url='/api/indices')=>new Promise(resolve=>handler({url,headers:{}},
    {writeHead(){},end(body){resolve(JSON.parse(body))}}));
}
function temp(t) {
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'money-index-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('A股三大指数按沪深创排序，深成指与恒生的快照分开',async t=>{
  const api=service(()=>false,temp(t));
  const list=(await api('/api/indices?market=ashare')).indices;
  assert.deepEqual(list.map(x=>x.code),['000001.SH','399001.SZ','399006.SZ']);
  assert.ok(list.every(x=>x.available && x.session==='aShare' && x.minutes===241));
  assert.equal(list[1].secid,'0.399001');
  assert.equal(list[1].symbol,'sz399001');
  assert.equal((await api()).indices[1].key,'hsi');
  const cached=await api('/api/indices?market=ashare&cached=1');
  assert.equal(cached.indices[1].key,'sz');
  assert.equal(cached.indices[1].quote.last,3501);
});
test('冷启动上证分时断连时仍显示有效点位',async t=>{
  const api=service((url,sh,trend)=>sh&&trend,temp(t));
  const sh=(await api()).indices[0];
  assert.equal(sh.quote?.last,3501);
});
test('刷新时上证接口断连仍保留之前的行情',async t=>{
  let offline=false;
  const api=service((url,sh)=>offline&&sh,temp(t));
  assert.equal((await api()).indices[0].quote.last,3501);
  offline=true;
  const sh=(await api('/api/indices?force=1')).indices[0];
  assert.equal(sh.quote?.last,3501);
  assert.equal(sh.trends.points.length,1);
  assert.equal(sh.trends.isLive,false);
});
test('上证与恒生交替断连，手动刷新后普通刷新也不能退回残缺结果',async t=>{
  let missing='1.000001';
  const api=service(url=>url.includes(missing)||url.includes('gtimg'),temp(t));
  assert.equal((await api()).indices[0].available,false);
  missing='100.HSI';
  for(const url of ['/api/indices?force=1','/api/indices']){
    const data=await api(url);
    assert.equal(data.indices[0].available,true);
    assert.equal(data.indices[1].quote?.last,3501);
    assert.equal(data.indices[1].stale,true);
  }
});

const {createIndices,usClock}=require('./indices');
const market={beijingTime:'2026-12-29 10:00:00',nyTime:'2026-12-28 21:00:00',aShare:'盘中',hk:'盘中',us:'盘后'};
const fail=()=>{throw Error('离线')};

test('跨进程恢复快照，不访问上游，也不冒充实时点',async t=>{
  const dir=temp(t);
  const first=service(()=>false,dir);
  await first('/api/indices?force=1');
  let requests=0;
  const next=service(()=>{requests++;return true},dir);
  const snapshot=await next('/api/indices?cached=1');
  assert.equal(requests,0);
  for(const x of (await next()).indices){
    assert.equal(x.stale,true);
    assert.equal(x.trends.isLive,false);
    assert.equal(x.trends.livePoint,null);
    assert.equal(x.quote.last,3501);
    assert.equal(x.trends.date,'2025-12-29');
  }
  assert.equal(snapshot.indices[1].quote.last,3501);
});
test('上证报价缺失时显示最后一笔分时，缓存和新报价不能跨日拼接',async t=>{
  let day=28;
  const feeds=createIndices({dir:temp(t),bjTimeStr:()=>market.beijingTime,getJson:async url=>{
    if(url.includes('gtimg'))return fail();
    if(url.includes('trends2'))return {data:{preClose:3500,trends:['2026-12-28 15:00,3501,3502,3502,3501,100,200,3501']}};
    if(day===28) return fail();
    return {data:{f43:350500,f60:350200,f86:1}};
  }});
  const first=(await feeds.indices('asia',market)).indices[0];
  assert.equal(first.quote.last,3502);
  assert.equal(first.trends.isLive,false);
  day++;
  const next=(await feeds.indices('asia',market)).indices[0];
  assert.equal(next.quote.last,3505);
  assert.equal(next.trends.points.length,0);
  assert.equal(next.trends.date,'2026-12-29');
});
test('美股顺序、独立来源和盘中量差，13:00 不能按 A 股午休跳过',async t=>{
  const getJson=async url=>{
    if(url.includes('yahoo'))return {chart:{result:[{meta:{symbol:'^IXIC',regularMarketTime:Date.parse('2026-12-28T15:00:00Z')/1000,
      regularMarketPrice:202,chartPreviousClose:200},timestamp:[Date.parse('2026-12-28T15:00:00Z')/1000],indicators:{quote:[{close:[202],volume:[50]}]}}]}};
    if(url.includes('.IXIC'))return fail();
    const symbol=new URL(url).searchParams.get('code'), q=[];
    q[2]=symbol.slice(2);q[3]='101';q[4]='100';q[30]='2026-12-28 13:01:00';
    return {data:{[symbol]:{qt:{[symbol]:q},data:{date:'20261228',data:['1259 100 17','1300 100 17','1301 101 39']}}}};
  };
  const feeds=createIndices({getJson,dir:temp(t)});
  const {indices}=await feeds.indices('us',market);
  assert.deepEqual(indices.map(i=>i.code),['SPX','IXIC','DJI']);
  assert.deepEqual(indices[0].trends.points.map(p=>p.volume),[17,0,22]);
  assert.equal(indices[1].source,'Yahoo Finance');
  assert.equal(indices[1].quote.quoteTime,'2026-12-28 10:00:00');
  assert.equal(indices[2].quote.changePct,1);
});
test('纽约跨日、夏令时、冬令时和周末',()=>{
  assert.equal(usClock(new Date('2026-07-06T13:30:00Z')).us,'盘中');
  assert.equal(usClock(new Date('2026-12-28T13:30:00Z')).us,'盘前');
  assert.equal(usClock(new Date('2026-12-28T21:00:00Z')).us,'盘后');
  assert.equal(usClock(new Date('2026-12-26T15:00:00Z')).us,'休市');
  assert.equal(usClock(new Date('2026-12-29T01:00:00Z')).nyTime,'2026-12-28 20:00:00');
});
test('只保存经过校验的上证日 K，离线重启保留已收盘数据',async t=>{
  const dir=temp(t);
  const day=[['2026-12-25',8,9,10,7],['2026-12-28',9,10,11,8],['2026-12-29',10,9,11,8]];
  const feeds=createIndices({dir,getJson:async()=>({data:{sh000001:{day}}})});
  assert.equal((await feeds.daily('2026-12-28')).rows.length,2);
  const restored=await createIndices({dir,getJson:fail}).daily('2026-12-29');
  assert.equal(restored.rows.at(-1).date,'2026-12-28');
  assert.equal(restored.stale,true);
});
test('同一时刻反复刷新只发出一组上游请求',async t=>{
  let calls=0;
  // 与上面的模拟报价同一交易日，避免真实开盘时段触发过期行情补查。
  class QuoteClock extends Date {
    constructor(...args){super(...(args.length?args:['2025-12-29T09:30:10+08:00']));}
  }
  const api=service(()=>{calls++;return false},temp(t),QuoteClock);
  const rows=await Promise.all(Array.from({length:10},()=>api('/api/indices?force=1')));
  assert(rows.every(d=>d.indices.every(x=>x.available)));
  assert.equal(calls,6);
});

test('不同代码同值不合并，同一代码取更新行，未知净额独立计数',async t=>{
  const sample={f12:'BK1001',f14:'甲',f13:90,f3:1,f21:1e6,f62:400,f6:10000,f124:1735600000};
  const rows=[sample,{...sample,f12:'BK1002',f14:'乙',f6:50000},
    {...sample,f124:1735590000,f62:100},{...sample,f12:'BK1003',f62:'-'},
    {...sample,f12:'BK1004',f62:0},{...sample,f12:''}];
  const api=service(()=>false,temp(t),Date,rows);
  const d=await api('/api/sectors?type=industry');
  assert.deepEqual([d.returned,d.validCount,d.mergedCount,d.count,d.missingNet],[6,5,1,4,1]);
  assert.equal(d.complete,false);
  assert.equal(d.summary.flatCount,1);
  assert.equal(d.summary.netTotal,800);
  assert.deepEqual(d.items.map(x=>x.mainNet),[400,400,null,0]);
  assert.deepEqual(d.items.slice(0,2).map(x=>x.score/x.amount),[1,.2]);
  const none=await service(()=>false,temp(t),Date,[{...sample,f62:null}])('/api/sectors');
  assert.equal(none.summary.netTotal,null);
  const markets=await service(()=>false,temp(t),Date,[sample,{...sample,f13:91,f62:'  '}])('/api/sectors');
  assert.deepEqual(markets.items.map(x=>x.market),[90,91]);
  assert.equal(markets.missingNet,1);
});
test('港股仍交易时纯 A 股分时转入盘后刷新',()=>{
  const js=fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8');
  const f=js.slice(js.indexOf('function indexInterval'),js.indexOf('function refreshLabel'));
  const market={trading:true,aShare:'盘后',hk:'盘中',us:'盘前'};
  const phase=indexMarket=>vm.runInNewContext(f+';phaseKey(market)',{market,indexMarket,REFRESH_CFG:{live:{indices:1000},closed:{indices:120000}}});
  assert.equal(phase('ashare'),'120000/closed');
  assert.equal(phase('asia'),'1000/closed');
  market.us='盘中';assert.equal(phase('us'),'10000/closed');
});
