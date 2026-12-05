const $ = id => document.getElementById(id);

const money = n =>
  n >= 1e12 ? '$' + (n / 1e12).toFixed(2) + 'T' :
  n >= 1e9  ? '$' + (n / 1e9).toFixed(2) + 'B' :
  n >= 1e6  ? '$' + (n / 1e6).toFixed(2) + 'M' :
  '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

const pct = n => (n >= 0 ? '+' : '') + Number(n).toFixed(2) + '%';

const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[m]));

const SOL_CA_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw Error(res.status);
  return res.json();
}

let tokens = [];
let customToken = null;
let filter = 'all';
let searchTerm = '';

/* 1. MERCADO GLOBAL + 4 ACTIVOS PRINCIPALES (BTC, ETH, SOL, NEAR) */
async function market() {
  try {
    const [globalRes, coins] = await Promise.all([
      get('https://api.coingecko.com/api/v3/global'),
      get('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana,near&price_change_percentage=24h')
    ]);

    const g = globalRes.data;
    $('cap').textContent = money(g.total_market_cap.usd);
    $('vol').textContent = money(g.total_volume.usd);
    $('dom').textContent = g.market_cap_percentage.btc.toFixed(1) + '%';
    $('usdtDom').textContent = g.market_cap_percentage.usdt
      ? g.market_cap_percentage.usdt.toFixed(2) + '%'
      : '—';

    const change24h = g.market_cap_change_percentage_24h_usd;
    $('capChange').textContent = 'Cambio global 24 h ' + pct(change24h);
    $('capChange').className = change24h >= 0 ? 'up' : 'down';

    $('assets').innerHTML = coins.map(c => `
      <article class="asset">
        <div class="top">
          <div class="symbol">${esc(c.symbol.toUpperCase())}</div>
          <div>
            <b>${esc(c.name)}</b><br>
            <small>${esc(c.symbol.toUpperCase())} · Rank #${c.market_cap_rank}</small>
          </div>
        </div>
        <div class="price">
          $${Number(c.current_price).toLocaleString('en-US', { maximumFractionDigits: 5 })}
          <small class="${c.price_change_percentage_24h >= 0 ? 'up' : 'down'}">
            ${pct(c.price_change_percentage_24h)}
          </small>
        </div>
        <div class="foot">
          <span>Cap. ${money(c.market_cap)}</span>
          <span>Vol. ${money(c.total_volume)}</span>
        </div>
      </article>
    `).join('');

    $('signals').innerHTML = coins.map(c => {
      const p = c.price_change_percentage_24h;
      const label = p > 2 ? 'Momentum positivo' : p < -2 ? 'Presión vendedora' : 'Momentum neutral';
      return `
        <div class="signal">
          <span>${esc(c.symbol.toUpperCase())} · Momentum 24 h</span>
          <b class="${p >= 0 ? 'up' : 'down'}">${label} (${pct(p)})</b>
        </div>
      `;
    }).join('');

    $('updated').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-MX');
    $('connection').textContent = 'CoinGecko conectado';
  } catch (e) {
    $('connection').textContent = 'Mercado sin conexión';
    $('assets').textContent = 'No se pudieron cargar cotizaciones. Reintenta.';
  }
}

/* 2. ÍNDICE DE MIEDO Y CODICIA */
async function fear() {
  try {
    const j = await get('https://api.alternative.me/fng/?limit=1');
    const x = j.data[0];
    const v = +x.value;

    $('fear').textContent = v;
    $('fearText').textContent = x.value_classification;
    $('fearDate').textContent = 'Alternative.me · ' + new Date(+x.timestamp * 1000).toLocaleDateString('es-MX');

    const color = v < 25 ? '#ff526d' : v < 45 ? '#ffb84d' : v < 55 ? '#9db3b6' : '#a7ff16';
    $('gauge').style.background = `conic-gradient(${color} ${v * 3.6}deg, #17333a ${v * 3.6}deg 360deg)`;
  } catch (e) {
    $('fearText').textContent = 'Sin conexión';
  }
}

