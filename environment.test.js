'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {calculate,classify,withCounts}=require('./environment');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
function trend(sign=1){
  return Array.from({length:125},(_,i)=>{
    const date=new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10),c=500+sign*i;
    return {date,c,h:c+1,l:c-1,amt:i>=120?180:100,n:100,above:sign>0?70:20,done:2,wins:sign>0?2:0,amv:sign>0?10:0};
  });
}
test('三个有效交易日确认，缺失打断，未来行情不改变过去',()=>{
  const days=trend(),rows=calculate(days);
  assert.equal(rows.at(-1).score,100);
  assert.equal(rows[119].state,'上涨候选');
  assert.equal(rows[120].state,'上涨确认');
  days[122].amv=null;
  assert.deepEqual(calculate(days).slice(0,122),rows.slice(0,122));
  assert.equal(calculate(days).at(-1).state,'上涨候选');
  const down=calculate(trend(-1)).at(-1);
  assert.equal(down.score,0);assert.equal(down.state,'下跌确认');
});
test('阈值含等号、精确分档与样本不足',()=>{
  const days=trend();
  days.forEach((r,i)=>{r.above=60;r.wins=1;});
  const last=calculate(days).at(-1);
  assert.equal(last.wide,20);assert.equal(last.b1,10);
  for(const d of days.slice(-6)){d.done=0;d.wins=0;}
  assert.equal(calculate(days).at(-1).score,null);
  assert.deepEqual([24,25,40,65,80].map(v=>classify(v,0,0)),['下跌候选','震荡偏弱','震荡','震荡偏强','上涨候选']);
});
test('仅使用本机日汇总，缺行、重复、坏值或文件移除不出总分',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'money-counts-'));
  const file=path.join(dir,'settlements.csv');
  const days=trend();
  const read=()=>calculate(withCounts(days,dir).rows).at(-1);
  const lines=days.slice(-20).map(x=>x.date+',2,2');
  const write=rows=>fs.writeFileSync(file,'date,done,wins\n'+rows.join('\n'));
  assert.equal(read().score,null);
  write(lines);assert.equal(read().score,100);
  write(lines.slice(1));assert.equal(read().coverage,19);assert.equal(read().score,null);
  write([lines[0].replace('2,2','0,0'),...lines.slice(1)]);assert.equal(read().coverage,20);
  write([...lines,lines[0]]);assert.equal(read().score,null);
  write([lines[0].replace('2,2','1,2'),...lines.slice(1)]);assert.equal(read().score,null);
  fs.unlinkSync(file);assert.equal(read().score,null);fs.rmdirSync(dir);
});
test('重复启动不重复记账，重启后保留评分时间',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'money-archive-'));
  const file=path.join(dir,'sessions.json'),history=path.join(dir,'history.json');
  const days=trend();
  fs.writeFileSync(file,JSON.stringify(days));
  const opts={home:dir,dir,cutoff:days.at(-1).date,offline:true};
  const {run}=require('./collect');
  await run({...opts,now:'2024-06-01 15:10:00'});
  const first=fs.readFileSync(history,'utf8');
  assert.equal(JSON.parse(first).length,days.length);
  await run({...opts,now:'2024-06-02 15:10:00'});
  assert.equal(fs.readFileSync(history,'utf8'),first);
  fs.unlinkSync(history);fs.unlinkSync(file);fs.rmdirSync(dir);
});

test('滚动结算逐日核对，保留零笔并移出过期记录',()=>{
  const days=trend();
  days.forEach((x,i)=>{
    x.done=i%6;x.wins=Math.floor(x.done/2);
    if(i%27===0)delete x.wins;
  });
  calculate(days).forEach((row,i)=>{
    const window=days.slice(Math.max(0,i-19),i+1).filter(d=>d.wins!=null);
    assert.equal(row.coverage,window.length);
    for(const k of ['done','wins'])assert.equal(row[k],window.reduce((s,d)=>s+d[k],0));
    if(window.length<20)assert.equal(row.score,null);
  });
});
test('存档未变复用，强制刷新、增加或移除输入均重读',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'money-refresh-'));
  const file=path.join(dir,'sample.json');
  t.after(()=>{fs.rmSync(file,{force:true});fs.rmdirSync(dir);});
  let calls=0;
  const read=require('./environment').archiveReader(dir,['sample.json'],()=>++calls);
  assert.equal(read(),1);assert.equal(read(),1);assert.equal(read(true),2);
  fs.writeFileSync(file,'[]');assert.equal(read(),3);
  fs.writeFileSync(file,'[1]');assert.equal(read(),4);
  fs.unlinkSync(file);assert.equal(read(),5);
});
