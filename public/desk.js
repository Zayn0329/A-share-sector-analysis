'use strict';
const el=id=>document.getElementById(id);
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';
const pct=n=>Number.isFinite(n)?(n>0?'+':'')+fmt(n)+'%':'—';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const tone=v=>v>0?'gain':v<0?'loss':'even';
const ink=v=>v>0?'#cf2739':v<0?'#008452':'#777777';
const list=()=>JSON.parse(localStorage.getItem('money.watch')||'[]').filter(s=>/^(sh60|sh68|sz00|sz30)\d{4}$/.test(s)).slice(0,30);
const bad=q=>q.open<q.prev||q.low<=q.prev*.965+1e-8;
const change=(v,p)=>100*(v/p-1);
const bj=()=>new Date(Date.now()+8*3600000).toISOString();
const clock=()=>el('time').textContent='北京 '+bj().slice(11,19);
clock();setInterval(clock,1000);
let generation=0,active='',filter='all',quotes=[],daily=new Map(),failed=0,timer,loading=false;
async function get(url){
  const res=await fetch('/api/'+url,{signal:AbortSignal.timeout(18000)});
  const data=await res.json();
  if(!res.ok)throw Error(data.detail||data.error);
  return data;
}
function openPanel(id){
  if(id==='manage')el('codes').value=list().map(s=>s.slice(2)).join(' ');
  if(['amv','manage'].includes(id)&&!el(id).open)el(id).showModal();
}
el('upload').onclick=()=>openPanel('amv');
el('edit').onclick=()=>openPanel('manage');
window.onhashchange=()=>openPanel(location.hash.slice(1));window.onhashchange();
for(const btn of document.querySelectorAll('[data-close]'))btn.onclick=()=>btn.closest('dialog').close();
for(const dlg of document.querySelectorAll('dialog'))dlg.onclose=()=>history.replaceState(null,'',location.pathname);
el('codes').oninput=()=>el('codes').setCustomValidity('');
el('clear').onclick=()=>{el('codes').value='';el('codes').setCustomValidity('')};
function save(symbols){
  localStorage.setItem('money.watch',JSON.stringify(symbols));
  el('manage').close();filter='all';reload();
}
el('codesForm').onsubmit=e=>{
  e.preventDefault();const input=el('codes');
  const codes=[...new Set(input.value.split(/[\s;,，；]+/).filter(Boolean))];
  if(codes.length>30||codes.some(s=>!/^(60|68|00|30)\d{4}$/.test(s))){
    input.setCustomValidity('请填写不超过 30 个沪深 A 股六位代码');input.reportValidity();return;
  }
  save(codes.map(c=>(c.startsWith('6')?'sh':'sz')+c));
};
el('pin').onclick=()=>{
  const a=list();
  if(!active)return;
  if(a.includes(active))save(a.filter(v=>v!==active));
  else if(a.length<30)save([...a,active]);
  else openPanel('manage');
};
function graph(d){
  const b=d.bars,x=b.at(-1),s=d.study,w=s.wave;
  const X=i=>8+i*12;
  const low=Math.min(...b.flatMap(v=>[v.l,v.w,v.y])),high=Math.max(...b.flatMap(v=>[v.h,v.w,v.y]));
  const Y=v=>206-174*(v-low)/(high-low||1);
  const max=Math.max(...b.map(v=>v.v));
  const jmax=Math.max(110,...b.map(v=>v.j)),jmin=Math.min(-10,...b.map(v=>v.j));
  const J=v=>371-72*(v-jmin)/(jmax-jmin);
  function line(k,fn,color,dash=''){
    return '<polyline fill="none" stroke="'+color+'" stroke-width="1.8" stroke-dasharray="'+dash+'" points="'+b.map((v,i)=>X(i)+','+fn(v[k])).join(' ')+'"/>';
  }
  const slab=w?'<rect fill="#eaeaec" y="20" x="'+(X(b.findIndex(v=>v.date===w.start))-6)+'" width="'+12*b.filter(v=>v.date>=w.start&&v.date<=w.end).length+'" height="260"/>':'';
  el('spark').innerHTML='<svg preserveAspectRatio="none" viewBox="0 0 730 407" role="img" aria-label="近六十日 K 线、成交量及 KDJ">'+slab+
    [30,118,207,283,J(0),J(100)].map(y=>'<path stroke="#ddd" d="M0 '+y+'h730"/>').join('')+
    b.map((v,i)=>{
      const color=ink(v.c-v.o),fill=v.c>v.o?'white':color,top=Y(Math.max(v.c,v.o)),h=Math.max(1,Y(Math.min(v.c,v.o))-top),vol=54*v.v/max;
      return '<g stroke="'+color+'" fill="'+fill+'"><path d="M'+X(i)+' '+Y(v.h)+'V'+Y(v.l)+'"/><rect x="'+(X(i)-3.6)+'" y="'+top+'" width="7.2" height="'+h+'"/><rect x="'+(X(i)-3.6)+'" width="7.2" y="'+(281-vol)+'" height="'+vol+'"/></g>';
    }).join('')+line('w',Y,'#181818')+line('y',Y,'#787878','6 4')+
    line('k',J,'#8b8b8e')+line('d',J,'#333','5 3')+b.slice(1).map((v,i)=>'<path stroke="'+ink(v.j-b[i].j)+'" stroke-width="2.2" d="M'+X(i)+' '+J(b[i].j)+'L'+X(i+1)+' '+J(v.j)+'"/>').join('')+
    '<g fill="#555" font-size="15"><text y="21">日线　实线 白线　虚线 黄线</text><text y="227">VOL</text><text y="301">K 实线　D 虚线　J 红升绿降</text><text y="398">'+b[0].date+'</text><text x="730" text-anchor="end" y="398">'+x.date+'</text></g><path id="cursor" stroke="#777" stroke-dasharray="2 3"/></svg>';
  function inspect(i){
    const v=b[i];el('cursor').setAttribute('d','M'+X(i)+' 20V380');
    el('readout').className='sub '+tone(v.c-v.o);
    el('readout').textContent=v.date+'　开 '+fmt(v.o)+'　高 '+fmt(v.h)+'　低 '+fmt(v.l)+'　收 '+fmt(v.c)+'　K '+fmt(v.k)+'　D '+fmt(v.d)+'　J '+fmt(v.j);
  }
  const svg=el('spark').firstChild;
  // Keep captions legible even when the chart uses the shallow side-screen layout.
  const fit=()=>{
    const {width,height}=svg.getBoundingClientRect();
    if(!width||!height)return;
    for(const text of svg.querySelectorAll('text')){
      const x=text.x.baseVal[0]?.value||0,y=text.y.baseVal[0]?.value||0;
      text.setAttribute('transform','translate('+x+' '+y+') scale('+(730/width*.75)+' '+(407/height*.75)+') translate('+(-x)+' '+(-y)+')');
    }
  };
  fit();
  svg.onpointermove=e=>{const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());inspect(Math.min(59,Math.max(0,Math.round((p.x-8)/12))))};
  svg.onpointerleave=()=>inspect(59);inspect(59);
  el('facts').innerHTML=[['白线',fmt(x.w)],['黄线',fmt(x.y)],['J 值',fmt(x.j)],['收盘距黄线',pct(s.gap)],['当日量 / 峰值阳量',w?fmt(w.ratio)+'%':'—'],['末端连缩',w?w.streak+' 次':'—']].map(([k,v])=>'<div><small>'+k+'</small><b class="'+(k==='收盘距黄线'?tone(s.gap):'')+'">'+v+'</b></div>').join('');
  el('wave').textContent=w?'灰带 · 量价启动 '+w.start+' 至 '+w.end+'　峰值阳量 '+w.peak+'　峰后阴量比 '+fmt(w.pressure)+'%　回调均量比 '+fmt(w.average)+'%':'近 20 根未找到满足条件的完整建仓与回调区间。';
}
const openingCache=new Map();
async function showOpening(q){
  const line=el('opening');
  if(!q){line.textContent='';return}
  const date=q.date.replaceAll('-',''),key=q.symbol+date;
  line.className='sub';
  line.textContent='前十分钟 · 等待 09:40 完成';
  if(q.time<'09:40:00')return;
  line.textContent='前十分钟 · 核验中';
  if(!openingCache.has(key)){
    openingCache.set(key,get('opening?symbol='+q.symbol+'&date='+date)
      .then(r=>r.data).catch(()=>null));
  }
  const x=await openingCache.get(key);
  if(!x){
    const missing=openingCache.get(key);
    setTimeout(()=>{if(openingCache.get(key)===missing)openingCache.delete(key)},30000);
  }
  if(q!==quotes.find(v=>v.symbol===active))return;
  if(x&&Math.abs(x.open-q.open)<=.005&&x.low>=q.low-.005)line.className='sub '+tone(x.low-q.prev);
  line.textContent=!x||Math.abs(x.open-q.open)>.005||x.low<q.low-.005?
    '前十分钟 · 分时缺失或冲突，无法核验':
    '09:30–09:40  最低 '+fmt(x.low)+'　'+pct(change(x.low,q.prev))+'　'+
    (x.low<=q.prev*.965+1e-8?'触及 −3.5%':'未触及 −3.5%')+(q.open<q.prev?'　低开':'');
}
function detail(){
  const q=quotes.find(v=>v.symbol===active),d=daily.get(active);
  showOpening(q);
  el('stock').textContent=q?q.name:'量价结构';
  el('pin').disabled=!q;el('pin').textContent=list().includes(active)?'移出自选':'加入自选';
  el('date').textContent=d?d.bars.at(-1).date+' · '+d.source:'';
  if(d){graph(d);return}
  for(const k of ['wave','facts','readout'])el(k).textContent='';
  el('spark').textContent=q?daily.has(active)?'日线暂不可用，请稍后刷新。':'正在核对收盘日线…':'选择股票查看量价结构。';
}
function render(){
  const latest=quotes.map(q=>q.date).sort().at(-1),day=bj().slice(0,10);
  const last=quotes.map(q=>daily.get(q.symbol)?.bars.at(-1).date||'').sort().at(-1);
  const qualify=q=>q.date===day&&daily.get(q.symbol)?.bars.at(-1).date===last&&daily.get(q.symbol)?.study.b101;
  const current=quotes.filter(q=>q.date===latest);
  el('risk').textContent=current.length?current.filter(q=>q.open<q.prev).length+' / '+current.filter(q=>q.low<=q.prev*.965+1e-8).length:'—';
  el('riskTime').textContent=latest?latest+' · 按昨收':'暂无有效报价';
  el('count').textContent=quotes.length+' 只';
  el('signals').textContent=last&&latest===day?quotes.filter(qualify).length+' 只':'—';
  el('signalDate').textContent=last?(day!==latest?'非今日报价 · 仅复核':'日线至 '+last):'等待日线';
  const rows=quotes.filter(q=>filter==='all'||(filter==='flag'?q.date===latest&&bad(q):qualify(q)));
  for(const k of ['flag','all','focus'])el(k).classList.toggle('solid',filter===k);
  el('rows').innerHTML=rows.map(q=>{
    const d=daily.get(q.symbol),x=d?.bars.at(-1);
    return '<tr data-s="'+q.symbol+'"><td><button>'+esc(q.name)+'</button><small>'+q.symbol.slice(2)+' · '+q.date.slice(5)+' '+q.time+'</small></td><td class="'+tone(q.price-q.prev)+'">'+fmt(q.price)+'</td><td class="'+tone(q.price-q.prev)+'">'+pct(change(q.price,q.prev))+'</td><td class="'+tone(q.open-q.prev)+'">'+pct(change(q.open,q.prev))+'</td><td class="'+tone(q.low-q.prev)+'">'+pct(change(q.low,q.prev))+'</td><td>'+fmt(x?.j)+'</td><td class="'+tone(d?.study.gap)+'">'+pct(d?.study.gap)+'<small>'+(x?x.date:daily.has(q.symbol)?'日线缺失':'读取中')+'</small></td></tr>';
  }).join('');
  el('empty').hidden=!!rows.length;
  el('empty').textContent=rows.length?'':filter==='focus'&&day!==latest?'需要当日报价核验证券状态，暂不列候选。':'当前条件下无可显示的记录。';
  if(!rows.some(q=>q.symbol===active))active=rows[0]?.symbol||'';
  select(active);
}
function select(s){
  active=s;
  for(const row of el('rows').children)row.classList.toggle('selected',row.dataset.s===s);
  detail();
}
el('rows').onclick=e=>{const tr=e.target.closest('tr');if(tr)select(tr.dataset.s)};
for(const k of ['all','flag','focus'])el(k).onclick=()=>{filter=k;render()};
let nextDaily=0,scope=[];
async function reload(reset=true){
  if(loading&&!reset)return;
  const id=++generation,custom=list();
  clearTimeout(timer);loading=true;
  let delay=10000;
  if(reset||Date.now()>=nextDaily){
    daily.clear();failed=0;nextDaily=Date.now()+300000;
    scope=custom.slice();
    if(reset){quotes=[];render()}
  }
  el('listName').textContent=custom.length?'自选观察':'成交额前列';
  el('hint').textContent='更新中…';
  try{
    if(!scope.length){
      const pool=await get('pool?page=1&hot=1');
      if(id!==generation)return;
      scope=pool.codes.slice(0,10);
    }
    const result=await get('watch?symbols='+scope.join(','));
    if(id!==generation)return;
    delay=result.market.aShare==='盘中'?10000:60000;
    quotes=result.rows;
    el('scope').textContent=result.market.aShare+' · 已核验 '+quotes.length+' / '+scope.length;
    render();
    const todo=quotes.filter(q=>!daily.has(q.symbol));
    async function worker(){
      while(todo.length&&id===generation){
        const q=todo.shift();
        try{const d=await get('study?symbol='+q.symbol);if(id===generation)daily.set(q.symbol,d)}
        catch{if(id===generation){daily.set(q.symbol,null);failed++}}
        if(id===generation)render();
      }
    }
    await Promise.all(Array.from({length:3},worker));
    if(id===generation)el('hint').textContent='报价更新 '+result.market.beijingTime+' · 日线失败 '+failed+' · 未显示 '+scope.filter(s=>!quotes.some(q=>q.symbol===s)).map(s=>s.slice(2)).join('、')+(scope.length===quotes.length?'0 只':'（状态未知、ST 或无报价）');
  }catch(e){
    if(id!==generation)return;
    quotes=[];render();el('scope').textContent='报价不可用';
    el('hint').textContent='本次更新失败 · '+e.message+'。可手动输入自选或稍后刷新。';
  }finally{
    if(id===generation){loading=false;timer=setTimeout(()=>{if(!document.hidden)reload(false)},delay)}
  }
}
el('refresh').onclick=()=>reload();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)reload(false)});
window.addEventListener('resize',()=>{const d=daily.get(active);if(d)graph(d)});
window.addEventListener('storage',e=>{if(e.key==='money.watch')reload();});
reload();