/* 3. RADAR DE SOLANA + CONSULTA DIRECTA POR CONTRATO (CA) */
async function radar() {
  try {
    const [profiles, boosts] = await Promise.all([
      get('https://api.dexscreener.com/token-profiles/latest/v1'),
      get('https://api.dexscreener.com/token-boosts/latest/v1')
    ]);

    const all = [
      ...boosts.map(x => ({ ...x, boost: true })),
      ...profiles.map(x => ({ ...x, boost: false }))
    ];

    const unique = [
      ...new Map(
        all
          .filter(x => x.chainId === 'solana' && x.tokenAddress)
          .map(x => [x.tokenAddress, x])
      ).values()
    ].slice(0, 18);

    tokens = await Promise.all(unique.map(async x => {
      try {
        const pairs = await get(`https://api.dexscreener.com/token-pairs/v1/solana/${x.tokenAddress}`);
        const bestPair = (pairs || []).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
        return { ...x, pair: bestPair };
      } catch {
        return x;
      }
    }));

    draw();
    if (!customToken) {
      $('radarStatus').textContent = tokens.length + ' perfiles Solana · DEX Screener';
    }
  } catch (e) {
    $('radarStatus').textContent = 'Radar no disponible temporalmente';
    $('rows').innerHTML = '<tr><td colspan="6">No se pudo conectar con DEX Screener.</td></tr>';
  }
}

async function lookupContract(ca) {
  if (tokens.some(t => t.tokenAddress === ca)) {
    customToken = null;
    draw();
    return;
  }

  $('radarStatus').textContent = 'Consultando contrato en Solana…';
  try {
    const pairs = await get(`https://api.dexscreener.com/token-pairs/v1/solana/${ca}`);
    const bestPair = (pairs || []).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];

    if (bestPair) {
      customToken = { tokenAddress: ca, boost: false, custom: true, pair: bestPair };
      $('radarStatus').textContent = 'Contrato encontrado en DEX Screener';
    } else {
      customToken = null;
      $('radarStatus').textContent = 'Sin pares activos para ese contrato';
    }
  } catch {
    customToken = null;
    $('radarStatus').textContent = 'No se pudo consultar el contrato';
  }
  draw();
}

