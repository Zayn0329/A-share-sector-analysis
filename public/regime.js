'use strict';
(()=>{
  function fromCSV(text){
    const lines=text.trim().split(/\r?\n/);
    const header=lines.shift().split(',');
    const indexes=['日期','开盘','收盘','最高','最低'].map(k=>header.indexOf(k));
    if(indexes.includes(-1))throw Error('缺少日线列');
    return lines.map(line=>{
      const fields=line.split(',');
      return indexes.map(i=>fields[i]);
    });
  }
  function normalize(lines,cutoff,isActive=false){
    let state=null,last=0,trigger=null;
    const rows=[];
    for(const [date,...values] of lines){
      if(!/^\d{4}-\d\d-\d\d$/.test(date)||new Date(date).toISOString().slice(0,10)!==date||date<=rows.at(-1)?.date)
        throw Error('日期异常');
      if(date>cutoff)continue;
      const prices=values.slice(0,4).map(Number);
      const [o,c,h,l]=prices;
      if(prices.length!==4||!prices.every(v=>Number.isFinite(v)&&v>0)||l>Math.min(o,c)||h<Math.max(o,c))throw Error('价格异常');
      const day=state,units=Math.round(c*10000),rate=last?(units-last)*100/last:null;
      if(isActive&&last){
        if(units*100>=last*104)state=1;
        if(units*1000<=last*977)state=0;
        if(state!==day)trigger=date;
      }
      rows.push({date,o,c,h,l,rate,day,next:state,trigger});
      last=units;
    }
    return rows;
  }
  // Use the unrounded close-to-close change, including repeat hits within a regime.
  const blue='#1671ed',yellow='#edbc00';
  function amvHighlight(rate){
    if(!Number.isFinite(rate))return null;
    return rate>=4?blue:rate<=-2.3?yellow:null;
  }
  if(typeof module!=='undefined'){module.exports={normalize,fromCSV,amvHighlight};return}
  const $=s=>document.getElementById(s);
  const container=$('pair');
  const compare=document.body.classList.contains('compare');
  const up='#cf2739',down='#008452',neutral='#707075';
  const color=x=>x>0?up:x<0?down:neutral;
  const pct=x=>Number.isFinite(x)?(x>0?'+':'')+x.toFixed(2)+'%':'—';
  const wording=x=>x===1?'多头区间，可以买入':x===0?'空头区间，谨慎购买':'区间待确认';
  const stateColor=x=>x===1?up:x===0?down:neutral;
  const key='money.amv.daily';
  let shStale=false, retry, retries=0;
  let span=60,amv=[],sh=[],source='',tick=0,checkedAt='';
  if(!compare)container.innerHTML='<div class="pairbar"><div><strong id="stateText">正在读取日线</strong> <span id="pairDates"></span></div><div class="lengths">'+[30,60,120].map(n=>'<button data-len="'+n+'">'+n+'日</button>').join('')+'<a href="/compare.html">叠加查看</a><a href="/desk.html#amv">导入</a></div></div>'+
    ['活跃市值 · 0AMV','上证指数 · 000001'].map((s,i)=>'<div class="pairpanel"><div><b>'+s+'</b> <span id="legend'+i+'"></span></div><svg id="bars'+i+'" viewBox="0 0 670 157" role="img" aria-label="'+s+'日K"></svg></div>').join('');
  const legendHost=compare?$('amvAxis').parentElement:container.querySelector('.pairpanel b');
  legendHost.insertAdjacentHTML('beforeend','<span class="amv-key" title="活跃市值收盘相对昨收">'+
    '<span style="--swatch:'+blue+'">≥ +4%</span><span style="--swatch:'+yellow+'">≤ −2.3%</span></span>');
  function box(){
    try{
      const rows=JSON.parse(localStorage.getItem(key)||'null');
      return Array.isArray(rows)&&rows.length&&rows.every(b=>/^\d{4}-\d\d-\d\d$/.test(b?.date)&&[b.o,b.c,b.h,b.l].every(n=>Number.isFinite(n)&&n>0))?rows:null;
    }catch{return null}
  }
  function render(){
    if(container.hidden)return;
    const local=box();
    const active=local&&local.at(-1).date>=(amv.at(-1)?.date||'')?local:amv;
    const dates=[...new Set([...active,...sh].map(v=>v.date))].sort().slice(-span);
    const a=active.at(-1),later=sh.at(-1)?.date;
    const label=active===local?'手动导入':source;
    const old=!!a&&(shStale||later!==a.date);
    const valid=a&&!old;
    $('stateText').textContent=old?(later&&later>a.date?'活跃市值待更新':'上证日线待核验'):a?'次日 · '+wording(a.next):'等待活跃市值';
    $('stateText').style.color=valid?stateColor(a.next):neutral;
    $('pairDates').textContent=a?a.date+' 收盘　'+label+(later&&later>a.date?'　等待指南针接收 '+later+' 盘后数据':a.trigger?'　最近切换 '+a.trigger:''):'可在副屏导入 0AMV 日线 CSV';
    if(shStale)$('pairDates').textContent+=later?'　上证缓存至 '+later+'，正在重试':'　上证正在重试';
    $('pairDates').title=checkedAt?'最近检查 '+checkedAt+'（北京时间）':'';
    if(compare){
      window.drawComparison({sh,active,span,source:label,amvHighlight});
      return;
    }
    if($('rate')){
      $('rate').style.color=color(a?.rate);
      $('rate').textContent=a?pct(a.rate):'未接入';
      $('cap').textContent=a?a.date+' · '+(old?'待更新':a.next==null?'等待阈值':'次日上限 '+a.next*100+'%'):'等待读入本地收盘记录';
    }
    for(const b of container.querySelectorAll('[data-len]'))b.classList.toggle('chosen',+b.dataset.len===span);
    const step=604/Math.max(dates.length,1),X=i=>4+step*(i+.5);
    const series=[active,sh].map(rows=>{const map=new Map(rows.map(b=>[b.date,b]));return dates.map(d=>map.get(d))});
    const legend=index=>{
      series.forEach((bars,i)=>{
        const b=index==null?bars.filter(Boolean).at(-1):bars[index],el=$('legend'+i);
        el.style.color=color(b?.rate);
        el.textContent=!b?index==null?'暂无有效日线':dates[index]+' 缺数据':
          b.date+'　'+b.c.toFixed(i?2:1)+'　'+pct(b.rate);
        $('guide'+i)?.setAttribute('d',index==null?'':'M'+X(index)+' 2V133');
        $('ohlc'+i).textContent=b?'开 '+b.o+'   高 '+b.h+'   低 '+b.l+'   收 '+b.c:'';
      })
    };
    series.forEach((bars,i)=>{
      const svg=$('bars'+i),v=bars.filter(Boolean);
      const min=Math.min(...v.map(b=>b.l)),max=Math.max(...v.map(b=>b.h)),Y=n=>123-112*(n-min)/(max-min||1);
      let html='';
      if(v.length){
        for(const x of [min,(max+min)/2,max])html+='<path d="M4 '+Y(x)+'H610" stroke="#dedee1"/><text x="667" y="'+(Y(x)+4)+'" text-anchor="end">'+x.toFixed(i?2:0)+'</text>';
        bars.forEach((b,j)=>{
          if(!b)return;
          const highlight=i===0?amvHighlight(b.rate):null;
          const s=highlight||color(b.c-b.o),xx=X(j),w=Math.max(1,step*.59);
          const regime=series[0][j];
          if(regime?.day!=null)html+='<rect x="'+(xx-step/2)+'" y="3" width="'+step+'" height="128" fill="'+stateColor(regime.day)+'" opacity=".055"/>';
          html+='<g stroke="'+s+'"><path d="M'+xx+' '+Y(b.h)+'V'+Y(b.l)+'"/><rect x="'+(xx-w/2)+'" width="'+w+'" y="'+Y(Math.max(b.o,b.c))+'" height="'+Math.max(.8,Math.abs(Y(b.c)-Y(b.o)))+'" fill="'+(!highlight&&b.c>b.o?'#fff':s)+'"/></g>';
          if(!i&&b.day!==b.next)html+='<circle cx="'+xx+'" cy="5" r="3" fill="'+stateColor(b.next)+'"/>';
        });
        html+='<text x="4" y="151">'+dates[0]+'</text><text x="607" text-anchor="end" y="151">'+dates.at(-1)+'</text>';
      }else html+='<text x="335" text-anchor="middle" y="76">'+(i?'上证日线暂不可用':source+' · 可导入本地日线')+'</text>';
      svg.innerHTML=html+'<path id="guide'+i+'" stroke="#666" stroke-dasharray="3 3"/><text id="ohlc'+i+'" text-anchor="middle" x="306" y="151"/>';
      svg.onpointermove=e=>{
        if(!dates.length)return;
        const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
        legend(Math.min(dates.length-1,Math.max(0,Math.floor((p.x-4)/step))));
      };
      svg.onpointerleave=()=>legend(null);
    });
    legend(null);
  }
  async function load(){
    clearTimeout(retry);
    const id=++tick;
    if(compare){$('refresh').disabled=true;$('refresh').textContent='刷新中…'}
    const get=async name=>{
      const r=await fetch('/api/'+name,{signal:AbortSignal.timeout(19000)});
      if(!r.ok)throw Error('暂不可用');
      return r.json();
    };
    const results=await Promise.allSettled([
      get('active').then(data=>{
        if(id===tick){
          checkedAt=data.checkedAt;amv=data.rows;source=data.source;render();
        }
        return data;
      }),get('shdaily')
    ]);
    if(id===tick){
      checkedAt=results[0].value?.checkedAt||checkedAt;
      amv=results[0].value?.rows||[];
      source=results[0].value?.source||'读取失败';
      const result=results[1].value;
      shStale=!result?.rows?.length || !!result.stale;
      if(result?.rows?.length)sh=result.rows;
      if(shStale){
        retry=setTimeout(()=>{if(!document.hidden&&!container.hidden)load()},[2000,5000,15000,60000][Math.min(retries++,3)]);
      }else retries=0;
      if(compare){$('refresh').disabled=false;$('refresh').textContent='刷新'}
      render();
    }
  }
  container.addEventListener('click',e=>{if(e.target.dataset.len){span=+e.target.dataset.len;render()}});
  if(compare){
    function setRange(){
      const n=Number(location.hash.slice(1));
      if([30,60,120].includes(n))span=n;
      render();
    }
    window.addEventListener('hashchange',setRange);
    const n=Number(location.hash.slice(1));
    if([30,60,120].includes(n))span=n;
    load();
  }else{
    $('csv').onchange=async e=>{
      const file=e.target.files[0];if(!file)return;
      try{
        if(file.size>5000000)throw Error();
        const now=new Date(Date.now()+8*3600000),today=now.toISOString();
        const date=today.slice(11,16)>='15:00'?today.slice(0,10):new Date(+now-86400000).toISOString().slice(0,10);
        const rows=normalize(fromCSV(await file.text()),date,true).slice(-251);
        if(rows.length<2)throw Error();
        localStorage.setItem(key,JSON.stringify(rows));render();
        $('amvStatus').textContent='读入至 '+rows.at(-1).date+'。优先使用日期较新的数据。';
      }catch{$('amvStatus').textContent='无法读取。请检查 UTF-8 CSV 的日期、开盘、最高、最低、收盘列。'}
      e.target.value='';
    };
    $('forget').onclick=()=>{localStorage.removeItem(key);render();$('amvStatus').textContent='已清除手动导入的记录'};
    load();
  }
  window.addEventListener('storage',e=>{if(e.key===key)render()});
  $('refresh').addEventListener('click',load);
  let last='',polling=false;
  async function check(){
    if(document.hidden||container.hidden||polling)return;
    const now=new Date(Date.now()+28800000).toISOString();
    const time=now.slice(11,16),fast=time>='15:00'&&time<'16:00';
    if(!fast&&last===time)return;
    const minute=last!==time; last=time;
    polling=true;
    try{
      if(minute&&(Number(time.slice(3))%5===0||(fast&&sh.at(-1)?.date!==now.slice(0,10)))){await load();return;}
      const id=tick;
      const res=await fetch('/api/active',{signal:AbortSignal.timeout(8000)});
      if(!res.ok||id!==tick)return;
      const data=await res.json();
      if(id!==tick)return;
      checkedAt=data.checkedAt;
      if(data.source!==source||JSON.stringify(data.rows.at(-1))!==JSON.stringify(amv.at(-1))){
        amv=data.rows;source=data.source;render();
      }
    }catch{ /* Retry after a transient local read failure. */ }
    finally{polling=false;}
  }
  setInterval(check,5000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!container.hidden)load()});
})();
