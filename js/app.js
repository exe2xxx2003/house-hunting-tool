/**
 * 主介面控制邏輯：清單視圖、Leaflet 空間地圖、詳情抽屜、看房筆記、快速匯入與週報預覽
 */
(function () {
  const { Api, getConfig, saveConfigLocal, getGasUrl, setGasUrl, parsePastedText,
    HIGHWAY_POLYLINES, MRT_STATIONS, DAQIAOTOU_CENTER, STATUS_OPTIONS } = window.HouseEngine;

  let allProperties = [];
  let leafletMap = null;
  let markersLayer = null;
  let highwayLayer = null;
  let mrtLayer = null;
  let daqiaotouLayer = null;
  let priceChart = null;
  let currentDrawerPropId = null;

  // === 初始化 ===
  document.addEventListener('DOMContentLoaded', async () => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    bindEvents();
    updateModeBadge();
    renderFinanceBanner();
    await loadProperties();

    // 處理 URL 參數（從 LINE 卡片點進 prop_id，或從書籤小工具帶入 import_url）
    const params = new URLSearchParams(window.location.search);
    if (params.get('prop_id')) {
      openDetailDrawer(params.get('prop_id'));
    }
    if (params.get('import_url')) {
      document.getElementById('importUrlInput').value = params.get('import_url');
      if (params.get('import_text')) {
        document.getElementById('pasteRawText').value = params.get('import_text');
      }
      handleQuickImport();
    }
  });

  function updateModeBadge() {
    const el = document.getElementById('modeBadge');
    if (Api.isLiveGas()) {
      el.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-medium';
      el.textContent = '● GAS 雲端同步模式';
    } else {
      el.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-medium';
      el.textContent = '● 本機展示模式';
    }
  }

  function renderFinanceBanner() {
    const cfg = getConfig();
    const downCap = Math.max(0, Number(cfg.cash_deposit_wan) - Number(cfg.base_reserve_wan));
    const monthlySalaryWan = Number(cfg.annual_income_wan) / 12;
    const greenMax = (monthlySalaryWan * 0.5).toFixed(2);
    const yellowMax = (monthlySalaryWan * 0.6).toFixed(2);

    document.getElementById('statDownCap').textContent = `${downCap.toLocaleString()} 萬`;
    document.getElementById('statDownSub').textContent = `存款 ${cfg.cash_deposit_wan}萬 − 預備金 ${cfg.base_reserve_wan}萬`;
    document.getElementById('statGreenPay').textContent = `${greenMax} 萬/月`;
    document.getElementById('statYellowPay').textContent = `黃燈警戒：${greenMax} ~ ${yellowMax} 萬`;
  }

  async function loadProperties() {
    const res = await Api.getProperties({ include_excluded: true });
    allProperties = (res && res.properties) ? res.properties : [];

    // 更新統計數字
    const active = allProperties.filter((p) => p.status !== '已淘汰' && p.status !== '已下架');
    const hwExcluded = allProperties.filter((p) => p.status === '已淘汰' && String(p.reject_reason || '').includes('50m'));
    const drops = active.filter((p) => Number(p.price_diff_total) < 0);
    const belowLvr = active.filter((p) => Number(p.price_to_lvr_ratio) > 0 && Number(p.price_to_lvr_ratio) < 100);

    document.getElementById('statPropCounts').textContent = `${active.length} 筆 / ${hwExcluded.length} 筆`;
    document.getElementById('statHighlightCounts').textContent = `${drops.length} 筆 / ${belowLvr.length} 筆`;

    renderFilteredViews();
  }

  function getFilteredProperties() {
    const district = document.getElementById('filterDistrict').value;
    const status = document.getElementById('filterStatus').value;
    const maxPrice = Number(document.getElementById('filterMaxPrice').value) || 0;
    const includeExcluded = document.getElementById('chkIncludeExcluded').checked;
    const sortBy = document.getElementById('sortSelect').value;

    let list = [...allProperties];
    if (district !== '全部') list = list.filter((p) => p.city_district === district);
    if (status !== '全部') list = list.filter((p) => p.status === status);
    else if (!includeExcluded) list = list.filter((p) => p.status !== '已淘汰' && p.status !== '已下架');
    if (maxPrice > 0) list = list.filter((p) => Number(p.total_price_min) <= maxPrice);

    list.sort((a, b) => {
      if (sortBy === 'price_asc') return Number(a.total_price_min) - Number(b.total_price_min);
      if (sortBy === 'unit_asc') return (Number(a.unit_price_net) || 999) - (Number(b.unit_price_net) || 999);
      if (sortBy === 'lvr_asc') return (Number(a.price_to_lvr_ratio) || 999) - (Number(b.price_to_lvr_ratio) || 999);
      if (sortBy === 'newest') return new Date(b.first_seen_at || 0) - new Date(a.first_seen_at || 0);
      return (Number(b.score_total) || 0) - (Number(a.score_total) || 0);
    });
    return list;
  }

  function renderFilteredViews() {
    const list = getFilteredProperties();
    renderPropertyCards(list);
    if (!document.getElementById('mapViewSection').classList.contains('hidden')) {
      renderMapMarkers(list);
    }
  }

  function getTrafficLight(ratio) {
    const r = Number(ratio) || 0;
    if (r <= 50) return { label: `綠燈 ${r}%`, cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
    if (r <= 60) return { label: `黃燈 ${r}%`, cls: 'bg-amber-100 text-amber-800 border-amber-200' };
    return { label: `紅燈 ${r}%`, cls: 'bg-rose-100 text-rose-800 border-rose-200' };
  }

  function getScoreColor(score, status) {
    if (status === '已淘汰') return 'bg-slate-400';
    if (score >= 80) return 'bg-emerald-600';
    if (score >= 65) return 'bg-sky-600';
    return 'bg-amber-500';
  }

  function renderPropertyCards(list) {
    const grid = document.getElementById('propertyGrid');
    const empty = document.getElementById('emptyState');
    if (!list.length) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    grid.innerHTML = list.map((p) => {
      const light = getTrafficLight(p.pay_to_income_ratio);
      const scoreBg = getScoreColor(Number(p.score_total), p.status);
      const tags = String(p.auto_tags || '').split(',').filter(Boolean);
      const isEliminated = p.status === '已淘汰';
      const ageText = Number(p.house_age) === -1 ? `預售(${p.est_completion || '近期'})` : `${p.house_age}年`;
      const lvrColor = Number(p.price_to_lvr_ratio) <= 100 ? 'text-emerald-600 font-bold' : 'text-amber-600 font-semibold';

      return `
        <article class="bg-white rounded-xl border ${isEliminated ? 'border-rose-200 opacity-75' : 'border-slate-200'} shadow-sm hover:shadow-md transition flex flex-col overflow-hidden">
          <div class="p-4 flex-1 space-y-3">
            <!-- Header -->
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-2 py-0.5 rounded text-[11px] font-semibold ${isEliminated ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-700'}">${p.status}</span>
                  <span class="text-xs text-slate-500">${p.city_district}</span>
                  ${Number(p.source_count) > 1 ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">${p.source_count}平台合併</span>` : ''}
                </div>
                <h3 class="text-base font-bold text-slate-900 truncate mt-1 cursor-pointer hover:text-sky-600" onclick="window.__openDetail('${p.prop_id}')">${p.community_name}</h3>
                <p class="text-xs text-slate-500 truncate">${p.layout || '-'}・${p.floor_info || '-'}・${ageText}・實坪 ${p.indoor_ping}坪 (公設${p.public_ratio}%)</p>
              </div>
              <div class="shrink-0 w-12 h-12 rounded-xl ${scoreBg} text-white flex flex-col items-center justify-center shadow-sm">
                <span class="text-lg font-extrabold leading-none">${p.score_total || 0}</span>
                <span class="text-[10px] opacity-90">分</span>
              </div>
            </div>

            ${isEliminated && p.reject_reason ? `
              <div class="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-2.5 py-1.5 rounded-lg">
                🚫 排除原因：${p.reject_reason}
              </div>` : ''}

            <!-- Price Split Box -->
            <div class="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2.5 border border-slate-100 text-center">
              <div>
                <div class="text-[10px] text-slate-500">含車位最低總價</div>
                <div class="text-base font-extrabold text-slate-900">${p.total_price_min}<span class="text-xs font-normal">萬</span></div>
                ${Number(p.price_diff_total) < 0 ? `<div class="text-[10px] text-rose-600 font-semibold">▼降 ${Math.abs(p.price_diff_total)}萬</div>` : `<div class="text-[10px] text-slate-400">淨房 ${p.net_house_price}萬</div>`}
              </div>
              <div class="border-x border-slate-200">
                <div class="text-[10px] text-slate-500">不含車位淨單價</div>
                <div class="text-base font-extrabold text-sky-700">${p.unit_price_net}<span class="text-xs font-normal">萬/坪</span></div>
                <div class="text-[10px] ${lvrColor}">實登比 ${p.price_to_lvr_ratio || '--'}%</div>
              </div>
              <div>
                <div class="text-[10px] text-slate-500">室內實坪單價</div>
                <div class="text-base font-bold text-slate-800">${p.unit_price_indoor}<span class="text-xs font-normal">萬/坪</span></div>
                <div class="text-[10px] text-slate-400">實登 ${p.lvr_median_unit || '--'}萬</div>
              </div>
            </div>

            <!-- Badges: Parking + Monthly Pay Traffic Light + Geo -->
            <div class="flex flex-wrap items-center gap-1.5 text-xs">
              <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                🚗 ${p.parking_type}${p.has_parking ? ` (${p.parking_price}萬${p.parking_estimated ? '估' : ''})` : ''}
              </span>
              <span class="px-2 py-0.5 rounded-md border font-semibold ${light.cls}">
                💰 月付 ${(Number(p.est_monthly_pay) / 10000).toFixed(2)}萬 (${light.label})
              </span>
            </div>

            <div class="flex items-center justify-between text-xs text-slate-500 pt-0.5">
              <span>🚇 ${p.mrt_station_nearest || '未定位'} ${p.commute_mins ? `・通勤${p.commute_mins}分` : ''}</span>
              <span class="${Number(p.highway_dist_m) < 50 ? 'text-rose-600 font-bold' : 'text-slate-500'}">🛣️ 距高架 ${p.highway_dist_m ?? '--'}m</span>
            </div>

            <!-- Auto Tags -->
            ${tags.length ? `
              <div class="flex flex-wrap gap-1">
                ${tags.map((t) => `<span class="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[11px] font-medium">#${t}</span>`).join('')}
              </div>` : ''}
          </div>

          <!-- Action Footer -->
          <div class="px-3 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center gap-1.5">
            <button onclick="window.__openDetail('${p.prop_id}')" class="flex-1 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition">
              詳情與看房筆記
            </button>
            <a href="./commute.html?prop_id=${encodeURIComponent(p.prop_id)}" class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-medium" title="通勤時間試算器">🚇 通勤</a>
            <a href="./renovation.html?prop_id=${encodeURIComponent(p.prop_id)}" class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-medium" title="裝潢與交屋預備金試算器">🛠️ 裝潢</a>
          </div>
        </article>
      `;
    }).join('');
  }

  // === Leaflet 地圖檢視 ===
  function initMapIfNeeded() {
    if (leafletMap) {
      setTimeout(() => leafletMap.invalidateSize(), 80);
      return;
    }
    leafletMap = L.map('mapContainer').setView([25.052, 121.472], 12);

    // 使用不封鎖本機 file:// 的免費圖磚來源，並提供底圖切換（含國土測繪中心臺灣通用電子地圖）
    const cartoVoyager = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19
    });
    const twNlscEmap = L.tileLayer('https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}', {
      attribution: '&copy; 內政部國土測繪中心',
      maxZoom: 19
    });
    const cartoLight = L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19
    });

    cartoVoyager.addTo(leafletMap);
    L.control.layers({
      'Carto 清晰街道圖': cartoVoyager,
      '臺灣通用電子地圖 (NLSC)': twNlscEmap,
      'Carto 淺色底圖': cartoLight
    }, null, { position: 'topright' }).addTo(leafletMap);

    highwayLayer = L.layerGroup().addTo(leafletMap);
    mrtLayer = L.layerGroup().addTo(leafletMap);
    daqiaotouLayer = L.layerGroup().addTo(leafletMap);
    markersLayer = L.layerGroup().addTo(leafletMap);

    // 繪製國道/快速道路 50m 紅色緩衝帶
    HIGHWAY_POLYLINES.forEach((road) => {
      // 視覺化 50m+半寬 緩衝帶（使用寬紅半透明線 + 實線中心）
      L.polyline(road.coords, { color: '#ef4444', weight: 14, opacity: 0.28 }).bindTooltip(`${road.name}（50m 排除緩衝帶）`).addTo(highwayLayer);
      L.polyline(road.coords, { color: '#dc2626', weight: 2.5, opacity: 0.85, dashArray: '6,4' }).addTo(highwayLayer);
    });

    // 繪製捷運站 500m / 800m 同心圓
    MRT_STATIONS.forEach((st) => {
      L.circle([st.lat, st.lng], { radius: 800, color: '#0284c7', weight: 1, fillOpacity: 0.04, dashArray: '4,4' }).addTo(mrtLayer);
      L.circle([st.lat, st.lng], { radius: 500, color: '#0369a1', weight: 1.5, fillOpacity: 0.09 }).addTo(mrtLayer);
      L.circleMarker([st.lat, st.lng], { radius: 4, color: '#0369a1', fillColor: '#38bdf8', fillOpacity: 1 })
        .bindTooltip(`🚇 ${st.name}（${st.line}）`).addTo(mrtLayer);
    });

    // 大同區大橋頭 1.2km 範圍圈
    L.circle([DAQIAOTOU_CENTER.lat, DAQIAOTOU_CENTER.lng], {
      radius: DAQIAOTOU_CENTER.radiusM,
      color: '#7c3aed',
      weight: 2,
      fillColor: '#8b5cf6',
      fillOpacity: 0.07
    }).bindTooltip('大同區大橋頭生活圈 1.2km 範圍').addTo(daqiaotouLayer);
  }

  function renderMapMarkers(list) {
    initMapIfNeeded();
    markersLayer.clearLayers();

    list.forEach((p) => {
      if (!p.lat || !p.lng) return;
      const color = p.status === '已淘汰' ? '#64748b' : (p.score_total >= 80 ? '#059669' : p.score_total >= 65 ? '#0284c7' : '#d97706');
      const icon = L.divIcon({
        className: 'custom-pin',
        html: `<div style="background:${color};color:#fff;font-weight:700;font-size:11px;padding:3px 7px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);white-space:nowrap;">${p.score_total}分｜${p.total_price_min}萬</div>`,
        iconSize: [86, 26],
        iconAnchor: [43, 13]
      });

      const popupHtml = `
        <div class="text-xs space-y-1 min-w-[200px]">
          <div class="font-bold text-sm text-slate-900">${p.community_name}</div>
          <div class="text-slate-500">${p.city_district}・${p.layout}・${p.floor_info}</div>
          <div>總價 <b>${p.total_price_min}萬</b>｜淨單價 <b>${p.unit_price_net}萬/坪</b></div>
          <div>距高架 <b>${p.highway_dist_m}m</b>｜${p.mrt_station_nearest}</div>
          ${p.reject_reason ? `<div class="text-rose-600 font-semibold">排除：${p.reject_reason}</div>` : ''}
          <button onclick="window.__openDetail('${p.prop_id}')" class="mt-1.5 w-full py-1.5 rounded bg-slate-900 text-white font-semibold">開啟詳情與筆記</button>
        </div>
      `;
      L.marker([Number(p.lat), Number(p.lng)], { icon }).bindPopup(popupHtml).addTo(markersLayer);
    });
  }

  // === 詳情與看房筆記抽屜 ===
  window.__openDetail = openDetailDrawer;

  async function openDetailDrawer(propId) {
    currentDrawerPropId = propId;
    const res = await Api.getPropertyDetail(propId);
    if (!res.ok || !res.property) return;

    const { property: p, listings = [], history = [], notes = [] } = res;
    document.getElementById('drawerTitle').textContent = `${p.community_name}（${p.score_total}分）`;
    document.getElementById('drawerSubtitle').textContent = `${p.prop_id}・${p.city_district}・${p.address_raw || ''}`;

    const bd = p.score_breakdown || { price: '-', location: '-', condition: '-', env: '-' };
    const statusOptsHtml = STATUS_OPTIONS.map((s) => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${s}</option>`).join('');

    const lowestListed = listings.length ? Math.min(...listings.map((l) => Number(l.listed_price) || 99999)) : 0;

    document.getElementById('drawerBody').innerHTML = `
      <!-- Status & Quick Actions -->
      <div class="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <label class="text-xs font-bold text-slate-600">追蹤狀態：</label>
          <select id="drawerStatusSelect" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white">${statusOptsHtml}</select>
          <input id="drawerRejectReason" type="text" value="${p.reject_reason || ''}" placeholder="淘汰或備註原因" class="flex-1 min-w-[140px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
          <button id="btnSaveStatus" class="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold">更新狀態</button>
        </div>
        <div class="flex flex-wrap gap-2 pt-1">
          <a href="./commute.html?prop_id=${encodeURIComponent(p.prop_id)}" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-100">🚇 開啟通勤試算器（目前 ${p.commute_mins || '--'} 分）</a>
          <a href="./renovation.html?prop_id=${encodeURIComponent(p.prop_id)}" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-100">🛠️ 開啟裝潢預備金試算（目前 ${p.reno_budget_est || '--'} 萬）</a>
        </div>
      </div>

      <!-- Key Metrics & Score Breakdown -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-slate-500">不含車位淨單價</div>
          <div class="text-base font-bold text-sky-700 mt-0.5">${p.unit_price_net} 萬/坪</div>
          <div class="text-slate-400">實登 ${p.lvr_median_unit}萬 (${p.price_to_lvr_ratio}%)</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-slate-500">交屋自備總現金</div>
          <div class="text-base font-bold text-slate-900 mt-0.5">${p.est_down_payment} 萬</div>
          <div class="text-slate-400">含預備金 ${p.reno_budget_est}萬</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-slate-500">預估月付金 (30年)</div>
          <div class="text-base font-bold text-emerald-700 mt-0.5">${Number(p.est_monthly_pay).toLocaleString()} 元</div>
          <div class="text-slate-400">占月薪 ${p.pay_to_income_ratio}%</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-slate-500">環境與高架距離</div>
          <div class="text-base font-bold text-slate-900 mt-0.5">${p.highway_dist_m} m</div>
          <div class="text-slate-400">液化:${p.liquefaction_risk || '-'} / ${p.flood_risk || '-'}</div>
        </div>
      </div>

      <!-- 100-pt Score Breakdown -->
      <div class="space-y-1.5">
        <h4 class="text-xs font-bold text-slate-700 uppercase">綜合評分拆解（總分 ${p.score_total} / 100）</h4>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div class="bg-emerald-50 rounded-lg p-2 text-center"><div class="text-emerald-700">價格競爭力</div><div class="font-bold text-sm">${bd.price} / 30</div></div>
          <div class="bg-sky-50 rounded-lg p-2 text-center"><div class="text-sky-700">地段與通勤</div><div class="font-bold text-sm">${bd.location} / 25</div></div>
          <div class="bg-indigo-50 rounded-lg p-2 text-center"><div class="text-indigo-700">屋況與格局</div><div class="font-bold text-sm">${bd.condition} / 25</div></div>
          <div class="bg-amber-50 rounded-lg p-2 text-center"><div class="text-amber-700">環境安全</div><div class="font-bold text-sm">${bd.env} / 20</div></div>
        </div>
      </div>

      <!-- Multi-platform Comparison Table -->
      <div class="space-y-2">
        <h4 class="text-sm font-bold text-slate-800">🔗 跨平台比價連結（共 ${listings.length} 筆）</h4>
        <div class="border border-slate-200 rounded-xl overflow-hidden">
          <table class="w-full text-xs text-left">
            <thead class="bg-slate-100 text-slate-600">
              <tr><th class="px-3 py-2">平台</th><th class="px-3 py-2">房仲/來源</th><th class="px-3 py-2">開價</th><th class="px-3 py-2">連結</th></tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${listings.length ? listings.map((l) => `
                <tr class="${Number(l.listed_price) === lowestListed ? 'bg-emerald-50/70' : ''}">
                  <td class="px-3 py-2 font-semibold">${l.platform}</td>
                  <td class="px-3 py-2 text-slate-600">${l.agent_name || '-'}</td>
                  <td class="px-3 py-2 font-bold ${Number(l.listed_price) === lowestListed ? 'text-emerald-700' : ''}">
                    ${l.listed_price}萬 ${Number(l.listed_price) === lowestListed ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px]">最低</span>' : ''}
                  </td>
                  <td class="px-3 py-2">${l.url ? `<a href="${l.url}" target="_blank" class="text-sky-600 hover:underline">前往 ↗</a>` : '-'}</td>
                </tr>
              `).join('') : '<tr><td colspan="4" class="px-3 py-3 text-center text-slate-400">尚無多平台明細</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Price History Chart -->
      <div class="space-y-2">
        <h4 class="text-sm font-bold text-slate-800">📈 歷史開價軌跡</h4>
        <div class="bg-white border border-slate-200 rounded-xl p-3">
          <canvas id="priceHistoryCanvas" height="120"></canvas>
        </div>
      </div>

      <!-- Viewing Notes Form -->
      <div class="space-y-3 border-t border-slate-200 pt-4">
        <h4 class="text-sm font-bold text-slate-800">📝 現場看房檢核表單</h4>
        <form id="viewingNoteForm" class="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div><label class="block text-slate-600 mb-1">看房日期</label><input name="view_date" type="date" value="${new Date().toISOString().slice(0, 10)}" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" /></div>
            <div><label class="block text-slate-600 mb-1">當日天氣</label><select name="weather_condition" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white"><option>晴天</option><option>陰天</option><option>雨天（測漏佳）</option></select></div>
            <div><label class="block text-slate-600 mb-1">梯戶比</label><input name="elevator_ratio" type="text" placeholder="1層4戶2梯" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" /></div>
            <div><label class="block text-slate-600 mb-1">採光評分 (1-5)</label><input name="lighting_score" type="number" min="1" max="5" value="4" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" /></div>
            <div><label class="block text-slate-600 mb-1">通風評分 (1-5)</label><input name="ventilation_score" type="number" min="1" max="5" value="4" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" /></div>
            <div><label class="block text-slate-600 mb-1">安靜度 (1-5)</label><input name="noise_score" type="number" min="1" max="5" value="4" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" /></div>
            <div><label class="block text-slate-600 mb-1">漏水檢核</label><select name="water_leak_check" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white"><option>無異常</option><option>窗框水痕</option><option>浴室滲水</option><option>頂樓漏水</option></select></div>
            <div><label class="block text-slate-600 mb-1">西曬狀況</label><select name="west_sun_exposure" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white"><option>無</option><option>輕微</option><option>嚴重西曬</option></select></div>
            <div><label class="block text-slate-600 mb-1">照片雲端資料夾 URL</label><input name="media_folder_url" type="url" placeholder="Google Drive 連結" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" /></div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div><label class="block text-slate-600 mb-1">優點紀錄</label><textarea name="pros" rows="2" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" placeholder="例如：雙衛浴開窗、棟距寬"></textarea></div>
            <div><label class="block text-slate-600 mb-1">缺點 / 抗性</label><textarea name="cons" rows="2" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" placeholder="例如：車道入口較窄"></textarea></div>
          </div>
          <div><label class="block text-slate-600 mb-1">總體結論</label><input name="overall_verdict" type="text" class="w-full rounded border border-slate-300 px-2 py-1.5 bg-white" placeholder="例如：列入前二候選，待議價" /></div>
          <div class="flex justify-end">
            <button type="submit" class="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">儲存看房筆記並更新評分</button>
          </div>
        </form>

        <!-- Saved Notes List -->
        <div class="space-y-2">
          ${notes.map((n) => `
            <div class="border border-slate-200 rounded-xl p-3 text-xs space-y-1 bg-white">
              <div class="flex justify-between text-slate-500">
                <span>📅 ${n.view_date}（${n.weather_condition}）</span>
                <span>採光 ${n.lighting_score}｜通風 ${n.ventilation_score}｜安靜 ${n.noise_score}</span>
              </div>
              <div>漏水：<b>${n.water_leak_check}</b>｜西曬：<b>${n.west_sun_exposure}</b>｜梯戶比：${n.elevator_ratio || '-'}</div>
              ${n.pros ? `<div class="text-emerald-700">👍 優點：${n.pros}</div>` : ''}
              ${n.cons ? `<div class="text-rose-700">👎 缺點：${n.cons}</div>` : ''}
              ${n.overall_verdict ? `<div class="font-semibold text-slate-900 pt-1">結論：${n.overall_verdict}</div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    `;

    // 繪製價格折線圖
    renderPriceChart(history, p.total_price_min);

    // 綁定抽屜內部按鈕
    document.getElementById('btnSaveStatus').onclick = async () => {
      const status = document.getElementById('drawerStatusSelect').value;
      const reject = document.getElementById('drawerRejectReason').value;
      await Api.updateStatus(propId, status, reject);
      await loadProperties();
      openDetailDrawer(propId);
    };

    document.getElementById('viewingNoteForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const payload = Object.fromEntries(fd.entries());
      await Api.saveViewingNote(propId, payload);
      await loadProperties();
      openDetailDrawer(propId);
    };

    document.getElementById('detailDrawer').classList.remove('hidden');
  }

  function renderPriceChart(history, fallbackPrice) {
    const ctx = document.getElementById('priceHistoryCanvas');
    if (priceChart) priceChart.destroy();
    const sorted = [...history].sort((a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
    const labels = sorted.length ? sorted.map((h) => String(h.recorded_at).slice(5, 10) + ' ' + h.event_type) : ['目前開價'];
    const values = sorted.length ? sorted.map((h) => Number(h.new_price)) : [Number(fallbackPrice)];

    priceChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: '總價（萬）',
          data: values,
          borderColor: '#0284c7',
          backgroundColor: 'rgba(2, 132, 199, 0.12)',
          fill: true,
          tension: 0.25,
          pointRadius: 4
        }]
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: { y: { ticks: { callback: (v) => v + '萬' } } }
      }
    });
  }

  // === 快速匯入與手動補欄 ===
  async function handleQuickImport() {
    const rawText = document.getElementById('importUrlInput').value.trim();
    const urls = rawText.split(/\s+/).filter((u) => /^https?:\/\//i.test(u));
    const fb = document.getElementById('importFeedback');

    if (!urls.length) {
      openManualModal('', '請貼上有效網址，或直接於下方貼上網頁文字／手動補欄');
      return;
    }

    fb.className = 'mt-2.5 text-xs px-3 py-2 rounded-lg bg-sky-50 text-sky-800 border border-sky-200';
    fb.textContent = `正在解析 ${urls.length} 筆房源連結...`;
    fb.classList.remove('hidden');

    let successCount = 0;
    let mergedCount = 0;
    for (const url of urls) {
      const res = await Api.importUrl(url);
      if (res.ok) {
        successCount++;
        if (res.merged) mergedCount++;
      } else if (res.needs_manual) {
        fb.classList.add('hidden');
        openManualModal(url, res.message, res.partial_data);
        return;
      }
    }

    fb.className = 'mt-2.5 text-xs px-3 py-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200';
    fb.textContent = `✅ 完成匯入 ${successCount} 筆（其中 ${mergedCount} 筆自動去重合併至既有物件）`;
    document.getElementById('importUrlInput').value = '';
    await loadProperties();
  }

  function openManualModal(url = '', alertMsg = '', partial = {}) {
    const form = document.getElementById('manualForm');
    form.reset();
    if (url) form.elements.url.value = url;
    Object.keys(partial || {}).forEach((k) => {
      if (form.elements[k] && partial[k] !== undefined && partial[k] !== '') {
        form.elements[k].value = partial[k];
      }
    });
    const alertEl = document.getElementById('manualAlert');
    if (alertMsg) {
      alertEl.textContent = alertMsg;
      alertEl.classList.remove('hidden');
    } else {
      alertEl.classList.add('hidden');
    }
    document.getElementById('manualModal').classList.remove('hidden');
  }

  // === 事件綁定 ===
  function bindEvents() {
    document.getElementById('btnQuickImport').onclick = handleQuickImport;
    document.getElementById('btnManualAdd').onclick = () => openManualModal(document.getElementById('importUrlInput').value.trim());
    document.getElementById('btnCloseManual').onclick = () => document.getElementById('manualModal').classList.add('hidden');
    document.getElementById('btnCancelManual').onclick = () => document.getElementById('manualModal').classList.add('hidden');

    document.getElementById('btnParseText').onclick = () => {
      const txt = document.getElementById('pasteRawText').value;
      const parsed = parsePastedText(txt);
      const form = document.getElementById('manualForm');
      Object.keys(parsed).forEach((k) => {
        if (form.elements[k] && parsed[k] !== undefined) form.elements[k].value = parsed[k];
      });
    };

    document.getElementById('manualForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const data = Object.fromEntries(fd.entries());
      data.has_parking = data.parking_type !== '無車位';
      data.skip_fetch = true;
      const res = await Api.importUrl(data.url || '', data);
      document.getElementById('manualModal').classList.add('hidden');
      const fb = document.getElementById('importFeedback');
      fb.classList.remove('hidden');
      if (res.ok) {
        const p = res.property;
        fb.className = p.status === '已淘汰'
          ? 'mt-2.5 text-xs px-3 py-2 rounded-lg bg-rose-50 text-rose-800 border border-rose-200'
          : 'mt-2.5 text-xs px-3 py-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200';
        fb.textContent = res.merged
          ? `🔗 偵測到重複刊登（相似度 ${res.similarity_score} 分），已合併至「${p.community_name}」並重算最低總價 ${p.total_price_min} 萬！`
          : `✅ 已收錄「${p.community_name}」（綜合評分 ${p.score_total} 分｜距高架 ${p.highway_dist_m ?? '--'}m｜狀態：${p.status}${p.reject_reason ? '：' + p.reject_reason : ''}）`;
        await loadProperties();
      }
    };

    // Filter & Sort
    ['filterDistrict', 'filterStatus', 'filterMaxPrice', 'sortSelect', 'chkIncludeExcluded'].forEach((id) => {
      document.getElementById(id).addEventListener('change', renderFilteredViews);
      document.getElementById(id).addEventListener('input', renderFilteredViews);
    });

    // View Tabs
    document.getElementById('tabListView').onclick = () => {
      document.getElementById('listViewSection').classList.remove('hidden');
      document.getElementById('mapViewSection').classList.add('hidden');
      document.getElementById('tabListView').className = 'px-3 py-1.5 rounded-md text-sm font-semibold bg-white text-slate-900 shadow-sm';
      document.getElementById('tabMapView').className = 'px-3 py-1.5 rounded-md text-sm font-semibold text-slate-600 hover:text-slate-900';
    };
    document.getElementById('tabMapView').onclick = () => {
      document.getElementById('listViewSection').classList.add('hidden');
      document.getElementById('mapViewSection').classList.remove('hidden');
      document.getElementById('tabMapView').className = 'px-3 py-1.5 rounded-md text-sm font-semibold bg-white text-slate-900 shadow-sm';
      document.getElementById('tabListView').className = 'px-3 py-1.5 rounded-md text-sm font-semibold text-slate-600 hover:text-slate-900';
      renderMapMarkers(getFilteredProperties());
    };

    // Map Layer Toggles
    document.getElementById('layerHighway').onchange = (e) => {
      if (!leafletMap) return;
      e.target.checked ? highwayLayer.addTo(leafletMap) : leafletMap.removeLayer(highwayLayer);
    };
    document.getElementById('layerMrt').onchange = (e) => {
      if (!leafletMap) return;
      e.target.checked ? mrtLayer.addTo(leafletMap) : leafletMap.removeLayer(mrtLayer);
    };
    document.getElementById('layerDaqiaotou').onchange = (e) => {
      if (!leafletMap) return;
      e.target.checked ? daqiaotouLayer.addTo(leafletMap) : leafletMap.removeLayer(daqiaotouLayer);
    };

    // Close Drawer
    document.getElementById('btnCloseDrawer').onclick = () => document.getElementById('detailDrawer').classList.add('hidden');
    document.getElementById('detailDrawer').onclick = (e) => {
      if (e.target.id === 'detailDrawer') document.getElementById('detailDrawer').classList.add('hidden');
    };

    // Settings Modal
    document.getElementById('btnOpenSettings').onclick = () => {
      const cfg = getConfig();
      document.getElementById('cfgGasUrl').value = getGasUrl();
      document.getElementById('cfgCash').value = cfg.cash_deposit_wan;
      document.getElementById('cfgIncome').value = cfg.annual_income_wan;
      document.getElementById('cfgReserve').value = cfg.base_reserve_wan;
      document.getElementById('cfgRate').value = cfg.loan_rate_pct;
      document.getElementById('cfgYears').value = cfg.loan_years;
      document.getElementById('cfgLtv').value = cfg.loan_ltv_pct;

      const baseUrl = window.location.href.split('?')[0];
      const bmCode = `javascript:(function(){var u=encodeURIComponent(location.href);var t=encodeURIComponent((document.body.innerText||'').slice(0,1200));window.open('${baseUrl}?import_url='+u+'&import_text='+t,'_blank');})();`;
      document.getElementById('bookmarkletLink').setAttribute('href', bmCode);
      document.getElementById('settingsModal').classList.remove('hidden');
    };
    document.getElementById('btnCloseSettings').onclick = () => document.getElementById('settingsModal').classList.add('hidden');
    document.getElementById('btnCancelSettings').onclick = () => document.getElementById('settingsModal').classList.add('hidden');
    document.getElementById('btnSaveSettings').onclick = async () => {
      setGasUrl(document.getElementById('cfgGasUrl').value);
      saveConfigLocal({
        cash_deposit_wan: Number(document.getElementById('cfgCash').value) || 1000,
        annual_income_wan: Number(document.getElementById('cfgIncome').value) || 150,
        base_reserve_wan: Number(document.getElementById('cfgReserve').value) || 180,
        loan_rate_pct: Number(document.getElementById('cfgRate').value) || 2.5,
        loan_years: Number(document.getElementById('cfgYears').value) || 30,
        loan_ltv_pct: Number(document.getElementById('cfgLtv').value) || 80
      });
      document.getElementById('settingsModal').classList.add('hidden');
      updateModeBadge();
      renderFinanceBanner();
      await loadProperties();
    };
    document.getElementById('btnResetDemo').onclick = async () => {
      Api.resetDemoData();
      document.getElementById('settingsModal').classList.add('hidden');
      await loadProperties();
    };

    // Weekly Report Modal
    document.getElementById('btnWeeklyPreview').onclick = async () => {
      const res = await Api.triggerWeeklyReport(true);
      const s = res.summary || { date: '', newCount: 0, dropCount: 0, highwayExcludedCount: 0, top5: [] };
      document.getElementById('wkTitle').textContent = `🏠 本週看房週報（${s.date}）`;
      document.getElementById('wkSummary').textContent = `新增 ${s.newCount} 筆｜降價 ${s.dropCount} 筆｜排除高架50m內 ${s.highwayExcludedCount} 筆`;
      document.getElementById('wkBody').innerHTML = s.top5.map((p, i) => `
        <div class="bg-white rounded-xl p-3 border border-slate-200 cursor-pointer hover:border-sky-400" onclick="document.getElementById('weeklyModal').classList.add('hidden');window.__openDetail('${p.prop_id}')">
          <div class="flex justify-between font-bold text-sm text-slate-900">
            <span>${i + 1}. ${p.community_name}</span>
            <span class="text-emerald-600">${p.score_total}分</span>
          </div>
          <div class="text-xs text-slate-500 mt-1">${p.city_district}｜總價 ${p.total_price_min}萬｜淨單價 ${p.unit_price_net}萬/坪｜實登比 ${p.price_to_lvr_ratio || '--'}%</div>
        </div>
      `).join('') || '<div class="text-center text-xs text-slate-400 py-6">尚無追蹤中物件</div>';
      document.getElementById('weeklyModal').classList.remove('hidden');
    };
    document.getElementById('btnCloseWeekly').onclick = () => document.getElementById('weeklyModal').classList.add('hidden');
    document.getElementById('btnSendLineNow').onclick = async () => {
      if (!Api.isLiveGas()) {
        alert('目前為本機展示模式。請先至「⚙️ 設定」填入已部署的 GAS Web App URL 並於 Config 設定 LINE Token 後即可正式推播！');
        return;
      }
      const res = await Api.triggerWeeklyReport(false);
      alert(res.ok ? '✅ 已成功發送 LINE 週報卡片！' : '❌ 發送失敗：' + (res.error || res.line_response));
    };
  }
})();
