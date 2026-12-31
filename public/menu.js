'use strict';

(()=>{
  const groups=[
    ['市场概览','/',[['美股三大指数','/#us'],['A股三大指数','/#ashare']]],
    ['市场环境','/environment.html',[['市值对照','/compare.html']]],
    ['副屏盯盘','/desk.html',[]],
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
  const link=([label,url])=>'<a href="'+url+'">'+label+'</a>';
  nav.innerHTML='<div class="money-inner"><a class="wordmark" aria-label="Money 首页" href="/">'+mark+'Money</a>'+
    groups.map(([name,url,links],i)=>{
      const panel=links.length ? '<div inert class="fly" id="panel'+i+'"><div>'+links.map(link).join('')+'</div></div>' : '';
      const controls=panel?' aria-controls="panel'+i+'" aria-expanded="false"':'';
      return '<div class="nav-item"><a href="'+url+'"'+controls+'>'+name+'</a>'+panel+'</div>';
    }).join('')+
    '<div class="nav-tools"><button class="expand" aria-label="全屏切换" title="全屏切换"><svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.6" fill="none"><path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5"/></svg></button></div></div><div class="veil"></div>';
  const tools=document.querySelector('#market-tools');
  if(tools)nav.querySelector('.nav-tools').prepend(tools.content);
  document.body.prepend(nav);
  const items=[...nav.querySelectorAll('.nav-item')];
  let pending;
  function alignPanel(item){
    const primary=item.firstElementChild;
    const left=primary.getBoundingClientRect().left+parseFloat(getComputedStyle(primary).paddingLeft);
    item.style.setProperty('--menu-left',left+'px');
  }
  window.addEventListener('resize',()=>{
    const active=nav.querySelector('.nav-item.open');
    if(active)alignPanel(active);
  });
  function show(item){
    clearTimeout(pending);
    if(item)alignPanel(item);
    nav.classList.toggle('expanded',!!item);
    for(const node of items){
      if(!node.querySelector('.fly'))continue;
      node.classList.toggle('open',item===node);
      node.firstElementChild.setAttribute('aria-expanded',item===node);
      node.querySelector('.fly').inert=item!==node;
    }
  }
  items.forEach(item=>{
    const primary=item.firstElementChild;
    if(!item.querySelector('.fly')){item.onpointerenter=()=>show();return;}
    item.onpointerenter=e=>{if(e.pointerType==='mouse')show(item)};
    primary.onclick=e=>{
      if(e.pointerType==='touch'&&!item.classList.contains('open')){
        e.preventDefault();show(item);
      }
    };
    const links=[...item.querySelectorAll('.fly a')];
    item.querySelector('.fly').onkeydown=e=>{
      const i=links.indexOf(e.target);
      if(i<0||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
      e.preventDefault();
      if(e.key==='ArrowUp'&&i===0){primary.focus();return;}
      const next=e.key==='Home'?0:e.key==='End'?links.length-1:(i+(e.key==='ArrowDown'?1:-1))%links.length;
      links[next].focus();
    };
    primary.onkeydown=e=>{
      if(e.key==='ArrowDown'||e.key==='ArrowUp'||e.key===' '){
        e.preventDefault();show(item);links[e.key==='ArrowUp'?links.length-1:0].focus();
      }
    };
  });
  nav.addEventListener('focusin',e=>{
    const open=nav.querySelector('.nav-item.open');
    if(open&&!open.contains(e.target))show();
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
      const path=location.pathname==='/index.html'?'/':location.pathname;
      const current=groups[i][1]===path || groups[i][2].some(([,url])=>url.split('#')[0]===path);
      if(current)node.firstElementChild.setAttribute('aria-current','page');
      else node.firstElementChild.removeAttribute('aria-current');
    });
    for(const a of nav.querySelectorAll('.fly a')){
      const current=a.pathname===(location.pathname==='/index.html'?'/':location.pathname)&&(!a.hash||a.hash===location.hash);
      if(current)a.setAttribute('aria-current',a.hash?'location':'page');
      else a.removeAttribute('aria-current');
    }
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

  });
  document.addEventListener('DOMContentLoaded',jump);
})();
