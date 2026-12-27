'use strict';

(()=>{
  const $=id=>document.getElementById(id), svg=$('overlay');
  const ink=v=>v>0?'#cf2739':v<0?'#008452':'#757579';
  const pct=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(2)+'%':'—';
  let relative=location.hash==='#return', latest, date, step, left, dates=[], inspect;
  function render({sh,active,span,source,amvHighlight}){
    dates=Array.from(new Set([...sh,...active].map(b=>b.date))).sort().slice(-span);
    const rows=[sh,active].map(list=>{
      const byDate=new Map(list.map(b=>[b.date,b]));
      return dates.map(d=>byDate.get(d));
    });
    const common=dates.findIndex((_,i)=>rows[0][i]&&rows[1][i]);
    const useReturn=relative&&common>=0;
    const base=rows.map(list=>list[common]?.c);
    const value=(p,k)=>useReturn?100*(p/base[k]-1):p;
    const warnings=[];
    if(!sh.length)warnings.push('上证日线暂不可用');
    if(!active.length)warnings.push('活跃市值'+(source||'暂不可用')+'，可导入 0AMV');
    if(sh.length&&active.length&&common<0)warnings.push('本区间没有共同交易日');
    if(common>=0&&rows.some(list=>list.includes(undefined)))warnings.push('部分日期缺少日线，已留空');
    $('notice').textContent=warnings.join(' · ');
    $('period').textContent=dates.length?dates[0]+' — '+dates.at(-1)+'　·　'+dates.length+' 个交易日':'暂无日线';
    $('returns').disabled=common<0;
    $('prices').setAttribute('aria-pressed',!useReturn);
    $('returns').setAttribute('aria-pressed',useReturn);
    $('shAxis').textContent=useReturn?'空心 · 000001':'空心 · 左轴';
    $('amvAxis').textContent=useReturn?'实心 · 0AMV':'实心 · 右轴';
    $('scaleNote').textContent=useReturn?'两组开高低收均相对 '+dates[common]+' 各自收盘价计算。':'左右轴独立缩放，比较涨跌幅请切换「同基准涨幅」。';
    for(const b of document.querySelectorAll('[data-len]'))b.setAttribute('aria-pressed',+b.dataset.len===span);
    const w=svg.clientWidth,h=svg.clientHeight,compact=w<590;
    if(!w||!h)return;
    svg.setAttribute('viewBox','0 0 '+w+' '+h);
    if(!dates.length){
      svg.innerHTML='<text x="50%" y="50%" text-anchor="middle">暂无可显示的日 K</text>';
      for(const key of ['shQuote','amvQuote','readDate','dayState'])$(key).textContent='—';
      inspect=null;return;
    }
    left=compact?45:74;
    const right=w-(compact?48:82),top=22,bottom=h-34;
    step=(right-left)/dates.length;
    const x=i=>left+step*(i+.5);
    const bounds=rows.map((list,k)=>list.flatMap(b=>b?[value(b.l,k),value(b.h,k)]:[]));
    const axes=bounds.map(data=>{
      const values=useReturn?bounds.flat():data;
      if(!values.length)return null;
      const min=Math.min(...values),max=Math.max(...values);
      const pad=(max-min||Math.abs(min)*.01||1)*.06;
      return [min-pad,max+pad];
    });
    const y=(v,k)=>bottom-(value(v,k)-axes[k][0])/(axes[k][1]-axes[k][0])*(bottom-top);
    const layers=[[],[]],back=[],marks=[];
    const text=(xx,yy,t,anchor='middle')=>'<text x="'+xx+'" y="'+yy+'" text-anchor="'+anchor+'">'+t+'</text>';
    const grid=Math.max(4,Math.min(10,Math.floor((bottom-top)/58)));
    for(let j=0;j<=grid;j++){
      const yy=top+j*(bottom-top)/grid;
      back.push('<path d="M'+left+' '+yy+'H'+right+'" stroke="#eaeaec"/>');
      axes.forEach((axis,k)=>{
        if(!axis)return;
        const v=axis[1]-(axis[1]-axis[0])*j/grid;
        back.push(text(k?right+7:left-7,yy+4,useReturn?v.toFixed(1)+'%':v.toFixed(compact?0:k?0:2),k?'start':'end'));
      });
    }
    if(useReturn)back.push('<path d="M'+left+' '+y(base[0],0)+'H'+right+'" stroke="#999" stroke-dasharray="4 3"/>');
    const stride=Math.ceil(dates.length/Math.max(2,Math.floor((right-left)/86)));
    dates.forEach((d,i)=>{
      const xx=x(i),a=rows[1][i];
      if(a?.day!=null)back.push('<rect x="'+(xx-step/2)+'" y="'+top+'" width="'+step+'" height="'+(bottom-top)+'" fill="'+ink(a.day?1:-1)+'" opacity=".042"/>');
      if(a&&a.day!==a.next)marks.push('<circle cx="'+xx+'" cy="10" r="3" fill="'+ink(a.next?1:-1)+'"/>');
      if(i===dates.length-1||(!(i%stride)&&dates.length-1-i>=stride*.7))
        marks.push(text(xx,bottom+23,d.slice(5).replace('-','/')));
      rows.forEach((list,k)=>{
        const b=list[i];
        if(!b)return;
        const width=Math.max(.8,Math.min(k?15:26,step*(k ? .36 : .68)));
        const highlight=k===1?amvHighlight(b.rate):null;
        const stroke=highlight||ink(b.c-b.o),o=y(b.o,k),c=y(b.c,k);
        const y1=Math.min(c,o),y2=Math.max(c,o);
        layers[k].push('<g stroke="'+stroke+'" stroke-width="'+(step<6 ? .8 : k?1.1:1.5)+'">'+
          '<path d="M'+xx+' '+y(b.h,k)+'V'+y1+'M'+xx+' '+y2+'V'+y(b.l,k)+'"/>'+
          '<rect x="'+(xx-width/2)+'" width="'+width+'" y="'+y1+'" height="'+Math.max(1,y2-y1)+'" fill="'+(k?stroke:'none')+'"/></g>');
      });
    });
    svg.innerHTML=back.join('')+layers.map((g,k)=>'<g id="layer'+k+'">'+g.join('')+'</g>').join('')+
      marks.join('')+'<path id="cursor" stroke="#666" stroke-width="1" stroke-dasharray="4 3"/>';
    inspect=index=>{
      const i=index==null?dates.length-1:Math.max(0,Math.min(dates.length-1,index));
      date=index==null?null:dates[i];
      $('readDate').textContent=dates[i];
      $('cursor').setAttribute('d',date?'M'+x(i)+' 5V'+bottom:'');
      const a=rows[1][i];
      $('dayState').textContent=a?.day==null?'当日区间待确认':a.day?'当日多头':'当日空头';
      if(a&&a.day!==a.next)$('dayState').textContent+=a.next?' · 次日转多':' · 次日转空';
      rows.forEach((list,k)=>{
        const q=$(k?'amvQuote':'shQuote'),b=list[i];
        if(!b){q.innerHTML='<b>—</b><div class="ohlc">当日无数据</div>';return}
        const fmt=n=>n.toFixed(k?1:2);
        q.innerHTML='<b>'+fmt(b.c)+'</b><em style="color:'+ink(b.rate)+'">'+pct(b.rate)+'</em>'+
          (useReturn?'　<small style="color:'+ink(value(b.c,k))+'">累计 '+pct(value(b.c,k))+'</small>':'')+
          '<div class="ohlc">'+['开','高','低','收'].map((key,m)=>'<span>'+key+' '+fmt([b.o,b.h,b.l,b.c][m])+'</span>').join('')+'</div>';
      });
    };
    inspect(date&&dates.includes(date)?dates.indexOf(date):null);
  }
  function point(e){inspect?.(Math.floor((e.clientX-svg.getBoundingClientRect().left-left)/step))}
  svg.onpointermove=point;
  svg.onpointerdown=point;
  svg.onpointerleave=e=>{if(e.pointerType==='mouse')inspect?.(null)};
  svg.onkeydown=e=>{
    if(e.key==='Escape')inspect?.(null);
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();
      inspect?.((date?dates.indexOf(date):dates.length-1)+(e.key==='ArrowLeft'?-1:1));
    }
  };
  function update(){if(latest)render(latest)}
  $('prices').onclick=()=>{relative=false;update()};
  $('returns').onclick=()=>{relative=true;update()};
  window.addEventListener('hashchange',()=>{relative=location.hash==='#return';update()});
  new ResizeObserver(update).observe(svg);
  window.drawComparison=data=>{latest=data;update()};
})();
