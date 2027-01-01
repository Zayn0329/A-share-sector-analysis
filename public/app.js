'use strict';

/* 全市场指数与行业板块资金监控台 —— 前端
 * 所有数值均由后端 /api/* 提供，不使用任何模拟数据。
 */

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));

const UP = '#cf2739';
const DOWN = '#008452';
const AVG = '#808084';
const direction = delta => delta > 0 ? UP : delta < 0 ? DOWN : '#777777';
const REDS = ['#cc293c','#eb6770','#b91c32','#f69799','#db4351','#f4acaa','#b64143','#ec7c7e','#e85365','#a52a35'];
const GREENS = ['#008452','#40af86','#006946','#82c8af','#239369','#a8d9c3','#237956','#49b788','#67bf99','#136346'];

const state = {
  indices: null,
  sectors: null,
  order: 'up',        // up = 涨幅最大（降序），down = 跌幅最大（升序）
  type: 'industry',
  limit: 10,
  cards: new Map(),
  rowItems: new Map()
};

/* ---------------- 格式化 ---------------- */

function esc(v) {
  return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function finite(v) { return v !== null && v !== undefined && Number.isFinite(Number(v)); }
function fmtNum(v, d) {
  const digits = d === undefined ? 2 : d;
  if (!finite(v)) return '—';
  return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function signed(v, d) {
  if (!finite(v)) return '—';
  const n = Number(v);
  return (n > 0 ? '+' : n < 0 ? '−' : '') + fmtNum(Math.abs(n), d === undefined ? 2 : d);
}
function pct(v) { return finite(v) ? signed(v, 2) + '%' : '—'; }
function money(v) { // 元 -> 亿 / 万亿
  if (!finite(v)) return '—';
  const n = Number(v);
  return Math.abs(n) >= 1e12 ? fmtNum(n / 1e12, 2) + '万亿' : fmtNum(n / 1e8, 2) + '亿';
}
function yi(v, withSign) { // 元 -> 亿
  if (!finite(v)) return '—';
  const n = Number(v) / 1e8;
  const sign = withSign === false ? '' : (n > 0 ? '+' : n < 0 ? '−' : '');
  return sign + fmtNum(Math.abs(n), 2);
}
function cls(v) {
  if (!finite(v) || Number(v) === 0) return 'flat';
  return Number(v) > 0 ? 'up' : 'down';
}
function hexA(hex, a) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

async function api(url) {
  const res = await fetch(url, { cache: 'no-store' });
  let json;
  try { json = await res.json(); } catch { throw new Error('后端返回非 JSON'); }
  if (!res.ok) throw new Error(json.detail || json.error || ('HTTP ' + res.status));
  return json;
}

/* ---------------- 顶部状态栏 ---------------- */

function renderMarket(m) {
  if (!m) return;
  $$('[data-session]').forEach(el => {
    const key = el.dataset.session;
    el.textContent = (key === 'hk' ? '港股 ' : key === 'us' ? '美股 ' : 'A 股 ') + (m[key] || '—');
    el.classList.toggle('live', m[key] === '盘中');
  });
}
function tickClock() {
  const t = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(new Date());
  $('#clock').textContent = t;
}

/* ---------------- 指数分时图（Canvas） ---------------- */

const TREND_PAD_L = 36, TREND_PAD_R = 42;
function axisTicks(session) {
  if(session==='us')return [0,90/390,210/390,300/390,1];
  if(session==='hk')return [0,60/330,150/330,240/330,1];
  return [0,.25,.5,.75,1];
}

function drawTrend(card) {
  const st = state.cards.get(card.dataset.key);
  const canvas = card.querySelector('canvas');
  const tip = card.querySelector('.trend-tip');
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(20, Math.round(rect.width));
  const h = Math.max(20, Math.round(rect.height));
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const cfg = st && st.cfg;
  const pts = cfg && cfg.available && cfg.trends ? cfg.trends.points : [];
  if (!pts.length) {
    ctx.fillStyle = '#a3a8b1';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(cfg && !cfg.available ? '行情重试中…' : '正在加载分时数据…', w / 2, h / 2);
    tip.style.display = 'none';
    return;
  }

  const padL = TREND_PAD_L, padR = TREND_PAD_R, padT = 4, padB = 2;
  const plotW = Math.max(20, w - padL - padR);
  const priceH = (h - padT - padB) * 0.66;
  const volTop = padT + priceH + 4;
  const volH = Math.max(6, h - padB - volTop);
  const q = cfg.quote || {};
  const pre = cfg.trends.preClose || q.prevClose || pts[0].price;
  // 横轴按全天交易分钟铺展：盘中曲线只画到当前，右侧留白为剩余时段
  const totalMinutes = Math.max(pts.length, cfg.trends.minutes || pts.length);
  const xOf = i => padL + (totalMinutes <= 1 ? 0 : i / (totalMinutes - 1) * plotW);

  let dev = 0;
  for (const p of pts) {
    dev = Math.max(dev, Math.abs(p.price - pre));
    if (p.avg) dev = Math.max(dev, Math.abs(p.avg - pre));
  }
  dev = dev * 1.15 || pre * 0.005;
  const yTop = pre + dev, yBot = pre - dev;
  const yOf = v => padT + (yTop - v) / (yTop - yBot) * priceH;
  const color = direction(pts.at(-1).price-pre);

  // 水平网格 + 左价格轴 / 右涨跌幅轴（5 档，中档为昨收 0% 基准）
  ctx.lineWidth = 1;
  ctx.font = '10px "Segoe UI", sans-serif';
  for (let i = 0; i <= 4; i++) {
    const y = padT + i * priceH / 4;
    const isBase = i === 2;
    ctx.strokeStyle = isBase ? '#bcbcbc' : '#ececec';
    ctx.setLineDash(isBase ? [4, 3] : []);
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
    const pv = yTop - i * (yTop - yBot) / 4;
    const cp = (pv - pre) / pre * 100;
    ctx.fillStyle = '#a3a8b1'; ctx.textAlign = 'right';
    ctx.fillText(fmtNum(pv, 0), padL - 3, y + 3);
    ctx.textAlign = 'left';
    ctx.fillStyle = cp > 0.005 ? hexA(UP, 0.9) : cp < -0.005 ? hexA(DOWN, 0.9) : '#9a9fa8';
    ctx.fillText((cp > 0.005 ? '+' : cp < -0.005 ? '−' : '') + Math.abs(cp).toFixed(2) + '%', padL + plotW + 3, y + 3);
  }
  ctx.setLineDash([]);

  // 网格与各市场有效交易分钟对齐，午休不占横轴。
  for (let i = 0; i <= 4; i++) {
    const x = padL + axisTicks(cfg.session)[i] * plotW;
    ctx.strokeStyle = '#eee';
    ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, volTop + volH); ctx.stroke();
  }

  // 价格面积 + 价格线
  const grad = ctx.createLinearGradient(0, padT, 0, padT + priceH);
  grad.addColorStop(0, hexA(UP, 0.18));
  grad.addColorStop(.5, 'rgba(255,255,255,0)');
  grad.addColorStop(1, hexA(DOWN, 0.18));
  ctx.beginPath();
  ctx.moveTo(xOf(0), yOf(pre));
  pts.forEach((p, i) => ctx.lineTo(xOf(i), yOf(p.price)));
  ctx.lineTo(xOf(pts.length - 1), yOf(pre));
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = xOf(i), y = yOf(p.price);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  const ink=ctx.createLinearGradient(0,padT,0,padT+priceH);
  ink.addColorStop(.495,UP);
  ink.addColorStop(.5,'#777777');
  ink.addColorStop(.505,DOWN);
  ctx.strokeStyle=ink;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 均价线
  const avgCount = pts.filter(p => p.avg && p.avg > 0).length;
  if (avgCount > pts.length * 0.4) {
    ctx.beginPath();
    let started = false;
    pts.forEach((p, i) => {
      if (!p.avg || p.avg <= 0) { started = false; return; }
      const x = xOf(i), y = yOf(p.avg);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = AVG;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 独立成交量区：分隔线 + 每分钟量柱（红涨绿跌）+ 峰值刻度
  const hkAmount=cfg.session==='hk' && cfg.source.includes('腾讯');
  const barSize=p=>hkAmount ? p.amount : p.volume;
  const maxV = Math.max(1, ...pts.map(p => barSize(p) || 0));
  ctx.strokeStyle = '#ddd';
  ctx.beginPath(); ctx.moveTo(padL, volTop - 2); ctx.lineTo(padL + plotW, volTop - 2); ctx.stroke();
  const bw = Math.max(1, Math.min(4, plotW / Math.max(1, totalMinutes) * 0.7));
  pts.forEach((p, i) => {
    const bh = Math.min(volH, (barSize(p) || 0) / maxV * volH);
    const delta=p.price-(i===0?pre:pts[i-1].price);
    ctx.fillStyle = hexA(direction(delta), 0.68);
    ctx.fillRect(xOf(i) - bw / 2, volTop + volH - bh, bw, bh);
  });
  ctx.font = '9px "Segoe UI", sans-serif';
  ctx.fillStyle = '#b3b8c0';
  ctx.textAlign = 'right';
  ctx.fillText(hkAmount?money(maxV):fmtNum(maxV / 1e4, 0) + '万', padL - 3, volTop + 8);
  ctx.textAlign = 'left';
  ctx.fillText(hkAmount?money(maxV):fmtNum(maxV / 1e4, 0) + '万', padL + plotW + 3, volTop + 8);

  // 盘中实时末端点：外圈光晕 + 实心点（末端价由实时报价驱动）
  if (cfg.trends.livePoint && pts.length) {
    const x = xOf(pts.length - 1), y = yOf(pts[pts.length - 1].price);
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = hexA(color, 0.16); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke();
  }

  // 十字光标
  if (st && st.hover >= 0 && st.hover < pts.length) {
    const i = st.hover;
    const p = pts[i];
    const x = xOf(i), y = yOf(p.price);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = '#8b93a1';
    ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, volTop + volH); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = direction(p.price-pre); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    const cp = (p.price - pre) / pre * 100;
    tip.innerHTML = `<b>${esc(p.time)}${p.live ? ' · 实时' : ''}</b> 价 ${fmtNum(p.price, 2)} · ${signed(cp, 2)}%<br>${hkAmount ? '分时成交额 '+money(p.amount) : '分时量 '+(finite(p.volume)?fmtNum(p.volume / 1e4, 2)+(cfg.session==='us'?'万股':'万手'):'—')}` +
      (p.avg ? ` · 均价 ${fmtNum(p.avg, 2)}` : '');
    tip.style.display = 'block';
    tip.style.left = (x > w * 0.62 ? '6px' : Math.max(4, Math.min(w - 150, x + 8)) + 'px');
    tip.style.top = '2px';
  } else {
    tip.style.display = 'none';
  }
}

function bindCard(card) {
  state.cards.set(card.dataset.key, { cfg: null, hover: -1 });
  const canvas = card.querySelector('canvas');
  canvas.addEventListener('mousemove', e => {
    const st = state.cards.get(card.dataset.key);
    if (!st || !st.cfg || !st.cfg.available) return;
    const pts = st.cfg.trends.points;
    if (!pts.length) return;
    const r = canvas.getBoundingClientRect();
    const plotW = r.width - TREND_PAD_L - TREND_PAD_R;
    const total = Math.max(pts.length, (st.cfg.trends && st.cfg.trends.minutes) || pts.length);
    const i = Math.round(((e.clientX - r.left) - TREND_PAD_L) / plotW * (total - 1));
    st.hover = Math.max(0, Math.min(pts.length - 1, i));
    drawTrend(card);
  });
  canvas.addEventListener('mouseleave', () => {
    const st = state.cards.get(card.dataset.key);
    if (st) st.hover = -1;
    drawTrend(card);
  });
  new ResizeObserver(() => drawTrend(card)).observe(canvas);
}

function renderIndexCard(cfg) {
  const card = $(`.idx-card[data-key="${cfg.key}"]`);
  if (!card) return;
  const old = state.cards.get(cfg.key);
  state.cards.set(cfg.key, { cfg, hover: old ? old.hover : -1 });
  card.classList.toggle('is-error', !cfg.available);
  card.classList.toggle('is-live', !!(cfg.available && cfg.trends && cfg.trends.isLive));
  if (cfg.available) {
    const q = cfg.quote, t = cfg.trends;
    card.querySelector('.idx-price').textContent = fmtNum(q.last, 2);
    const chg = card.querySelector('.idx-chg');
    chg.innerHTML = `<span>${signed(q.change, 2)}</span><span>${pct(q.changePct)}</span>`;
    card.querySelector('.idx-price').className='idx-price '+cls(q.changePct);
    chg.className = 'idx-chg ' + cls(q.changePct);
    const first = cfg.session==='us' ? '昨收 '+fmtNum(q.prevClose,2) : '成交额 '+money(q.amount);
    card.querySelector('.idx-extra').textContent = (cfg.warning?cfg.warning+' · ':'')+
      first+(cfg.session==='hk'?'港元':'')+' · 最高 '+fmtNum(q.high,2)+' · 最低 '+fmtNum(q.low,2);
    card.querySelector('.idx-time').title = cfg.source+' · '+q.quoteTime;
    card.classList.toggle('is-stale',!!cfg.warning);
    card.querySelector('.idx-time').textContent =
      (t.date || '—') + ' · ' + (q.quoteTime || '—').slice(11, 19) + (cfg.stale && cfg.warning==='上次行情'?' · 缓存':t.isLive?' · 实时':'');
    card.querySelector('.idx-axis').innerHTML = cfg.axis.map((x,i) => `<span style="left:${axisTicks(cfg.session)[i]*100}%">${esc(x)}</span>`).join('');
  } else {
    card.querySelector('.idx-price').className='idx-price';
    card.querySelector('.idx-chg').className='idx-chg';
    card.querySelector('.idx-price').textContent = '—';
    card.querySelector('.idx-chg').textContent = '数据源暂不可用';
    card.querySelector('.idx-extra').textContent = cfg.error || '';
    card.querySelector('.idx-time').textContent = '正在重试';
  }
  drawTrend(card);
}

const asiaCards = $('.indices');
const usCards = asiaCards.cloneNode(true);
usCards.setAttribute('aria-label','美股三大指数 · 纽约时间');
asiaCards.setAttribute('aria-label','A 股与港股指数');
const usLabels=[['spx','标普 500','SPX'],['ixic','纳斯达克综合','IXIC'],['dji','道琼斯工业','DJI']];
usCards.querySelectorAll('.idx-card').forEach((card,i)=>{
  const [key,name,code]=usLabels[i];
  card.dataset.key=key;
  card.querySelector('.idx-name').textContent=name;
  card.querySelector('.idx-code').textContent=code;
  card.querySelector('.session').dataset.session='us';
  card.querySelector('.session').textContent='美股 —';
  card.querySelector('.idx-extra').textContent='昨收 —';
  card.querySelector('.idx-axis').replaceChildren();
});
asiaCards.after(usCards);

// 沪港与沪深视图复用上证、创业板卡片，恒生和深成指保留各自的图表和缓存。
const hkCard = $('.idx-card[data-key="hsi"]');
const szCard = $('.idx-card[data-key="sh"]').cloneNode(true);
szCard.dataset.key='sz';
szCard.querySelector('.idx-name').textContent='深证成指';
szCard.querySelector('.idx-code').textContent='399001.SZ';
hkCard.after(szCard);

let indexMarket, indexRequest=0, retryTimer, failures=0;
function switchIndices() {
  const next=location.hash==='#us'?'us':location.hash==='#ashare'?'ashare':'asia';
  if (indexMarket===next) return;
  indexMarket=next;
  asiaCards.hidden=next==='us';
  usCards.hidden=next!=='us';
  hkCard.hidden=next==='ashare';
  szCard.hidden=next!=='ashare';
  asiaCards.setAttribute('aria-label',next==='ashare'?'A股三大指数':'A 股与港股指数');
  const hash=next==='asia'?'#indices':'#'+next;
  for(const a of $$('.index-switch a')) a.setAttribute('aria-current',String(a.hash===hash));
  $('#index-note').textContent='正在更新行情…';
  failures=0;
  refreshPhase=null;
  loadIndices();
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  const delay=[2,5,15,30][Math.min(failures++,3)];
  retryTimer=setTimeout(()=>{
    if(!document.hidden && !refreshBusy.indices) loadIndices();
  },delay*1000);
}

function lastCard(key, error) {
  const old=state.cards.get(key)?.cfg;
  if(!old?.available) return {key,available:false,error};
  const points=old.trends.points.map(p=>p.live?{...p,live:false}:p);
  return {...old,stale:true,warning:'上次行情',trends:{...old.trends,points,isLive:false,livePoint:null}};
}

async function loadIndices(force=false) {
  const id=++indexRequest;
  clearTimeout(retryTimer);
  const market=indexMarket;
  const cards=Array.from((market==='us'?usCards:asiaCards).children).filter(card=>!card.hidden);
  if(!force && cards.some(card=>!state.cards.get(card.dataset.key)?.cfg?.available)) {
    // 本地快照只填空位，不能覆盖已经返回的网络结果。
    api('/api/indices?market='+market+'&cached=1').then(d=>{
      if(id!==indexRequest)return;
      for(const x of d.indices)if(x.available && !state.cards.get(x.key)?.cfg?.available)renderIndexCard(x);
    }).catch(()=>{});
  }
  try {
    const d=await api('/api/indices?market='+market+(force?'&force=1':''));
    if(id!==indexRequest) return {ok:!d.upstreamError,error:d.upstreamError||''};
    state.indices=d;
    renderMarket(d.market);
    applyRefreshSchedule(d.market);
    const note=$('#index-note');
    const zone=market==='us'?'纽约时间 · 行情可能延迟':'北京时间';
    note.textContent=zone+' · '+d.source+' · '+refreshLabel(d.market,'indices')+'刷新一次'+
      (d.upstreamError?' · '+d.upstreamError+'，自动重试中':'');
    note.title=note.textContent;
    for(const cfg of d.indices) renderIndexCard(cfg.available ? cfg : lastCard(cfg.key,cfg.error));
    if(d.upstreamError) scheduleRetry();
    else failures=0;
    return {ok:!d.upstreamError,error:d.upstreamError||''};
  } catch (e) {
    if(id===indexRequest){
      $('#index-note').textContent='行情连接中断，自动重试中 · '+e.message;
      for(const card of cards) renderIndexCard(lastCard(card.dataset.key,e.message));
      if(refreshPhase===null) applyRefreshSchedule(null);
      scheduleRetry();
    }
    return {ok:false,error:e.message};
  }
}

/* ---------------- 板块排序榜 ---------------- */

function sectorImpact({score, amount}) {
  // score 已将涨跌幅从百分数转为小数，与成交额均以元计。
  if (!Number.isFinite(score) || !Number.isFinite(amount) || amount <= 0) return null;
  const ratio = score / amount;
  return Number.isFinite(ratio) ? ratio : null;
}

// 固定长度的有序榜单。同分沿用数据源的先后顺序。
function topRanks(items,key,sign,limit,positiveOnly=false) {
  const top=[];
  for(const item of items) {
    const value=item[key];
    if(!Number.isFinite(value)||(positiveOnly&&value*sign<=0))continue;
    if(top.length===limit && (value-top[limit-1][key])*sign<=0)continue;
    let i=top.length;
    while(i>0 && (value-top[i-1][key])*sign>0)i--;
    top.splice(i,0,item);
    if(top.length>limit)top.pop();
  }
  return top;
}

function renderRanks() {
  const list = $('#rank-list');
  const d = state.sectors;
  if (!d || !Array.isArray(d.items)) {
    list.innerHTML = '<div class="rank-empty">正在取数…</div>';
    return;
  }
  const top = topRanks(d.items,'score',state.order==='up'?1:-1,state.limit);
  $('#rank-rule').textContent = state.order === 'up'
    ? '排序：涨跌幅 × 流通总市值，取数值最大的 10 个板块；最大的在最上、最小的在最下'
    : '排序：涨跌幅 × 流通总市值，取数值最小的 10 个板块（跌幅最大）；最小的在最上';

  if (!top.length) {
    list.innerHTML = '<div class="rank-empty">当前数据源无可用板块数据</div>';
    return;
  }
  const maxFlow = Math.max(1, ...top.map(x => Math.abs(x.mainNet || 0)));
  state.rowItems.clear();
  list.innerHTML = top.map((x, i) => {
    const rowKey=x.market+':'+x.code;
    state.rowItems.set(rowKey, x);
    const flowRed = (x.mainNet || 0) >= 0;
    const width = x.mainNet ? Math.max(2, Math.abs(x.mainNet) / maxFlow * 100) : 0;
    const scoreCls = cls(x.score);
    const impact = sectorImpact(x);
    return `<div class="rank-row ${x.score >= 0 ? 'row-up' : 'row-down'}" data-code="${esc(rowKey)}">
      <span class="rank-no ${x.score >= 0 ? 'red' : 'blue'}">${i + 1}</span>
      <span class="rk-name"><b>${esc(x.name)}</b><small>${esc(x.code)}</small></span>
      <span class="rk-chg ${cls(x.changePct)}">${pct(x.changePct)}</span>
      <span class="rk-cap">${money(x.floatCap)}</span>
      <span class="rk-score ${scoreCls}">${yi(x.score, true)}<small>亿元</small></span>
      <span class="rk-impact ${cls(impact)}">${signed(impact, 3)}</span>
      <span class="rk-line"><span class="line-track"><span class="line ${flowRed ? 'red' : 'blue'}" style="width:${width.toFixed(2)}%"></span></span></span>
      <span class="rk-flow ${cls(x.mainNet)}">${finite(x.mainNet)?yi(x.mainNet,true)+'亿':'—'}</span>
    </div>`;
  }).join('');
}

/* 底部环图：数据来自全市场资金流前十 / 后十，与中部榜单完全解耦 */
const DONUT_R = 42, DONUT_W = 16, DONUT_C = 2 * Math.PI * DONUT_R;

// 内径 r-w/2 = 34 保持不变，外径由 50 扩到 56；弧长按半径比例缩放以维持扇区角度
function animateDonutSeg(seg, expand) {
  if (!seg || typeof seg.getAttribute !== 'function') return;
  if (seg._raf) cancelAnimationFrame(seg._raf);
  const fromR = Number(seg.getAttribute('r')) || DONUT_R;
  const fromW = Number(seg.getAttribute('stroke-width')) || DONUT_W;
  const toR = expand ? 45 : DONUT_R;
  const toW = expand ? 22 : DONUT_W;
  const len = Number(seg.dataset.len) || 0;
  const acc = Number(seg.dataset.acc) || 0;
  const t0 = performance.now(), dur = 180;
  const step = now => {
    const t = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - t, 3);
    const r = fromR + (toR - fromR) * e;
    const w = fromW + (toW - fromW) * e;
    const k = r / DONUT_R;
    seg.setAttribute('r', r.toFixed(2));
    seg.setAttribute('stroke-width', w.toFixed(2));
    seg.setAttribute('stroke-dasharray', Math.max(0, len * k - 1.5).toFixed(2) + ' ' + (DONUT_C * k).toFixed(2));
    seg.setAttribute('stroke-dashoffset', (-acc * k).toFixed(2));
    seg._raf = t < 1 ? requestAnimationFrame(step) : 0;
  };
  seg._raf = requestAnimationFrame(step);
}

function drawDonut(el, segments, palette, pop) {
  if (!el) return;
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (!total || !segments.length) {
    el.innerHTML = '<div class="donut-empty">无数据</div>';
    if (pop) pop.className = 'donut-pop';
    return;
  }
  const cx = 56, cy = 56;
  let acc = 0;
  let html = '<svg viewBox="0 0 112 112" width="112" height="112" aria-hidden="true">';
  html += `<circle cx="${cx}" cy="${cy}" r="${DONUT_R}" fill="none" stroke="#eee" stroke-width="${DONUT_W}" pointer-events="none"/>`;
  segments.slice(0, 10).forEach((s, i) => {
    const len = Math.max(0, s.value) / total * DONUT_C;
    html += `<circle class="donut-seg" cx="${cx}" cy="${cy}" r="${DONUT_R}" fill="none" ` +
      `stroke="${palette[i % palette.length]}" stroke-width="${DONUT_W}" ` +
      `stroke-dasharray="${Math.max(0, len - 1.5).toFixed(2)} ${DONUT_C.toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}" ` +
      `data-name="${esc(s.name)}" data-value="${yi(s.value, false)}" data-len="${len.toFixed(3)}" data-acc="${acc.toFixed(3)}" ` +
      `transform="rotate(-90 ${cx} ${cy})"></circle>`;
    acc += len;
  });
  html += `<circle cx="${cx}" cy="${cy}" r="3" fill="#666" pointer-events="none"/></svg>`;
  el.innerHTML = html;
  el._active = null;

  // 事件只绑定一次，避免每次重绘累积监听
  if (el._donutBound) return;
  el._donutBound = true;
  const center = el.parentNode && el.parentNode.querySelector ? el.parentNode.querySelector('.donut-center') : null;
  const hidePop = () => {
    if (el._active) { animateDonutSeg(el._active, false); el._active = null; }
    if (pop) pop.className = 'donut-pop';
    if (center) center.style.opacity = '';
  };
  el.addEventListener('mouseover', e => {
    const seg = e.target && e.target.closest ? e.target.closest('.donut-seg') : null;
    if (!seg) return;
    if (el._active && el._active !== seg) animateDonutSeg(el._active, false);
    el._active = seg;
    animateDonutSeg(seg, true);
    if (pop) {
      const isIn = pop.dataset.kind === 'in';
      pop.innerHTML = `<b>${esc(seg.dataset.name)}</b><span class="pop-amt ${isIn ? 'up' : 'blue'}">` +
        `${isIn ? '+' : '−'}${esc(seg.dataset.value)} 亿</span>`;
      pop.className = 'donut-pop show';
    }
    if (center) center.style.opacity = '0';
  });
  el.addEventListener('mouseout', e => {
    const seg = e.target && e.target.closest ? e.target.closest('.donut-seg') : null;
    if (!seg) return;
    const to = e.relatedTarget;
    if (to && typeof to.closest === 'function' && to.closest('.donut-seg')) return;
    hidePop();
  });
  el.addEventListener('mouseleave', hidePop);
}

// 汇总数据只看全市场资金流：净流入前十 / 净流出前十，与中部榜单（按涨跌幅×流通市值排序）无关
function renderSummary(d) {
  const notes = (d && d.notes) || { flow: '', overlap: '', score: '' };
  const items = (d && Array.isArray(d.items)) ? d.items.filter(x => Number.isFinite(x.mainNet)) : [];
  const inflow = topRanks(items,'mainNet',1,10,true);
  const outflow = topRanks(items,'mainNet',-1,10,true);
  const inSum = inflow.reduce((s, x) => s + x.mainNet, 0);
  const outSum = outflow.reduce((s, x) => s + Math.abs(x.mainNet), 0);
  const net = inSum - outSum;

  drawDonut($('#donut-in'), inflow.map(x => ({ name: x.name, value: x.mainNet })), REDS, $('#donut-in-pop'));
  drawDonut($('#donut-out'), outflow.map(x => ({ name: x.name, value: Math.abs(x.mainNet) })), GREENS, $('#donut-out-pop'));
  if(!items.length){
    for(const side of ['in','out']){
      $('#donut-'+side+'-center').textContent='—';
      $('#sum-'+side+'-value').textContent='—';
      $('#sum-'+side+'-sub').textContent='主力净额缺失';
    }
    $('#sum-center').textContent='缺少有效主力净额，暂不统计资金流向';
    return;
  }
  $('#donut-in-center').textContent = '流入前十';
  $('#donut-out-center').textContent = '流出前十';
  $('#sum-in-value').textContent = yi(inSum, true) + ' 亿';
  $('#sum-out-value').textContent = '−' + fmtNum(outSum / 1e8, 2) + ' 亿';
  $('#sum-in-sub').textContent = `本次统计 ${items.length} 个板块 · 净流入前 ${inflow.length} 位，扇区为净流入占比`;
  $('#sum-out-sub').textContent = `本次统计 ${items.length} 个板块 · 净流出前 ${outflow.length} 位，扇区为净流出占比`;

  const centerHtml =
    `<div class="center-line center-timestamp">数据时点 <b class="meta-time">${esc(d && d.dataTime ? d.dataTime : '—')}</b>（北京时间）· ${esc(d && d.market ? d.market.aShare : '最近交易日')} · 来源 ${esc(d && d.source ? d.source : '—')}</div>` +
    `<div class="center-big">今日盘口净额（前十对前十） <b class="${cls(net)}">${yi(net, true)} 亿</b></div>` +
    `<div class="center-line">流入前十合计 <b class="up">+${fmtNum(inSum / 1e8, 2)} 亿</b> · 流出前十合计 <b class="blue">−${fmtNum(outSum / 1e8, 2)} 亿</b></div>` +
    `<div class="center-line">${esc(notes.flow)}</div>` +
    `<div class="center-line muted">${esc(notes.overlap)}</div>`;
  $('#sum-center').innerHTML = centerHtml;
  $('#sum-center').title = centerHtml.replace(/<[^>]+>/g, '');
}

function resetSummary(message) {
  for (const side of ['in','out']) {
    $('#donut-' + side).replaceChildren();
    $('#donut-' + side + '-center').textContent = '—';
    $('#donut-' + side + '-pop').classList.remove('show');
    $('#sum-' + side + '-value').textContent = '—';
    $('#sum-' + side + '-sub').textContent = '';
  }
  $('#sum-center').textContent = message;
  $('#sector-meta').textContent = message;
  $('#sector-meta').title = '';
  $('#footnote').textContent = '';
  $('#footnote').title = '';
}
let sectorRequest = 0;
async function loadSectors(force) {
  const request = ++sectorRequest;
  try {
    const d = await api('/api/sectors?type=' + state.type + (force ? '&force=1' : ''));
    if (request !== sectorRequest) return {ok:true};
    state.sectors = d;
    renderMarket(d.market);
    applyRefreshSchedule(d.market);
    // 分段渲染：时间与各段整体不换行，但段与段之间允许折行，避免时间戳被省略号截断
    const metaSegs = [
      `${d.limited ? '公开目录' : d.complete ? '全市场' : '部分数据'} <b class="meta-num">${esc(String(d.count))}</b> 个${esc(d.label)}（返回 ${d.returned} / 有效 ${d.validCount} / 合并 ${d.mergedCount} / 缺净额 ${d.missingNet}）`,
      `数据时点 <b class="meta-time">${esc(d.dataTime || '—')}</b>`
    ];
    if (!d.complete) metaSegs.push(`目录返回 ${esc(String(d.returned))}/${esc(String(d.rawTotal))}`);
    if (d.upstreamError) metaSegs.push(`上游异常，展示缓存：${esc(d.upstreamError)}`);
    metaSegs.push(`自动刷新 ${esc(refreshLabel(d.market, 'sectors'))}`);
    $('#sector-meta').innerHTML = metaSegs
      .map((x, i) => `<span class="meta-seg">${i ? '<i class="meta-dot">·</i> ' : ''}${x}</span>`)
      .join('');
    $('#sector-meta').title = metaSegs.map(x => x.replace(/<[^>]+>/g, '')).join(' · ');
    const footHtml =
      `数据来源：${esc(d.source)} / ${esc(state.indices ? state.indices.source : '东方财富行情接口')}；数据时点 <b class="meta-time">${esc(d.dataTime || '—')}</b>（北京时间，${esc(d.market ? d.market.aShare : '')}）；口径说明见中部与底部。` +
      `<b>免责声明</b>：以上内容基于公开数据和量化分析，仅供参考，不构成投资建议。市场有风险，投资需谨慎。任何投资决策应结合个人风险承受能力、资金状况和投资目标独立判断，必要时咨询持牌专业机构。过往表现不预示未来收益。`;
    $('#footnote').innerHTML = footHtml;
    $('#footnote').title = footHtml.replace(/<[^>]+>/g, '');
    renderRanks();
    renderSummary(d);
    return { ok: !d.upstreamError, error: d.upstreamError || '' };
  } catch (e) {
    if (request !== sectorRequest) return {ok:true};
    if (state.sectors) {
      $('#sector-meta').textContent = '刷新失败 · 保留上次数据 ' + state.sectors.dataTime;
      return {ok:false, error:e.message};
    }
    resetSummary('板块数据暂不可用');
    if (e.message === 'fetch failed') e.message = '无法连接板块数据源，请稍后刷新';
    $('#rank-list').innerHTML = `<div class="rank-empty">数据源暂不可用：${esc(e.message)}<br>页面不展示任何模拟或编造数据。</div>`;
    $('#footnote').textContent = '数据源暂不可用，页面不展示模拟数据。';
    if (refreshPhase === null) applyRefreshSchedule(null);
    return { ok: false, error: e.message };
  }
}

/* ---------------- 悬浮明细 ---------------- */

const tooltip = $('#tooltip');
function positionTooltip(e) {
  const w = tooltip.offsetWidth || 288;
  const h = tooltip.offsetHeight || 220;
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - 14;
  if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - h - 8);
  tooltip.style.left = Math.max(4, x) + 'px';
  tooltip.style.top = Math.max(4, y) + 'px';
}

function bindRankEvents() {
  const list = $('#rank-list');
  list.addEventListener('mouseover', e => {
    const row = e.target.closest('.rank-row');
    if (!row) return;
    const x = state.rowItems.get(row.dataset.code);
    if (!x) return;
    tooltip.innerHTML =
      `<div class="tt-title">${esc(x.name)}<small>${esc(x.code)}</small></div>` +
      `<div class="tt-grid">` +
      `<span>涨跌幅</span><b class="${cls(x.changePct)}">${pct(x.changePct)}</b>` +
      `<span>流通总市值</span><b>${money(x.floatCap)}</b>` +
      `<span>总市值</span><b>${money(x.marketCap)}</b>` +
      `<span>排序指标</span><b class="${cls(x.score)}">${yi(x.score, true)} 亿</b>` +
      `<span>冲击度（排序指标 ÷ 成交额）</span><b class="${cls(sectorImpact(x))}">${signed(sectorImpact(x), 3)}</b>` +
      `<span>主力净额</span><b class="${cls(x.mainNet)}">${finite(x.mainNet)?yi(x.mainNet,true)+' 亿':'—'}</b>` +
      `<span>主力净占比</span><b class="${cls(x.mainPct)}">${pct(x.mainPct)}</b>` +
      `<span>超大单净额</span><b class="${cls(x.superNet)}">${yi(x.superNet, true)} 亿</b>` +
      `<span>大单净额</span><b class="${cls(x.bigNet)}">${yi(x.bigNet, true)} 亿</b>` +
      `<span>中单净额</span><b class="${cls(x.midNet)}">${yi(x.midNet, true)} 亿</b>` +
      `<span>小单净额</span><b class="${cls(x.smallNet)}">${yi(x.smallNet, true)} 亿</b>` +
      `<span>成交额</span><b>${money(x.amount)}</b>` +
      `<span>换手率</span><b>${pct(x.turnoverRate)}</b>` +
      `</div>` +
      `<div class="tt-foot">数据时点 ${esc(state.sectors ? state.sectors.dataTime : '—')} · 东方财富板块资金流接口</div>`;
    tooltip.style.display = 'block';
    positionTooltip(e);
  });
  list.addEventListener('mousemove', positionTooltip);
  list.addEventListener('mouseout', e => {
    const to = e.relatedTarget;
    if (!to || typeof to.closest !== 'function' || !to.closest('.rank-row')) tooltip.style.display = 'none';
  });
}

/* ---------------- 自动刷新调度 + 手动刷新状态提示 ---------------- */

const REFRESH_CFG = {
  live:   { indices: 1000,   sectors: 5000 },   // 盘中：指数 1s / 板块 5s
  closed: { indices: 120000, sectors: 120000 }  // 休盘：一律 120s
};
const refreshTimers = { indices: null, sectors: null };
const refreshBusy = { indices: false, sectors: false };
let refreshPhase = null;

function indexInterval(m) {
  if(indexMarket==='us') return m?.us==='盘中' ? 10000 : 120000;
  const live=indexMarket==='ashare'?m?.aShare==='盘中':m?.trading;
  return live ? REFRESH_CFG.live.indices : REFRESH_CFG.closed.indices;
}
function phaseKey(m) {
  return indexInterval(m)+'/'+(m?.aShare==='盘中'?'live':'closed');
}
function refreshLabel(market, kind) {
  const phase = market?.aShare==='盘中' ? 'live' : 'closed';
  const ms = kind==='indices' ? indexInterval(market) : REFRESH_CFG[phase][kind];
  return ms >= 1000 ? (ms / 1000) + ' 秒' : ms + ' 毫秒';
}

function applyRefreshSchedule(market) {
  const phase = market?.aShare==='盘中' ? 'live' : 'closed';
  if (phaseKey(market) === refreshPhase) return;   // 状态没变就不重建定时器
  refreshPhase = phaseKey(market);
  const cfg = REFRESH_CFG[phase];
  clearInterval(refreshTimers.indices);
  clearInterval(refreshTimers.sectors);
  refreshTimers.indices = setInterval(() => {
    if (document.hidden || refreshBusy.indices || $('#refresh').disabled) return;
    refreshBusy.indices = true;
    loadIndices().finally(() => { refreshBusy.indices = false; });
  }, indexInterval(market));
  refreshTimers.sectors = setInterval(() => {
    if (document.hidden || refreshBusy.sectors) return;
    refreshBusy.sectors = true;
    loadSectors().finally(() => { refreshBusy.sectors = false; });
  }, cfg.sectors);
}

// /api/health 不请求上游，用它轻量检测盘中/休盘切换，避免 120s 定时器拖到开盘后才生效
async function syncPhase() {
  try {
    const h = await api('/api/health');
    renderMarket(h.market);
    if (phaseKey(h.market) === refreshPhase) return;
    applyRefreshSchedule(h.market);
    if (!document.hidden) { loadIndices(); loadSectors(); }
  } catch { /* 健康检查失败时保持当前调度 */ }
}

const refreshToast = $('#refresh-toast');
let refreshToastTimer = null;
function showRefreshToast(ok, reason) {
  clearTimeout(refreshToastTimer);
  const text = ok ? '刷新成功' : '刷新失败：' + (reason || '数据源暂不可用');
  refreshToast.textContent = text;
  refreshToast.title = text;   // 原因较长时鼠标悬停可看全文
  refreshToast.className = 'refresh-toast show ' + (ok ? 'ok' : 'fail');
  refreshToastTimer = setTimeout(() => {
    refreshToast.className = 'refresh-toast';
    refreshToast.textContent = '';
  }, 1500);
}

/* ---------------- 交互与启动 ---------------- */

function bindControls() {
  $('#order-switch').addEventListener('click', e => {
    const btn = e.target.closest('button[data-order]');
    if (!btn) return;
    state.order = btn.dataset.order;
    $$('#order-switch button').forEach(b => b.classList.toggle('on', b === btn));
    renderRanks();
  });
  $('#tabs').addEventListener('click', e => {
    const btn = e.target.closest('button[data-type]');
    if (!btn || btn.dataset.type === state.type) return;
    state.type = btn.dataset.type;
    $$('#tabs button').forEach(b => b.classList.toggle('on', b === btn));
    state.sectors = null;
    resetSummary('正在加载板块数据…');
    $('#rank-list').innerHTML = '<div class="rank-empty">正在取数…</div>';
    loadSectors();
  });
  $('#refresh').addEventListener('click', async () => {
    const btn = $('#refresh');
    btn.disabled = true;
    try {
      // force=1 绕过后端缓存；两路都成功才算成功，任一失败显示具体原因
      const rs = await Promise.all([loadIndices(true), loadSectors(true)]);
      const errors = rs.filter(r => !r || !r.ok).map(r => (r && r.error) || '数据源暂不可用');
      if (errors.length) showRefreshToast(false, Array.from(new Set(errors)).join('；'));
      else showRefreshToast(true);
    } finally {
      btn.disabled = false;
    }
  });
}

$$('.idx-card').forEach(bindCard);
bindRankEvents();
bindControls();
tickClock();
setInterval(tickClock, 1000);
switchIndices();
window.addEventListener('hashchange',switchIndices);
loadSectors();
api('/api/health').then(h => renderMarket(h.market)).catch(() => {});
setInterval(syncPhase, 10000);   // 每 10s 轻量检测交易状态切换
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // 标签页恢复可见时立即补刷一次，不等下一个定时器
  if (!refreshBusy.indices) {
    refreshBusy.indices = true;
    loadIndices().finally(() => { refreshBusy.indices = false; });
  }
  if (!refreshBusy.sectors) {
    refreshBusy.sectors = true;
    loadSectors().finally(() => { refreshBusy.sectors = false; });
  }
});
