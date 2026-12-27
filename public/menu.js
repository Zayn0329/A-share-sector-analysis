'use strict';
(()=>{
  const groups=[
    ['市场概览','/',[['看市场',['三大指数','/'],['上证与活跃市值','/#daily'],['板块排名','/#ranking'],['资金流向','/#flow']],['板块分类',['行业板块','/#industry'],['概念板块','/#concept'],['地域板块','/#region']]]],
    ['副屏盯盘','/desk.html',[['看个股',['自选盯盘','/desk.html'],['量价结构','/desk.html#structure']],['工具',['管理自选','/desk.html#manage'],['活跃市值','/desk.html#amv'],['新窗口打开','/desk.html',true]]]],
  ];
  const nav=document.createElement('nav');
  nav.className='money-nav';
  nav.setAttribute('aria-label','主导航');
  const link=([label,url,blank])=>'<a href="'+url+'"'+(blank?' target="_blank" rel="noopener"':'')+'>'+label+'</a>';
  nav.innerHTML='<div class="money-inner"><a class="wordmark" href="/"><svg width="25" height="25" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="currentColor"/><path d="M5 19V9l6 8 5-9v11l7-10" stroke="white" fill="none" stroke-linejoin="round" stroke-width="2"/></svg>Money</a>'+
    groups.map(([name,url,columns],i)=>'<div class="nav-item"><a '+(location.pathname===url?'aria-current="page" ':'')+'href="'+url+'">'+name+'</a><button aria-label="展开'+name+'" aria-expanded="false" aria-controls="panel'+i+'">⌄</button><div inert class="fly" id="panel'+i+'"><div>'+
    [...columns,['快捷入口',['市场概览','/'],['副屏盯盘','/desk.html']]].map(([sub,...links])=>'<div><small>'+sub+'</small>'+links.map(link).join('')+'</div>').join('')+'</div></div></div>').join('')+
    '<button class="expand" aria-label="全屏切换" title="全屏切换"><svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.7" fill="none"><path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5"/></svg></button></div><div class="veil"></div>';
  document.body.prepend(nav);
  const items=[...nav.querySelectorAll('.nav-item')];
  let pending;
  function show(item){
    clearTimeout(pending);
    nav.classList.toggle('expanded',!!item);
    for(const node of items){
      node.classList.toggle('open',item===node);
      node.querySelector('button').setAttribute('aria-expanded',item===node);
      node.querySelector('.fly').inert=item!==node;
    }
  }
  items.forEach(item=>{
    item.onpointerenter=e=>{
      if(e.pointerType==='mouse'&&matchMedia('(min-width:761px)').matches)show(item);
    };
    item.querySelector('button').onclick=()=>show(item.classList.contains('open')?null:item);
    item.onkeydown=e=>{
      if(e.key==='ArrowDown'){e.preventDefault();show(item);item.querySelector('.fly a').focus()}
    };
  });
  nav.onpointerleave=()=>{pending=setTimeout(()=>show(),100)};
  nav.querySelector('.veil').onpointerenter=()=>show();
  nav.querySelector('.veil').onclick=()=>show();
  nav.onclick=e=>{if(e.target.closest('a'))show()};
  nav.addEventListener('focusout',e=>{if(!nav.contains(e.relatedTarget))show()});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      nav.querySelector('.open button')?.focus();show();
    }
  });
  nav.querySelector('.expand').onclick=async()=>{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  };
  function jump(){
    const target=location.hash.slice(1);
    if(['industry','concept','region'].includes(target))document.querySelector('[data-type="'+target+'"]')?.click();
    if(target==='rules'&&document.querySelector('details'))document.querySelector('details').open=true;
  }
  window.addEventListener('hashchange',jump);
  nav.addEventListener('click',e=>{
    const a=e.target.closest('a');
    if(a&&a.hash&&a.href===location.href)window.dispatchEvent(new Event('hashchange'));
  });
  document.addEventListener('DOMContentLoaded',jump);
})();
