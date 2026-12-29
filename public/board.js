'use strict';
const $=id=>document.getElementById(id);
const fields=['trend','wide','volume','b1','active'],caps=[30,25,15,20,10];
const labels=['趋势结构','市场宽度','量价方向','B1 赚钱效应','活跃市值'];
const fmt=(x,n=2)=>x==null?'—':x.toFixed(n);
const pct=x=>x==null?'—':fmt(x*100,1)+'%';
let data=[],visible=[],page=0,range=120,selected='',timer,points=[];
function bounds(r){
  const lo=fields.reduce((s,f)=>s+(r[f]??0),0);
  return [lo,lo+fields.reduce((s,f,i)=>s+(r[f]==null?caps[i]:0),0)];
}
function inspect(day){
  const r=data.find(x=>x.date===day);
  if(!r)return;
  selected=day;
  $('day').textContent=day+'　'+r.source;
  $('latest').hidden=day===data.at(-1).date;
  const count=fields.filter(f=>r[f]!=null).length;
  const [lo,hi]=bounds(r);
  const incomplete=r.score==null;
  $('progress').textContent=incomplete?'已计分 '+count+' / 5 项 · 分项小计':'已计分 5 / 5 项 · 总分';
  $('score').textContent=count?lo:'—';
  $('limit').textContent=count?' / '+(100-hi+lo)+' 分':'';
  $('state').textContent=incomplete?'总分待定':r.state;
  $('day').title='评分写入 '+r.recorded+(r.captured?' · 采集 '+r.captured:'');
  $('state').className=r.up===3?'up':r.down===3?'down':'';
  const needs=[];
  if(r.b1==null){
    const gaps=[];
    if(r.coverage<20)gaps.push('缺 '+(20-r.coverage)+' 日结算记录');
    if(r.done<30)gaps.push('距 30 笔还差 '+(30-r.done)+' 笔');
    needs.push('普通 B1 '+gaps.join('，'));
  }
  for(const reason of (r.missing||'').split('；'))if(reason&&!reason.startsWith('B1'))needs.push(reason);
  $('why').textContent=incomplete?'总分可能在 '+lo+'–'+hi+' 分。'+needs.join('。')+'。':
    '上涨确认条件 '+r.up+'/3 天　下跌确认条件 '+r.down+'/3 天';
  const previous=data.findLast(b=>b.date<day&&b.score!=null);
  $('previous').hidden=!previous;
  if(previous){
    $('previous').textContent='上次完整评分　'+previous.date+' · '+previous.score+' 分 · '+previous.state+' ↗';
    $('previous').onclick=()=>inspect(previous.date);
  }
  const idx=data.indexOf(r),prev=data[idx-5];
  const rising=(v,p)=>v==null||p==null?'':v>p?'↑':v<p?'↓':'→';
  const trend=r.trend==null?'沪深 300 日线未满 119 日':
    '收盘 '+fmt(r.c)+' · 白线 '+fmt(r.w)+rising(r.w,prev?.w)+' · 黄线 '+fmt(r.y)+rising(r.y,prev?.y);
  const direction=!prev?'':r.c>prev.c?'近 5 日上涨':r.c<prev.c?'近 5 日下跌':'近 5 日持平';
  const missingB1=r.b1==null;
  const b1Details=missingB1?'覆盖 '+r.coverage+'/20 日 · 完结 '+r.done+'/30 笔':
    '近 20 日 · '+r.wins+' 胜 / '+r.done+' 笔';
  const details=[trend,
    r.width==null?'缺少可核验的沪深日线':r.above+' / '+r.n+' 只站上 MA20 · '+pct(r.width),
    r.volume==null?'沪深 300 成交额未满 20 日':direction+' · 5 / 20 日均额比 '+fmt(r.ratio,3)+'×',
    b1Details+(r.done?' · '+(missingB1?'已覆盖胜率 ':'胜率 ')+pct(r.win):''),
    r.active==null?'缺少同日 0AMV 收盘数据':r.active===10?'多头区间 · 最近触发 ≥ +4%':r.active===0?'空头区间 · 最近触发 ≤ −2.3%':'尚未触发多空阈值'];
  $('factors').innerHTML=fields.map((f,i)=>{
    const value=r[f],missing=value==null;
    const kind=missing?'missing':value===0?'zero':'scored';
    return '<div class="factor '+kind+'"><b>'+labels[i]+'</b><small>'+details[i]+'</small>'+
      '<i aria-hidden="true"><em style="width:'+100*(value??0)/caps[i]+'%"></em></i>'+
      '<span><b>'+(missing?'待补':value)+'</b> / '+caps[i]+'</span></div>';
  }).join('');
  $('factorNote').textContent='0 分表示有数据但未得分。'+(hi>lo?'待补项不按零分计算。':'')+'白黄线箭头表示与 5 日前相比的方向。';
  table();chart();
}
function table(){
  visible=data.filter(r=>(!$('from').value||r.date>=$('from').value)&&(!$('to').value||r.date<=$('to').value)&&
    (!$('filter').value||r.state===$('filter').value)).reverse();
  page=Math.min(page,Math.max(0,Math.ceil(visible.length/15)-1));
  $('rows').innerHTML=visible.slice(page*15,page*15+15).map(r=>
    '<tr data-day="'+r.date+'" class="'+(selected===r.date?'selected':'')+'"><td><button>'+r.date+'</button></td><td class="'+
    (r.up===3?'up':r.down===3?'down':'')+'">'+r.state+'</td><td><b>'+(r.score??'—')+'</b></td>'+
    fields.map(f=>'<td>'+(r[f]??'—')+'</td>').join('')+'<td>'+r.done+'</td><td>'+r.source+'</td></tr>').join('');
  $('summary').textContent=visible.length+' 日 · '+visible.filter(r=>r.score!=null).length+' 日完整　'+(visible.length?page+1:0)+' / '+Math.ceil(visible.length/15)+' 页';
  $('back').disabled=!page;$('next').disabled=(page+1)*15>=visible.length;
}
function chart(){
  points=data.slice(-range);
  const X=i=>42+982*i/Math.max(1,points.length-1),Y=s=>151-s*1.37;
  let path='',svg=[0,25,40,65,80,100].map(s=>'<text x="4" y="'+(Y(s)+4)+'">'+s+'</text><path stroke="#e5e5e8" d="M40 '+Y(s)+'h987"/>').join('');
  points.forEach((r,i)=>{
    const x=X(i);
    if(r.date===selected)svg+='<path stroke="#999" stroke-dasharray="3 3" d="M'+x+' 8V161"/>';
    if(r.score==null){
      const [lo,hi]=bounds(r);
      svg+='<path stroke="'+(r.date===selected?'#717177':'#ceced3')+'" stroke-width="2" d="M'+x+' '+Y(hi)+'V'+Y(lo)+'"/>';
      return;
    }
    path+=(points[i-1]?.score==null?'M':'L')+x+' '+Y(r.score)+' ';
    if(r.up===3||r.down===3||r.date===selected||points[i-1]?.score==null)
      svg+='<circle cx="'+x+'" cy="'+Y(r.score)+'" r="3" fill="'+(r.up===3?'#cf2739':r.down===3?'#008452':'#1d1d1f')+'"/>';
  });
  $('curve').innerHTML=svg+'<path fill="none" stroke="#29292d" stroke-width="1.4" d="'+path+'"/>'+
    '<text x="40" y="184">'+points[0].date+'</text><text x="1026" text-anchor="end" y="184">'+points.at(-1).date+'</text>';
}
function hover(e){
  const rect=$('curve').getBoundingClientRect();
  const i=Math.round(((e.clientX-rect.left)*1040/rect.width-42)/982*(points.length-1));
  const r=points[Math.min(points.length-1,Math.max(0,i))];
  $('hint').textContent=r.date+'　'+(r.score??bounds(r).join('–'))+' 分 · '+r.state;
  return r.date;
}
$('curve').onpointermove=hover;
$('curve').onclick=e=>inspect(hover(e));
$('latest').onclick=()=>inspect(data.at(-1).date);
$('rows').onclick=e=>{
  const row=e.target.closest('tr');
  if(row){inspect(row.dataset.day);window.scrollTo(0,0);}
};
$('ranges').onclick=e=>{
  if(!e.target.dataset.count)return;
  range=Number(e.target.dataset.count);
  for(const b of $('ranges').children)b.setAttribute('aria-pressed',String(b===e.target));
  chart();
};
for(const id of ['from','to','filter'])$(id).onchange=()=>{page=0;table();};
$('back').onclick=()=>{page--;table();};
$('next').onclick=()=>{page++;table();};
async function load(refresh=false){
  clearTimeout(timer);$('refresh').disabled=true;
  const time=new Date(Date.now()+28800000).toISOString().slice(11,16);
  let delay=time>='15:00'&&time<'16:00'?10000:60000;
  try{
    const res=await fetch('/api/environment',refresh?{method:'POST',headers:{'X-Money-Refresh':'1'}}:{});
    if(!res.ok)throw Error();
    const {rows,message,busy}=await res.json();
    $('status').textContent=message+'　·　'+(rows.length?'数据截至 '+rows.at(-1).date+'　·　15:00 检查活跃市值，15:10 后评分':'暂无可用历史，请检查日线与网络');
    if(busy)delay=3500;
    $('refresh').disabled=busy;
    if(!rows.length){
      data=[];selected='';page=0;$('report').hidden=true;
    }else if(JSON.stringify(rows)!==JSON.stringify(data)){
      if(selected===data.at(-1)?.date||!rows.some(r=>r.date===selected))selected='';
      data=rows;$('report').hidden=false;inspect(selected||rows.at(-1).date);
    }
  }catch{$('status').textContent='读取失败，请检查本机服务。已显示的数据可能较早。';$('refresh').disabled=false;}
  timer=setTimeout(load,delay);
}
$('refresh').onclick=()=>load(true);
load();