function draw() {
  const q = searchTerm.trim();
  const qLower = q.toLowerCase();
  const isCaQuery = SOL_CA_RE.test(q);

  const pool = customToken ? [customToken, ...tokens] : tokens;

  const arr = pool.filter(x => {
    const p = x.pair || {};
    const name = (p.baseToken?.name || x.description || '').toLowerCase();
    const sym = (p.baseToken?.symbol || '').toLowerCase();
    const ca = x.tokenAddress || '';

    if (isCaQuery) return ca === q;

    const passTab = filter === 'all' || (filter === 'boost' ? x.boost : !x.boost);
    if (!passTab) return false;

    if (!qLower) return true;
    return name.includes(qLower) || sym.includes(qLower) || ca.toLowerCase().includes(qLower);
  });

  $('rows').innerHTML = arr.map(x => {
    const p = x.pair || {};
    const c = p.priceChange?.h24 || 0;
    const h = p.pairCreatedAt ? (Date.now() - p.pairCreatedAt) / 36e5 : 0;
    const age = h ? (h < 24 ? Math.max(1, Math.floor(h)) + ' h' : Math.floor(h / 24) + ' d') : '—';
    const ca = x.tokenAddress || '';
    const shortCa = ca ? `${ca.slice(0, 4)}…${ca.slice(-4)}` : '—';
    const tag = x.custom ? 'Consulta CA' : x.boost ? 'Impulsado' : 'Perfil reciente';
    const rawName = p.baseToken?.name || x.description?.slice(0, 22) || 'Token Solana';
    const rawSym = p.baseToken?.symbol || 'SOL';
    const safeUrl = p.url || x.url || 'https://dexscreener.com/solana';

    return `
      <tr>
        <td>
          <div class="token token-copy" data-ca="${esc(ca)}" title="Clic para copiar contrato: ${esc(ca)}">
            <span>◈</span>
            <div>
              <b>${esc(rawName)}</b>
              <small>${esc(rawSym)} · ${tag} · <span class="ca-tag">${esc(shortCa)}</span></small>
            </div>
          </div>
        </td>
        <td>${p.liquidity?.usd ? money(p.liquidity.usd) : 'N/D'}</td>
        <td>${p.volume?.h24 ? money(p.volume.h24) : 'N/D'}</td>
        <td class="${c >= 0 ? 'up' : 'down'}">${p.priceChange ? pct(c) : 'N/D'}</td>
        <td>${age}</td>
        <td><a target="_blank" rel="noopener noreferrer" href="${esc(safeUrl)}">Ver token ↗</a></td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="6">Sin resultados para este filtro o búsqueda.</td></tr>';
}

/* EVENTOS DE FILTRO, BÚSQUEDA Y COPIADO DE CONTRATO */
document.querySelectorAll('[data-filter]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('[data-filter]').forEach(x => x.classList.remove('active'));
    btn.classList.add('active');
    filter = btn.dataset.filter;
    draw();
  };
});

let searchTimer;
$('radarSearch').addEventListener('input', e => {
  searchTerm = e.target.value;
  clearTimeout(searchTimer);
  const q = searchTerm.trim();

  if (!q) {
    customToken = null;
    $('radarStatus').textContent = tokens.length + ' perfiles Solana · DEX Screener';
    draw();
    return;
  }

  if (SOL_CA_RE.test(q)) {
    searchTimer = setTimeout(() => lookupContract(q), 300);
  } else {
    customToken = null;
    draw();
  }
});

$('rows').addEventListener('click', async e => {
  const card = e.target.closest('.token-copy');
  if (!card) return;
  const ca = card.dataset.ca;
  if (!ca) return;

  try {
    await navigator.clipboard.writeText(ca);
    const tag = card.querySelector('.ca-tag');
    if (tag) {
      const prev = tag.textContent;
      tag.textContent = '✓ Copiado';
      tag.classList.add('copied');
      setTimeout(() => {
        tag.textContent = prev;
        tag.classList.remove('copied');
      }, 1500);
    }
  } catch {}
});

/* 4. PERSISTENCIA DEL CHECKLIST EN LOCALSTORAGE */
const CHECK_KEY = 'ctrlcat-checklist-v1';
const checkInputs = [...document.querySelectorAll('[data-check]')];

function loadChecklist() {
  try {
    const saved = JSON.parse(localStorage.getItem(CHECK_KEY) || '{}');
    checkInputs.forEach(cb => {
      cb.checked = Boolean(saved[cb.dataset.check]);
    });
  } catch {}
}

function saveChecklist() {
  try {
    const state = {};
    checkInputs.forEach(cb => {
      state[cb.dataset.check] = cb.checked;
    });
    localStorage.setItem(CHECK_KEY, JSON.stringify(state));
  } catch {}
}

checkInputs.forEach(cb => cb.addEventListener('change', saveChecklist));

$('resetChecks').addEventListener('click', () => {
  checkInputs.forEach(cb => { cb.checked = false; });
  try { localStorage.removeItem(CHECK_KEY); } catch {}
});

loadChecklist();

/* CICLO DE ACTUALIZACIÓN Y PWA */
async function refresh() {
  await Promise.allSettled([market(), fear(), radar()]);
}

$('refresh').onclick = refresh;
refresh();
setInterval(refresh, 120000);

let promptEvent;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  promptEvent = e;
  $('install').hidden = false;
});

$('install').onclick = async () => {
  if (promptEvent) {
    promptEvent.prompt();
    await promptEvent.userChoice;
    promptEvent = null;
    $('install').hidden = true;
  }
};

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}