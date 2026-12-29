'use strict';
// Read a single instrument from the optional local Compass daily archive.
// No path can be supplied by an HTTP request.
const fs=require('node:fs/promises');
const path=require('node:path');

function compass(buf){
  const tag=Buffer.alloc(32);
  tag.write('Z_SK0AMV');
  const first=buf.indexOf(tag),second=buf.indexOf(tag,first+32);
  if(first<0||second<0)throw Error('缺少目录');
  const dir=second+32;
  const blocks=new Map();
  for(let i=0;i<60;i++){
    const at=dir+4+9*i;
    if(!buf.readUInt32LE(at))break;
    const n=buf[at+4],last=buf.readUInt32LE(at+5);
    if(!n||n>250||blocks.has(last))throw Error('目录不完整');
    blocks.set(last,n);
  }
  if(!blocks.size||Math.max(...blocks.keys())!==buf.readUInt32LE(dir))throw Error('日期冲突');
  const rows=[];
  for(let pos=buf.indexOf(tag,dir);pos>=0&&blocks.size;pos=buf.indexOf(tag,pos+32)){
    const start=pos+32;
    for(const [date,n] of blocks){
      if(start+28*n>buf.length||buf.readUInt32LE(start+(n-1)*28)!==date)continue;
      for(let j=0;j<n;j++){
        const at=start+j*28;
        const day=String(buf.readUInt32LE(at)).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
        const [o,h,l,c]=[4,8,12,16].map(k=>Math.round(buf.readFloatLE(at+k)*10)/10);
        rows.push([day,o,c,h,l]);
      }
      blocks.delete(date);break;
    }
  }
  if(blocks.size)throw Error('日线不完整');
  return rows.sort((a,b)=>a[0].localeCompare(b[0]));
}

function cutoffAt(now){
  const date=now.slice(0,10);
  return now.slice(11,16)>='15:00'?date:new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
}
const cache=new Map();
async function active(home,cutoff){
  if(!home)return {rows:[],source:'未配置'};
  const config=await fs.readFile(path.join(home,'Money.amv'),'utf8').catch(()=>'');
  const paths=config.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(Boolean).slice(0,2);
  const {normalize,fromCSV}=require('./public/regime');
  let best,locked=false;
  const store=process.env.LOCALAPPDATA&&paths.length?path.join(process.env.LOCALAPPDATA,'Money','AMV'):null;
  const keyName=require('node:crypto').createHash('sha256').update(paths.join('\n')).digest('hex');
  const backup=store&&path.join(store,keyName+'.json');
  for(const [index,file] of paths.entries()){
    if(!/^[a-z]:[\\/]/i.test(file))continue;
    const name=path.basename(file).toLowerCase();
    if(name!=='day.vdat'&&name!=='0amv日线.csv')continue;
    try{
      const stat=await fs.stat(file);
      if(!stat.isFile()||stat.size>64000000)continue;
      const key=[file,stat.size,stat.mtimeMs,cutoff].join('|');
      if(cache.get(index)?.key===key){
        const entry=cache.get(index).entry;
        if(!best||entry.rows.at(-1).date>best.rows.at(-1).date)best=entry;
        continue;
      }
      const buf=await fs.readFile(file);
      const after=await fs.stat(file);
      if(after.mtimeMs!==stat.mtimeMs||buf.length!==stat.size)continue;
      const lines=name==='day.vdat'?compass(buf):fromCSV(buf.toString('utf8'));
      const rows=normalize(lines,cutoff,true).slice(-251);
      if(rows.length>1){
        const entry={rows,source:(index?'备用 · ':'')+(name==='day.vdat'?'指南针本地日线':'本地 CSV')};
        cache.set(index,{key,entry});
        if(!best||rows.at(-1).date>best.rows.at(-1).date)best=entry;
      }
    }catch(e){if(e.code==='EBUSY'||e.code==='EACCES')locked=true;}
  }
  // The client may hold day.vdat open. Never replace newer verified data with older CSV rows.
  if(backup){
    try{
      const saved=JSON.parse(await fs.readFile(backup,'utf8').catch(()=>'null'));
      if(saved?.length&&saved.at(-1).date<=cutoff&&(!best||saved.at(-1).date>best.rows.at(-1).date)){
        const rows=normalize(saved.map(b=>[b.date,b.o,b.c,b.h,b.l]),cutoff,true);
        if(rows.length===saved.length&&saved.every(b=>[null,0,1].includes(b.next)))
          best={rows:saved,source:'本机快照'};
      }else if(best&&(!saved?.length||saved.at(-1).date<=cutoff)&&JSON.stringify(saved)!==JSON.stringify(best.rows)){
        await fs.mkdir(store,{recursive:true});
        const tmp=backup+'.'+require('node:crypto').randomUUID()+'.tmp';
        await fs.writeFile(tmp,JSON.stringify(best.rows));
        await fs.rename(tmp,backup);
      }
    }catch{ /* A cache failure must not hide a readable source. */ }
  }
  const result=best||{rows:[],source:paths.length?'本地文件不可用':'未配置'};
  return locked?{...result,source:result.source+' · 有文件被占用，自动重试'}:result;
}
module.exports={active,compass,cutoffAt};
