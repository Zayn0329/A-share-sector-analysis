'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('./indicators');
function sample(){
 return Array.from({length:160},(_,i)=>{
  const date=new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10);
  const c=8+i*.02;
  return [date,c,c,c+.05,c-.05,100];
 });
}
test('历史不足和坏值拒绝计算',()=>{
 assert.throws(()=>analyze([],'2030'));
 const raw=sample(); raw.at(-1)[2]=NaN;
 assert.throws(()=>analyze(raw,'2030'));
});
const {study,opening,parseQuotes}=require('./indicators');
test('副屏量价启动、峰值、缩量与 B101 独立于原信号',()=>{
  const bars=Array.from({length:60},(_,i)=>({date:i,o:10,c:10,change:0,v:10,w:10,y:9,j:14,dif:0.2}));
  Object.assign(bars[51],{c:11,change:10,v:30});
  Object.assign(bars[52],{o:11,c:12,change:9,v:100});
  Object.assign(bars[53],{o:12,c:12.5,change:4,v:60});
  for(let i=54;i<60;i++)Object.assign(bars[i],{o:12,c:11.5,v:10*(60-i)});
  Object.assign(bars[59],{w:11,y:10,j:-10});
  const result=study(bars);
  assert.equal(result.b101,true);
  assert.deepEqual(result.wave,{start:51,end:53,peak:52,ratio:10,pressure:60,streak:5,average:100*35/(190/3)});
  bars[59].j=13;assert.equal(study(bars).b101,false);
  bars[51].v=29;assert.equal(study(bars).wave,null);
});
test('首两根五分钟线缺失或重复时不推定早盘最低',()=>{
  const a=['202601050935',10,9.8,10,9.7,200],b=['202601050940',9.8,9.7,9.9,9.6,300];
  assert.deepEqual(opening([a,b,['202601050945',9.7,9,10,8,500]],'20260105'),{open:10,low:9.6});
  for(const rows of [[a],[b],[a,b,b]])assert.equal(opening(rows,'20260105'),null);
});
test('仅已请求且有效的沪深报价通过，排除风险警示与缺失状态',()=>{
  function quote(name,s='sz000001'){
    const a=Array(35).fill('');
    Object.assign(a,{1:name,2:s.slice(2),3:11,4:10,5:10,6:50,30:'20260105150100',33:11,34:9});
    return parseQuotes('v_'+s+'="'+a.join('~')+'";',[s]);
  }
  assert.equal(quote('测试股份').length,1);
  for(const v of ['*ST测试','ST 测试','退市测试','000001',''])assert.equal(quote(v).length,0);
  assert.equal(quote('测试股份','bj920001').length,0);
});

test('近六十根 K、D、J 均可绘制且数值一致',()=>{
  const bars=analyze(sample(),'2099-12-31');
  assert.equal(bars.length,60);
  for(const b of bars){
    assert.ok([b.k,b.d,b.j].every(Number.isFinite));
    assert.equal(b.j,3*b.k-2*b.d);
  }
});

const {normalize,fromCSV,amvHighlight}=require('./public/regime');
test('双日 K 按收盘切换，边界等号计入，次日生效且中间保持',()=>{
  const rows=normalize([100,104,103,100.631,101,110].map((v,i)=>['2026-01-0'+(i+1),v,v,v,v]),'2026-01-05',true);
  assert.deepEqual(rows.map(x=>x.day),[null,null,1,1,0]);
  assert.deepEqual(rows.map(x=>x.next),[null,1,1,0,0]);
  assert.equal(rows.at(-1).trigger,'2026-01-04');
});
test('CSV 列顺序独立，不接受重复交易日或错误 OHLC',()=>{
  const lines=fromCSV('日期,最高,最低,开盘,收盘\n2026-01-01,110,99,100,107');
  assert.equal(normalize(lines,'2026-01-01')[0].c,107);
  assert.throws(()=>normalize([...lines,...lines],'2026-01-01'));
  assert.throws(()=>normalize([['2026-01-01',110,100,101,95]],'2026-01-01'));
});

test('活跃市值按未取整日涨跌幅标蓝黄，连续达标也着色',()=>{
  const values=[null,NaN,3.9999,0,-2.2999,4,4.01,-2.3,-2.31];
  assert.deepEqual(values.map(amvHighlight),[
    null,null,null,null,null,'#1671ed','#1671ed','#edbc00','#edbc00'
  ]);
  const rows=normalize([100,104,109,105,100].map((v,i)=>['2026-01-0'+(i+1),v,v,v,v]),'2026-01-05',true);
  assert.deepEqual(rows.map(b=>amvHighlight(b.rate)),[null,'#1671ed','#1671ed','#edbc00','#edbc00']);
  assert.deepEqual(rows.map(b=>b.trigger),[null,'2026-01-02','2026-01-02','2026-01-04','2026-01-04']);
});

test('收盘立即切换可读日期，跨年与午间不提前',()=>{
  const {cutoffAt}=require('./active');
  assert.equal(cutoffAt('2026-01-01 11:30:00'),'2025-12-31');
  assert.equal(cutoffAt('2026-12-29 14:59:59'),'2026-12-28');
  assert.equal(cutoffAt('2026-12-29 15:00:00'),'2026-12-29');
});
test('活跃市值按日期选源，盘后补读、同日主源优先、损坏时回退',{skip:process.platform!=='win32'},async()=>{
  const {active}=require('./active');
  const fs=require('node:fs'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'money-amv-'));
  const primary=path.join(dir,'0AMV日线.csv'),backup=path.join(dir,'b','0AMV日线.csv');
  fs.mkdirSync(path.dirname(backup));
  const conf=path.join(dir,'Money.amv');
  fs.writeFileSync(conf,[primary,backup].join('\n'));
  const data='日期,开盘,收盘,最高,最低\n2026-12-24,100,100,100,100\n2026-12-25,100,104,104,100\n';
  fs.writeFileSync(primary,data);
  fs.writeFileSync(backup,data+'2026-12-28,104,104,104,104\n');
  assert.equal((await active(dir,'2026-12-25')).rows.at(-1).date,'2026-12-25');
  assert.match((await active(dir,'2026-12-28')).source,/备用/);
  fs.appendFileSync(primary,'2026-12-28,104,99,104,99\n');
  assert.equal((await active(dir,'2026-12-28')).rows.at(-1).next,0);
  fs.writeFileSync(primary,'invalid');
  assert.equal((await active(dir,'2026-12-28')).rows.at(-1).next,1);
  fs.writeFileSync(backup,data);
  assert.equal((await active(dir,'2026-12-28')).source,'本机快照');
  if(process.env.LOCALAPPDATA){
    const hash=require('node:crypto').createHash('sha256').update([primary,backup].join('\n')).digest('hex');
    fs.unlinkSync(path.join(process.env.LOCALAPPDATA,'Money','AMV',hash+'.json'));
  }
  for(const file of [primary,backup,conf])fs.unlinkSync(file);
  fs.rmdirSync(path.dirname(backup));fs.rmdirSync(dir);
});
