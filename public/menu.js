'use strict';

(()=>{
  const groups=[
    ['市场概览','/',[
      ['指数行情',['A 股与港股','/#indices'],['美股三大指数','/#us'],['上证与活跃市值','/compare.html']],
      ['市场资金',['板块排名','/#ranking'],['资金流向','/#flow']],
      ['观察工具',['副屏盯盘','/desk.html']]
    ]],
    ['板块资金','/#ranking',[
      ['板块排名',['行业板块','/#industry'],['概念板块','/#concept'],['地域板块','/#region']],
      ['资金动向',['涨幅最大','/#up'],['跌幅最大','/#down'],['净流入与净流出','/#flow']],
      ['指数对照',['市场分时','/#indices'],['日 K 叠加','/compare.html']]
    ]],
    ['市值对照','/compare.html',[
      ['日 K 叠加',['上证与活跃市值','/compare.html'],['同基准涨幅','/compare.html#return']],
      ['观察周期',['近 30 日','/compare.html#30'],['近 60 日','/compare.html#60'],['近 120 日','/compare.html#120']],
      ['数据与窗口',['导入活跃市值','/desk.html#amv'],['新窗口打开','/compare.html',true]]
    ]],
    ['副屏盯盘','/desk.html',[
      ['我的副屏',['自选观察','/desk.html'],['量价结构','/desk.html#structure'],['新窗口打开','/desk.html',true]],
      ['管理',['管理自选','/desk.html#manage'],['导入活跃市值','/desk.html#amv']],
      ['市场对照',['上证与活跃市值','/compare.html'],['板块排名','/#ranking']]
    ]],
    ['市场环境','/environment.html',[
      ['市场环境识别',['收盘评分','/environment.html'],['历史记录','/environment.html#history']],
      ['研究',['评分规则','/environment.html#rules'],['活跃市值','/compare.html']],
    ]],
  ];
  // 四个转折点依次为低点、前高、抬高的低点和新高。导航与标签页共享同一图形。
  const mark='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="#000"/><path d="M4.5 22.5 8.35 10.7C8.82 9.22 10.2 8.86 11.22 9.76L17.42 15.28 19.8 7.82Q20.55 5.5 22.96 5.5H23.5L19.65 17.3C19.18 18.78 17.8 19.14 16.78 18.24L10.58 12.72 8.2 20.18Q7.45 22.5 5.04 22.5Z" fill="#fff"/></svg>';
  const tabIcon=document.createElement('link');
  tabIcon.rel='icon';
  tabIcon.type='image/svg+xml';
  tabIcon.href='data:image/svg+xml,'+encodeURIComponent(mark);
  document.head.append(tabIcon);
  const nav=document.createElement('nav');
  nav.className='money-nav';
  nav.setAttribute('aria-label','主导航');
  const link=([label,url,blank])=>'<a href="'+url+'"'+(blank?' target="_blank" rel="noopener"':'')+'>'+label+'</a>';
  nav.innerHTML='<div class="money-inner"><a class="wordmark" aria-label="Money 首页" href="/">'+mark+'Money</a>'+
    groups.map(([name,url,columns],i)=>'<div class="nav-item"><a href="'+url+'" aria-controls="panel'+i+'" aria-expanded="false">'+name+'</a><div inert class="fly" id="panel'+i+'"><div>'+
      columns.map(([sub,...links])=>'<div><small>'+sub+'</small>'+links.map(link).join('')+'</div>').join('')+'</div></div></div>').join('')+
    '<div class="nav-tools"><button class="expand" aria-label="全屏切换" title="全屏切换"><svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.6" fill="none"><path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5"/></svg></button></div></div><div class="veil"></div>';
  const tools=document.querySelector('#market-tools');
  if(tools)nav.querySelector('.nav-tools').prepend(tools.content);
  document.body.prepend(nav);
  const items=[...nav.querySelectorAll('.nav-item')];
  let pending;
  function show(item){
    clearTimeout(pending);
    nav.classList.toggle('expanded',!!item);
    for(const node of items){
      node.classList.toggle('open',item===node);
      node.firstElementChild.setAttribute('aria-expanded',item===node);
      node.querySelector('.fly').inert=item!==node;
    }
  }
  items.forEach(item=>{
    const primary=item.firstElementChild;
    item.onpointerenter=e=>{if(e.pointerType==='mouse')show(item)};
    primary.onclick=e=>{
      if(e.pointerType==='touch'&&!item.classList.contains('open')){
        e.preventDefault();show(item);
      }
    };
    primary.onkeydown=e=>{
      if(e.key==='ArrowDown'||e.key===' '){
        e.preventDefault();show(item);item.querySelector('.fly a').focus();
      }
    };
  });
  nav.onpointerenter=()=>clearTimeout(pending);
  nav.onpointerleave=e=>{if(e.pointerType==='mouse')pending=setTimeout(()=>show(),100)};
  // Leave time for the panel to unfold under a fast-moving pointer.
  nav.querySelector('.veil').onpointerenter=e=>{
    if(e.pointerType==='mouse'){
      clearTimeout(pending);
      pending=setTimeout(()=>show(),140);
    }
  };
  for(const panel of nav.querySelectorAll('.fly')){
    panel.onpointerenter=()=>clearTimeout(pending);
  }
  for(const node of nav.querySelectorAll('.wordmark,.nav-tools')){
    node.onpointerenter=e=>{if(e.pointerType==='mouse')show()};
  }
  nav.querySelector('.veil').onclick=()=>show();
  nav.addEventListener('focusout',e=>{if(!nav.contains(e.relatedTarget))show()});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      if(nav.querySelector('.open .fly:focus-within'))nav.querySelector('.open>a')?.focus();
      show();
    }
  });
  nav.querySelector('.expand').onclick=async()=>{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  };
  function jump(){
    const target=location.hash.slice(1);
    if(target==='daily'&&document.body.classList.contains('market')){location.replace('/compare.html');return}
    const sector=['industry','concept','region','ranking','flow','up','down'].includes(target);
    items.forEach((node,i)=>{
      const current=location.pathname===new URL(node.firstElementChild.href).pathname&&(i>1||sector===(i===1));
      if(current)node.firstElementChild.setAttribute('aria-current','page');
      else node.firstElementChild.removeAttribute('aria-current');
    });
    if(['industry','concept','region'].includes(target))document.querySelector('[data-type="'+target+'"]')?.click();
    if(['up','down'].includes(target))document.querySelector('[data-order="'+target+'"]')?.click();
    if(sector)document.getElementById(target==='flow'?'flow':'ranking')?.scrollIntoView({block:'nearest'});
    if(target==='rules'&&document.querySelector('#rules'))document.querySelector('#rules').open=true;
  }
  window.addEventListener('hashchange',jump);
  nav.addEventListener('click',e=>{
    const a=e.target.closest('a');
    if(!a||e.defaultPrevented)return;
    show();
    if(a.hash&&a.href===location.href)window.dispatchEvent(new Event('hashchange'));
    if(location.pathname==='/compare.html'&&a.pathname===location.pathname&&!a.hash&&!a.target){
      e.preventDefault();history.replaceState(null,'',a.pathname);
      document.getElementById('prices').click();
    }
  });
  document.addEventListener('DOMContentLoaded',jump);
})();
