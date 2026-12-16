/**
 * 個人買房房源聚合與決策輔助系統 — 前端共用核心引擎與資料層
 * 支援：
 *  1) 本機展示／離線模式（localStorage + 完整前端 GIS/去重/財務/評分引擎）
 *  2) Google Apps Script (GAS) Web App 正式連線模式
 */

window.HouseEngine = (function () {
  const STORAGE_KEYS = {
    GAS_URL: 'hh_gas_webapp_url',
    CONFIG: 'hh_config_v1',
    PROPERTIES: 'hh_properties_v1',
    LISTINGS: 'hh_listings_v1',
    HISTORY: 'hh_history_v1',
    NOTES: 'hh_notes_v1'
  };

  const TARGET_DISTRICTS = [
    '新北市三重區',
    '新北市新莊區',
    '新北市板橋區',
    '桃園市蘆竹區',
    '台北市大同區'
  ];

  const STATUS_OPTIONS = [
    '新收錄待篩',
    '有興趣追蹤',
    '已約看房',
    '已現場看',
    '出價議價中',
    '已下架',
    '已淘汰'
  ];

  const DEFAULT_CONFIG = {
    cash_deposit_wan: 1000,
    annual_income_wan: 150,
    loan_years: 30,
    loan_rate_pct: 2.5,
    loan_ltv_pct: 80,
    base_reserve_wan: 180,
    google_maps_api_key: '',
    line_channel_access_token: '',
    line_user_id: '',
    parking_prices: {
      '新北市三重區': { '坡道平面': 230, '坡道機械': 150, '倉儲機械': 125 },
      '新北市新莊區': { '坡道平面': 210, '坡道機械': 135, '倉儲機械': 115 },
      '新北市板橋區': { '坡道平面': 250, '坡道機械': 165, '倉儲機械': 135 },
      '桃園市蘆竹區': { '坡道平面': 180, '坡道機械': 115, '倉儲機械': 95 },
      '台北市大同區': { '坡道平面': 280, '坡道機械': 185, '倉儲機械': 150 }
    },
    commute_destinations: [
      { name: '公司辦公室（信義區 101）', address: '台北市信義區信義路五段7號', lat: 25.033964, lng: 121.564468 },
      { name: '內湖科學園區（瑞光路）', address: '台北市內湖區瑞光路', lat: 25.079651, lng: 121.575267 },
      { name: '台北車站', address: '台北市中正區北平西路3號', lat: 25.04776, lng: 121.517055 },
      { name: '南港軟體園區', address: '台北市南港區三重路19-10號', lat: 25.0573, lng: 121.6132 }
    ]
  };

  // 五區國道與快速道路簡化路網（同 GAS 端）
  const HIGHWAY_POLYLINES = [
    {
      name: '國道1號（中山高）',
      halfWidthM: 18,
      coords: [
        [25.0759, 121.5228], [25.0748, 121.5092], [25.0736, 121.4958],
        [25.0725, 121.4820], [25.0706, 121.4678], [25.0684, 121.4525],
        [25.0668, 121.4380], [25.0688, 121.4185], [25.0652, 121.3720],
        [25.0518, 121.3185], [25.0432, 121.2965], [25.0345, 121.2810]
      ]
    },
    {
      name: '國道3號（福爾摩沙高）',
      halfWidthM: 18,
      coords: [
        [24.9795, 121.4565], [24.9852, 121.4685], [24.9918, 121.4825]
      ]
    },
    {
      name: '台64線快速道路',
      halfWidthM: 12,
      coords: [
        [25.0845, 121.4480], [25.0732, 121.4590], [25.0605, 121.4692],
        [25.0488, 121.4712], [25.0372, 121.4702], [25.0268, 121.4718],
        [25.0165, 121.4748], [25.0062, 121.4810]
      ]
    },
    {
      name: '台65線快速道路',
      halfWidthM: 12,
      coords: [
        [25.0695, 121.4415], [25.0568, 121.4445], [25.0438, 121.4468],
        [25.0315, 121.4485], [25.0188, 121.4508], [25.0045, 121.4492],
        [24.9922, 121.4465]
      ]
    },
    {
      name: '台1線高架（中山高架）',
      halfWidthM: 12,
      coords: [
        [25.0518, 121.5038], [25.0558, 121.4882], [25.0596, 121.4735],
        [25.0618, 121.4585], [25.0612, 121.4425], [25.0558, 121.4285]
      ]
    },
    {
      name: '新北環河快速道路',
      halfWidthM: 12,
      coords: [
        [25.0815, 121.5025], [25.0685, 121.5048], [25.0552, 121.5015],
        [25.0442, 121.4955], [25.0345, 121.4885], [25.0245, 121.4825]
      ]
    },
    {
      name: '台61線西濱快速道路',
      halfWidthM: 12,
      coords: [
        [25.1185, 121.2680], [25.1072, 121.2515], [25.0955, 121.2365]
      ]
    },
    {
      name: '市民大道高架 / 環河快速道路',
      halfWidthM: 12,
      coords: [
        [25.0755, 121.5072], [25.0642, 121.5078], [25.0545, 121.5082],
        [25.0485, 121.5095], [25.0482, 121.5225]
      ]
    }
  ];

  const MRT_STATIONS = [
    { name: '三重站', line: '中和新蘆/機捷', lat: 25.0558, lng: 121.4838 },
    { name: '菜寮站', line: '中和新蘆線', lat: 25.0603, lng: 121.4922 },
    { name: '台北橋站', line: '中和新蘆線', lat: 25.0631, lng: 121.5005 },
    { name: '三重國小站', line: '中和新蘆線', lat: 25.0703, lng: 121.4968 },
    { name: '三和國中站', line: '中和新蘆線', lat: 25.0768, lng: 121.4864 },
    { name: '先嗇宮站', line: '中和新蘆線', lat: 25.0465, lng: 121.4719 },
    { name: '頭前庄站', line: '中和新蘆/環狀', lat: 25.0397, lng: 121.4618 },
    { name: '新莊站', line: '中和新蘆線', lat: 25.0361, lng: 121.4525 },
    { name: '幸福站', line: '環狀線', lat: 25.0499, lng: 121.4601 },
    { name: '新北產業園區站', line: '環狀/機捷', lat: 25.0615, lng: 121.4599 },
    { name: '新莊副都心站', line: '機捷', lat: 25.0593, lng: 121.4488 },
    { name: '江子翠站', line: '板南線', lat: 25.0301, lng: 121.4724 },
    { name: '新埔站', line: '板南/環狀', lat: 25.0235, lng: 121.4683 },
    { name: '板橋站', line: '板南/環狀', lat: 25.0143, lng: 121.4638 },
    { name: '府中站', line: '板南線', lat: 25.0085, lng: 121.4594 },
    { name: '亞東醫院站', line: '板南線', lat: 24.9983, lng: 121.4525 },
    { name: '山鼻站(A10)', line: '桃園機捷', lat: 25.0807, lng: 121.2855 },
    { name: '坑口站(A11)', line: '桃園機捷', lat: 25.0858, lng: 121.2662 },
    { name: '大橋頭站', line: '中和新蘆線', lat: 25.0631, lng: 121.5129 },
    { name: '民權西路站', line: '淡水/中和新蘆', lat: 25.0629, lng: 121.5193 },
    { name: '圓山站', line: '淡水信義線', lat: 25.0714, lng: 121.5201 }
  ];

  const LVR_SEEDS = [
    { city_district: '新北市三重區', name: '潤泰CITYLINK三重', lat: 25.0558, lng: 121.4841, median_unit_price: 76.5, avg_age: 4 },
    { city_district: '新北市三重區', name: '冠德天漾', lat: 25.0612, lng: 121.4889, median_unit_price: 68.0, avg_age: 9 },
    { city_district: '新北市三重區', name: '重陽重劃區平均', lat: 25.0842, lng: 121.4875, median_unit_price: 62.5, avg_age: 13 },
    { city_district: '新北市新莊區', name: '遠雄國匯', lat: 25.0575, lng: 121.4488, median_unit_price: 66.0, avg_age: 7 },
    { city_district: '新北市新莊區', name: '頭前重劃區平均', lat: 25.0532, lng: 121.4618, median_unit_price: 63.5, avg_age: 10 },
    { city_district: '新北市板橋區', name: '江翠北側平均', lat: 25.0335, lng: 121.4685, median_unit_price: 72.0, avg_age: 5 },
    { city_district: '新北市板橋區', name: '新板特區周邊', lat: 25.0138, lng: 121.4638, median_unit_price: 84.0, avg_age: 14 },
    { city_district: '桃園市蘆竹區', name: '南崁下南崁平均', lat: 25.0488, lng: 121.2925, median_unit_price: 41.5, avg_age: 11 },
    { city_district: '桃園市蘆竹區', name: '山鼻重劃區平均', lat: 25.0815, lng: 121.2852, median_unit_price: 43.0, avg_age: 3 },
    { city_district: '台北市大同區', name: '大橋頭生活圈平均', lat: 25.0631, lng: 121.5129, median_unit_price: 92.0, avg_age: 12 }
  ];

  const DAQIAOTOU_CENTER = { lat: 25.0642, lng: 121.5135, radiusM: 1200 };

  // === GIS 幾何運算 ===
  function wgs84ToTwd97(lat, lng) {
    const a = 6378137.0, b = 6356752.314245, lon0 = 121.0 * Math.PI / 180.0, k0 = 0.9999, dx = 250000.0;
    const latRad = lat * Math.PI / 180.0, lonRad = lng * Math.PI / 180.0;
    const e = Math.sqrt(1 - Math.pow(b / a, 2));
    const e2 = (e * e) / (1 - e * e);
    const n = (a - b) / (a + b);
    const nu = a / Math.sqrt(1 - Math.pow(e * Math.sin(latRad), 2));
    const p = lonRad - lon0;
    const A = a * (1 - n + (5 / 4) * (n * n - n * n * n) + (81 / 64) * (Math.pow(n, 4) - Math.pow(n, 5)));
    const B = (3 * a * n / 2) * (1 - n + (7 / 8) * (n * n - n * n * n) + (55 / 64) * Math.pow(n, 4));
    const C = (15 * a * n * n / 16) * (1 - n + (3 / 4) * (n * n - n * n * n));
    const D = (35 * a * Math.pow(n, 3) / 48) * (1 - n + (11 / 16) * n * n);
    const E = (315 * a * Math.pow(n, 4) / 51) * (1 - n);
    const S = A * latRad - B * Math.sin(2 * latRad) + C * Math.sin(4 * latRad) - D * Math.sin(6 * latRad) + E * Math.sin(8 * latRad);
    const K1 = S * k0;
    const K2 = k0 * nu * Math.sin(2 * latRad) / 4;
    const K3 = (k0 * nu * Math.sin(latRad) * Math.pow(Math.cos(latRad), 3) / 24) * (5 - Math.pow(Math.tan(latRad), 2) + 9 * e2 * Math.pow(Math.cos(latRad), 2) + 4 * e2 * e2 * Math.pow(Math.cos(latRad), 4));
    const y = K1 + K2 * p * p + K3 * Math.pow(p, 4);
    const K4 = k0 * nu * Math.cos(latRad);
    const K5 = (k0 * nu * Math.pow(Math.cos(latRad), 3) / 6) * (1 - Math.pow(Math.tan(latRad), 2) + e2 * Math.pow(Math.cos(latRad), 2));
    const x = dx + K4 * p + K5 * Math.pow(p, 3);
    return { x, y };
  }

  function pointToSegmentDistM(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, wx = px - ax, wy = py - ay;
    const lenSq = vx * vx + vy * vy;
    let t = lenSq === 0 ? 0 : (wx * vx + wy * vy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
  }

  function haversineDistM(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calcHighwayDistance(lat, lng) {
    if (!lat || !lng) return { distM: 9999, nearestRoad: '未知' };
    const p = wgs84ToTwd97(Number(lat), Number(lng));
    let minDist = 999999, nearestRoad = '';
    for (const road of HIGHWAY_POLYLINES) {
      const pts = road.coords.map(([la, ln]) => wgs84ToTwd97(la, ln));
      for (let i = 0; i < pts.length - 1; i++) {
        const d = Math.max(0, pointToSegmentDistM(p.x, p.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) - road.halfWidthM);
        if (d < minDist) { minDist = d; nearestRoad = road.name; }
      }
    }
    return { distM: Math.round(minDist), nearestRoad };
  }

  function findNearestMrt(lat, lng) {
    if (!lat || !lng) return { label: '未定位', walkDistM: 9999, walkMins: 99 };
    let best = null, bestD = 999999;
    for (const st of MRT_STATIONS) {
      const d = haversineDistM(Number(lat), Number(lng), st.lat, st.lng);
      if (d < bestD) { bestD = d; best = st; }
    }
    const walkDistM = Math.round(bestD * 1.25);
    const walkMins = Math.max(1, Math.round(walkDistM / 75));
    return { station: best.name, line: best.line, walkDistM, walkMins, label: `${best.name} ${walkDistM}m` };
  }

  function normalizeCommunityName(raw) {
    if (!raw) return '';
    let s = String(raw).trim();
    const noise = ['全新裝潢', '精美裝潢', '高樓層', '景觀戶', '邊間', '採光佳', '含車位', '平面車位', '近捷運', '降價', '急售', '屋主自售', '稀有釋出', '社區', '大廈', '花園', '華廈', '大樓', '名廈', '國宅'];
    noise.forEach((w) => { s = s.split(w).join(''); });
    return s.replace(/[\s\-_【】\[\]()（）「」『』,，.。/]/g, '').toLowerCase();
  }

  function lcsSimilarity(a, b) {
    if (!a || !b) return 0;
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
    return dp[m][n] / Math.max(m, n);
  }

  function findDuplicate(cand, list) {
    let best = null, bestScore = 0;
    const cFloor = String(cand.floor_info || '').replace(/\s+/g, '').toUpperCase();
    const cComm = normalizeCommunityName(cand.community_name);
    const cMain = Number(cand.main_ping) || 0, cTotal = Number(cand.total_ping) || 0;
    const cLayout = String(cand.layout || '').replace(/\s+/g, '');

    for (const p of list) {
      if (p.city_district !== cand.city_district) continue;
      if (cand.lat && cand.lng && p.lat && p.lng) {
        if (haversineDistM(Number(cand.lat), Number(cand.lng), Number(p.lat), Number(p.lng)) > 50) continue;
      } else if (cComm && normalizeCommunityName(p.community_name) !== cComm) continue;

      let score = 0;
      const pFloor = String(p.floor_info || '').replace(/\s+/g, '').toUpperCase();
      if (cFloor && pFloor) {
        if (cFloor === pFloor) score += 35;
        else continue;
      }
      if (cComm && normalizeCommunityName(p.community_name) && lcsSimilarity(cComm, normalizeCommunityName(p.community_name)) >= 0.7) score += 25;
      const mainClose = cMain > 0 && Number(p.main_ping) > 0 && Math.abs(cMain - Number(p.main_ping)) <= 0.5;
      const totalClose = cTotal > 0 && Number(p.total_ping) > 0 && Math.abs(cTotal - Number(p.total_ping)) <= 0.5;
      if (mainClose || totalClose) score += 25;
      if (cLayout && String(p.layout || '').replace(/\s+/g, '') === cLayout) score += 15;

      if (score >= 80 && score > bestScore) { bestScore = score; best = p; }
    }
    return best ? { property: best, similarityScore: bestScore } : null;
  }

  function calcMonthlyMortgage(loanWan, annualRatePct, years) {
    if (!loanWan || loanWan <= 0) return 0;
    const principal = loanWan * 10000;
    const r = (annualRatePct / 100) / 12;
    const n = years * 12;
    if (r === 0) return Math.round(principal / n);
    const f = Math.pow(1 + r, n);
    return Math.round(principal * (r * f) / (f - 1));
  }

  function lookupLvr(cityDistrict, communityName, lat, lng, houseAge) {
    const norm = normalizeCommunityName(communityName);
    const exact = LVR_SEEDS.find((r) => r.city_district === cityDistrict && norm && normalizeCommunityName(r.name) === norm);
    if (exact) return exact.median_unit_price;
    if (lat && lng) {
      const near = LVR_SEEDS.filter((r) => haversineDistM(lat, lng, r.lat, r.lng) <= 600 && (houseAge < 0 || Math.abs(houseAge - r.avg_age) <= 8));
      if (near.length) return near[0].median_unit_price;
    }
    const dist = LVR_SEEDS.filter((r) => r.city_district === cityDistrict).map((r) => r.median_unit_price).sort((a, b) => a - b);
    return dist.length ? dist[Math.floor(dist.length / 2)] : 0;
  }

  function evaluateProperty(prop, cfg) {
    const p = { ...prop };
    const totalPing = Number(p.total_ping) || 0;
    const mainPing = Number(p.main_ping) || 0;
    const subPing = Number(p.sub_ping) || 0;
    const parkingPing = Number(p.parking_ping) || 0;
    const indoorPing = Number((mainPing + subPing).toFixed(2)) || Number(p.indoor_ping) || 0;
    const housePing = Math.max(0, totalPing - parkingPing);
    const publicPing = Number(p.public_ping) || Math.max(0, Number((housePing - indoorPing).toFixed(2)));
    const publicRatio = housePing > 0 ? Number(((publicPing / housePing) * 100).toFixed(1)) : 0;

    p.indoor_ping = indoorPing;
    p.public_ping = publicPing;
    p.public_ratio = publicRatio;

    const totalPriceMin = Number(p.total_price_min) || 0;
    const hasParking = p.has_parking === true || (p.parking_type && p.parking_type !== '無車位');
    p.has_parking = hasParking;
    if (!hasParking) {
      p.parking_type = '無車位';
      p.parking_price = 0;
      p.parking_estimated = false;
    } else {
      if (!p.parking_type || p.parking_type === '無車位') p.parking_type = '未標明';
      if (!p.parking_price || Number(p.parking_price) <= 0) {
        const distMap = (cfg.parking_prices && cfg.parking_prices[p.city_district]) || {};
        p.parking_price = distMap[p.parking_type] || (p.parking_type === '坡道平面' ? 220 : 145);
        p.parking_estimated = true;
      }
    }

    p.net_house_price = Math.max(0, Number((totalPriceMin - Number(p.parking_price || 0)).toFixed(1)));
    p.unit_price_net = housePing > 0 ? Number((p.net_house_price / housePing).toFixed(2)) : 0;
    p.unit_price_indoor = indoorPing > 0 ? Number((p.net_house_price / indoorPing).toFixed(2)) : 0;

    if (!p.lvr_median_unit || Number(p.lvr_median_unit) <= 0) {
      p.lvr_median_unit = lookupLvr(p.city_district, p.community_name, Number(p.lat), Number(p.lng), Number(p.house_age));
    }
    p.price_to_lvr_ratio = p.lvr_median_unit > 0 && p.unit_price_net > 0
      ? Number(((p.unit_price_net / Number(p.lvr_median_unit)) * 100).toFixed(1))
      : 0;

    const cashDeposit = Number(cfg.cash_deposit_wan) || 1000;
    const monthlyIncomeYuan = ((Number(cfg.annual_income_wan) || 150) * 10000) / 12;
    const loanYears = Number(cfg.loan_years) || 30;
    const loanRate = Number(cfg.loan_rate_pct) || 2.5;
    const ltvPct = Number(cfg.loan_ltv_pct) || 80;
    const renoReserve = Number(p.reno_budget_est) > 0 ? Number(p.reno_budget_est) : (Number(cfg.base_reserve_wan) || 180);
    p.reno_budget_est = renoReserve;

    const estLoan = Math.round(totalPriceMin * (ltvPct / 100));
    const downPaymentOnly = Math.max(0, totalPriceMin - estLoan);
    p.est_loan_amount = estLoan;
    p.est_down_payment = Number((downPaymentOnly + renoReserve).toFixed(1));
    p.est_monthly_pay = calcMonthlyMortgage(estLoan, loanRate, loanYears);
    p.pay_to_income_ratio = monthlyIncomeYuan > 0 ? Number(((p.est_monthly_pay / monthlyIncomeYuan) * 100).toFixed(1)) : 0;

    if (p.lat && p.lng) {
      const hw = calcHighwayDistance(p.lat, p.lng);
      p.highway_dist_m = hw.distM;
      p.nearest_highway_name = hw.nearestRoad;
      const mrt = findNearestMrt(p.lat, p.lng);
      p.mrt_station_nearest = mrt.label;
      if (!p.liquefaction_risk) p.liquefaction_risk = (p.city_district === '新北市三重區' || p.city_district === '台北市大同區') ? '中潛勢' : '低潛勢';
      if (!p.flood_risk) p.flood_risk = '無淹水風險';
    }

    // 硬性門檻檢核
    const rejects = [];
    if (TARGET_DISTRICTS.indexOf(p.city_district) === -1) rejects.push(`非目標區域（${p.city_district}）`);
    if (p.city_district === '台北市大同區' && p.lat && p.lng) {
      const d = haversineDistM(Number(p.lat), Number(p.lng), DAQIAOTOU_CENTER.lat, DAQIAOTOU_CENTER.lng);
      if (d > DAQIAOTOU_CENTER.radiusM) rejects.push(`超出大橋頭1.2km範圍（${Math.round(d)}m）`);
    }
    if (Number(p.house_age) > 25) rejects.push(`屋齡超過25年（${p.house_age}年）`);
    if (indoorPing > 0 && (indoorPing < 19.5 || indoorPing > 30.5)) rejects.push(`室內實坪不符（${indoorPing}坪）`);
    if (p.highway_dist_m !== undefined && p.highway_dist_m !== '' && Number(p.highway_dist_m) < 50) {
      rejects.push(`距高架/國道 ${p.highway_dist_m}m (<50m)`);
    }

    if (rejects.length > 0 && (!p.status || p.status === '新收錄待篩')) {
      p.status = '已淘汰';
      p.reject_reason = rejects.join('；');
    } else if (!p.status) {
      p.status = '新收錄待篩';
    }

    // 100 分評分模型
    let scorePrice = 15;
    const r = Number(p.price_to_lvr_ratio) || 0;
    if (r > 0) {
      if (r <= 95) scorePrice = 30;
      else if (r <= 100) scorePrice = Math.round(30 - ((r - 95) / 5) * 8);
      else if (r <= 105) scorePrice = Math.round(22 - ((r - 100) / 5) * 7);
      else if (r < 115) scorePrice = Math.round(15 - ((r - 105) / 10) * 10);
      else scorePrice = 5;
    }

    let scoreLocation = 0;
    const mrtM = String(p.mrt_station_nearest || '').match(/(\d+)\s*m/);
    const mrtDist = mrtM ? Number(mrtM[1]) : 9999;
    if (mrtDist <= 500) scoreLocation += 15;
    else if (mrtDist <= 800) scoreLocation += 10;
    else if (mrtDist <= 1200) scoreLocation += 5;

    const cm = Number(p.commute_mins) || 0;
    if (cm > 0) scoreLocation += cm <= 30 ? 10 : cm <= 45 ? 6 : 2;
    else scoreLocation += 5;

    let scoreCondition = 0;
    if (publicRatio > 0 && publicRatio <= 32) scoreCondition += 8;
    else if (publicRatio <= 35) scoreCondition += 4;
    if (Number(p.house_age) === -1 || (Number(p.house_age) >= 0 && Number(p.house_age) <= 10)) scoreCondition += 7;
    else if (Number(p.house_age) <= 18) scoreCondition += 4;
    if (p.parking_type === '坡道平面') scoreCondition += 5;
    else if (p.parking_type === '坡道機械') scoreCondition += 2;
    const extra = typeof p.extra_json === 'string' ? (() => { try { return JSON.parse(p.extra_json); } catch { return {}; } })() : (p.extra_json || {});
    if (extra.double_bath_window) scoreCondition += 5;
    else if (String(p.layout || '').includes('2衛')) scoreCondition += 3;

    let scoreEnv = 0;
    const hwD = Number(p.highway_dist_m);
    if (!isNaN(hwD)) scoreEnv += hwD > 150 ? 10 : hwD >= 50 ? 5 : 0;
    if (p.liquefaction_risk === '低潛勢' && p.flood_risk === '無淹水風險') scoreEnv += 10;
    else if (p.liquefaction_risk === '中潛勢' && p.flood_risk === '無淹水風險') scoreEnv += 6;
    else scoreEnv += 2;

    p.score_breakdown = { price: scorePrice, location: scoreLocation, condition: scoreCondition, env: scoreEnv };
    p.score_total = Math.min(100, scorePrice + scoreLocation + scoreCondition + scoreEnv);

    // 自動標籤
    const tags = [];
    if (r > 0 && r < 100) tags.push('低於實登');
    if (Number(p.price_diff_total) < 0) tags.push('降價物件');
    if (publicRatio > 0 && publicRatio <= 32) tags.push('低公設比');
    if (mrtDist <= 600) tags.push(`近捷運${mrtDist}m`);
    if ((indoorPing >= 19.5 && indoorPing < 20) || (indoorPing > 30 && indoorPing <= 30.5)) tags.push('實坪邊界緩衝');
    if (p.est_down_payment > cashDeposit) tags.push(`自備缺口${Math.round(p.est_down_payment - cashDeposit)}萬`);
    if (p.first_seen_at && (Date.now() - new Date(p.first_seen_at).getTime()) <= 7 * 86400000) tags.push('本週新上架');
    p.auto_tags = tags.join(',');

    return p;
  }

  function detectPlatform(url) {
    const u = String(url || '').toLowerCase();
    if (u.includes('591.com.tw')) return '591';
    if (u.includes('leju.com.tw')) return '樂居';
    if (u.includes('sinyi.com.tw')) return '信義';
    if (u.includes('yungching.com.tw')) return '永慶';
    if (u.includes('housefun.com.tw')) return '好房網';
    if (u.includes('hbhousing.com.tw')) return '住商';
    if (u.includes('twhg.com.tw')) return '台灣房屋';
    return '手動匯入';
  }

  /**
   * 智慧純文字解析器：使用者貼上 591/樂居/永慶 網頁文字時自動擷取欄位
   */
  function parsePastedText(text) {
    const out = {};
    const t = String(text || '');
    const dist = t.match(/(新北|台北|臺北|桃園)市?\s*(三重|新莊|板橋|蘆竹|大同)區/);
    if (dist) out.city_district = dist[1].replace('臺', '台') + '市' + dist[2] + '區';
    const price = t.match(/(\d{3,4}(?:\.\d+)?)\s*萬/);
    if (price) out.total_price_min = Number(price[1]);
    const totalP = t.match(/(?:權狀|建坪|總坪數|坪數)[^\d]{0,6}(\d{2,3}(?:\.\d+)?)\s*坪/);
    if (totalP) out.total_ping = Number(totalP[1]);
    const mainP = t.match(/主建物[^\d]{0,6}(\d{1,2}(?:\.\d+)?)\s*坪/);
    if (mainP) out.main_ping = Number(mainP[1]);
    const subP = t.match(/附屬建物[^\d]{0,6}(\d{1,2}(?:\.\d+)?)\s*坪/);
    if (subP) out.sub_ping = Number(subP[1]);
    const layout = t.match(/(\d房\d廳\d衛)/);
    if (layout) out.layout = layout[1];
    const floor = t.match(/(\d{1,2})\s*[F樓]\s*\/\s*(\d{1,2})\s*[F樓]/i);
    if (floor) out.floor_info = `${floor[1]}F/${floor[2]}F`;
    const age = t.match(/屋齡[^\d]{0,4}(\d{1,2}(?:\.\d+)?)\s*年/);
    if (age) out.house_age = Number(age[1]);
    if (/預售/.test(t)) { out.building_type = '預售屋'; out.house_age = -1; }
    if (/坡道平面|坡平/.test(t)) { out.has_parking = true; out.parking_type = '坡道平面'; }
    else if (/坡道機械|坡機/.test(t)) { out.has_parking = true; out.parking_type = '坡道機械'; }
    else if (/無車位/.test(t)) { out.has_parking = false; out.parking_type = '無車位'; }
    return out;
  }

  // === 預設示範資料（讓使用者開箱即用體驗所有功能）===
  function seedDemoData(cfg) {
    const now = Date.now();
    const day = 86400000;
    const rawProps = [
      {
        prop_id: 'PROP-20261210-1001',
        status: '有興趣追蹤',
        city_district: '新北市三重區',
        community_name: '冠德天漾',
        address_raw: '新北市三重區重新路四段',
        lat: 25.0586, lng: 121.4875,
        total_price_min: 2380, total_price_max: 2450,
        has_parking: true, parking_type: '坡道平面', parking_price: 230, parking_estimated: false,
        total_ping: 43.2, main_ping: 22.8, sub_ping: 2.6, parking_ping: 9.2,
        layout: '3房2廳2衛', floor_info: '10F/19F', building_type: '電梯大樓', house_age: 8,
        orientation: '座北朝南', decoration_level: '簡易裝潢', mgmt_fee_monthly: 3200,
        commute_mins: 28, reno_budget_est: 185,
        source_platforms: '591, 樂居, 永慶', source_count: 3,
        primary_url: 'https://sale.591.com.tw/home/house/detail/demo-1001',
        first_seen_at: new Date(now - 5 * day).toISOString(), first_price: 2480, price_diff_total: -100, relist_count: 0,
        extra_json: JSON.stringify({ double_bath_window: true, builder: '冠德建設', elevator_ratio: '1層4戶2梯' })
      },
      {
        prop_id: 'PROP-20261212-1002',
        status: '已約看房',
        city_district: '新北市新莊區',
        community_name: '頭前蒔光',
        address_raw: '新北市新莊區福美街',
        lat: 25.0522, lng: 121.4608,
        total_price_min: 2290, total_price_max: 2290,
        has_parking: true, parking_type: '坡道平面', parking_price: 210, parking_estimated: true,
        total_ping: 42.5, main_ping: 21.6, sub_ping: 2.4, parking_ping: 9.0,
        layout: '3房2廳2衛', floor_info: '8F/15F', building_type: '電梯大樓', house_age: 9,
        orientation: '座南朝北', decoration_level: '標準配備', mgmt_fee_monthly: 2950,
        commute_mins: 33, reno_budget_est: 180,
        source_platforms: '信義, 樂居', source_count: 2,
        primary_url: 'https://www.sinyi.com.tw/buy/house/demo-1002',
        first_seen_at: new Date(now - 3 * day).toISOString(), first_price: 2350, price_diff_total: -60, relist_count: 0,
        extra_json: JSON.stringify({ double_bath_window: true, elevator_ratio: '1層4戶2梯' })
      },
      {
        prop_id: 'PROP-20261214-1003',
        status: '新收錄待篩',
        city_district: '新北市板橋區',
        community_name: '江翠水岸晴空',
        address_raw: '新北市板橋區華江一路',
        lat: 25.0322, lng: 121.4662,
        total_price_min: 2580, total_price_max: 2650,
        has_parking: true, parking_type: '坡道平面', parking_price: 250, parking_estimated: false,
        total_ping: 41.8, main_ping: 20.5, sub_ping: 2.3, parking_ping: 8.8,
        layout: '3房2廳2衛', floor_info: '12F/22F', building_type: '電梯大樓', house_age: 4,
        orientation: '座西朝東', decoration_level: '精美裝潢', mgmt_fee_monthly: 3600,
        commute_mins: 26, reno_budget_est: 150,
        source_platforms: '591, 永慶', source_count: 2,
        primary_url: 'https://buy.yungching.com.tw/house/demo-1003',
        first_seen_at: new Date(now - 2 * day).toISOString(), first_price: 2580, price_diff_total: 0, relist_count: 0,
        extra_json: JSON.stringify({ double_bath_window: false, elevator_ratio: '1層6戶2梯' })
      },
      {
        prop_id: 'PROP-20261209-1004',
        status: '已現場看',
        city_district: '桃園市蘆竹區',
        community_name: '山鼻森悅',
        address_raw: '桃園市蘆竹區山鼻一路',
        lat: 25.0802, lng: 121.2868,
        total_price_min: 1580, total_price_max: 1580,
        has_parking: true, parking_type: '坡道平面', parking_price: 180, parking_estimated: false,
        total_ping: 44.0, main_ping: 23.4, sub_ping: 2.8, parking_ping: 9.5,
        layout: '3房2廳2衛', floor_info: '7F/14F', building_type: '預售屋', house_age: -1, est_completion: '2028-06',
        orientation: '座北朝南', decoration_level: '標準配備', mgmt_fee_monthly: 2600,
        commute_mins: 44, reno_budget_est: 165,
        source_platforms: '樂居', source_count: 1,
        primary_url: 'https://www.leju.com.tw/page_search_result?demo-1004',
        first_seen_at: new Date(now - 6 * day).toISOString(), first_price: 1580, price_diff_total: 0, relist_count: 0,
        extra_json: JSON.stringify({ double_bath_window: true, elevator_ratio: '1層4戶2梯' })
      },
      {
        prop_id: 'PROP-20261215-1005',
        status: '新收錄待篩',
        city_district: '台北市大同區',
        community_name: '大橋頭朗月',
        address_raw: '台北市大同區延平北路三段',
        lat: 25.0648, lng: 121.5122,
        total_price_min: 2680, total_price_max: 2720,
        has_parking: false, parking_type: '無車位', parking_price: 0, parking_estimated: false,
        total_ping: 30.8, main_ping: 19.2, sub_ping: 2.1, parking_ping: 0,
        layout: '2房2廳1衛', floor_info: '6F/12F', building_type: '電梯華廈', house_age: 11,
        orientation: '座南朝北', decoration_level: '簡易裝潢', mgmt_fee_monthly: 2800,
        commute_mins: 22, reno_budget_est: 190,
        source_platforms: '591, 信義', source_count: 2,
        primary_url: 'https://sale.591.com.tw/home/house/detail/demo-1005',
        first_seen_at: new Date(now - 1 * day).toISOString(), first_price: 2720, price_diff_total: -40, relist_count: 0,
        extra_json: JSON.stringify({ double_bath_window: false, elevator_ratio: '1層3戶1梯' })
      },
      {
        prop_id: 'PROP-20261215-1006',
        status: '新收錄待篩', // 將由 50m 高架檢測自動淘汰！
        city_district: '新北市三重區',
        community_name: '高架第一排景觀宅（測試自動排除）',
        address_raw: '新北市三重區台64線旁',
        lat: 25.0604, lng: 121.4693,
        total_price_min: 2150, total_price_max: 2150,
        has_parking: true, parking_type: '坡道機械', parking_price: 150, parking_estimated: false,
        total_ping: 39.0, main_ping: 20.8, sub_ping: 2.2, parking_ping: 6.5,
        layout: '3房2廳2衛', floor_info: '5F/14F', building_type: '電梯大樓', house_age: 12,
        orientation: '座東朝西', decoration_level: '標準配備', mgmt_fee_monthly: 2400,
        commute_mins: 32, reno_budget_est: 180,
        source_platforms: '591', source_count: 1,
        primary_url: 'https://sale.591.com.tw/home/house/detail/demo-1006',
        first_seen_at: new Date(now - 1 * day).toISOString(), first_price: 2150, price_diff_total: 0, relist_count: 0,
        extra_json: '{}'
      }
    ];

    const evaluated = rawProps.map((p) => evaluateProperty(p, cfg));
    const listings = [
      { raw_id: 'RAW-1001-A', prop_id: 'PROP-20261210-1001', platform: '591', url: 'https://sale.591.com.tw/home/house/detail/demo-1001', agent_name: '陳小明（591）', listed_price: 2380, listed_date: new Date(now - 5 * day).toISOString(), last_checked_at: new Date(now).toISOString(), is_active: true },
      { raw_id: 'RAW-1001-B', prop_id: 'PROP-20261210-1001', platform: '樂居', url: 'https://www.leju.com.tw/demo-1001', agent_name: '樂居刊登', listed_price: 2420, listed_date: new Date(now - 5 * day).toISOString(), last_checked_at: new Date(now).toISOString(), is_active: true },
      { raw_id: 'RAW-1001-C', prop_id: 'PROP-20261210-1001', platform: '永慶', url: 'https://buy.yungching.com.tw/demo-1001', agent_name: '永慶三重店', listed_price: 2450, listed_date: new Date(now - 4 * day).toISOString(), last_checked_at: new Date(now).toISOString(), is_active: true },
      { raw_id: 'RAW-1002-A', prop_id: 'PROP-20261212-1002', platform: '信義', url: 'https://www.sinyi.com.tw/buy/house/demo-1002', agent_name: '信義頭前店', listed_price: 2290, listed_date: new Date(now - 3 * day).toISOString(), last_checked_at: new Date(now).toISOString(), is_active: true },
      { raw_id: 'RAW-1002-B', prop_id: 'PROP-20261212-1002', platform: '樂居', url: 'https://www.leju.com.tw/demo-1002', agent_name: '樂居精選', listed_price: 2350, listed_date: new Date(now - 3 * day).toISOString(), last_checked_at: new Date(now).toISOString(), is_active: true }
    ];
    const history = [
      { history_id: 'HIST-1', prop_id: 'PROP-20261210-1001', platform: '591', event_type: '首次收錄', old_price: 2480, new_price: 2480, diff_amount: 0, diff_percent: 0, recorded_at: new Date(now - 5 * day).toISOString() },
      { history_id: 'HIST-2', prop_id: 'PROP-20261210-1001', platform: '591', event_type: '降價', old_price: 2480, new_price: 2420, diff_amount: -60, diff_percent: -2.42, recorded_at: new Date(now - 3 * day).toISOString() },
      { history_id: 'HIST-3', prop_id: 'PROP-20261210-1001', platform: '591', event_type: '降價', old_price: 2420, new_price: 2380, diff_amount: -40, diff_percent: -1.65, recorded_at: new Date(now - 1 * day).toISOString() },
      { history_id: 'HIST-4', prop_id: 'PROP-20261212-1002', platform: '信義', event_type: '首次收錄', old_price: 2350, new_price: 2350, diff_amount: 0, diff_percent: 0, recorded_at: new Date(now - 3 * day).toISOString() },
      { history_id: 'HIST-5', prop_id: 'PROP-20261212-1002', platform: '信義', event_type: '降價', old_price: 2350, new_price: 2290, diff_amount: -60, diff_percent: -2.55, recorded_at: new Date(now - 1 * day).toISOString() }
    ];
    const notes = [
      {
        note_id: 'NOTE-1004-1',
        prop_id: 'PROP-20261209-1004',
        view_date: '2026-12-13',
        weather_condition: '晴天',
        lighting_score: 5,
        ventilation_score: 4,
        noise_score: 5,
        water_leak_check: '無異常',
        west_sun_exposure: '無',
        elevator_ratio: '1層4戶2梯',
        pros: '重劃區街廓整齊、步行到山鼻站約5分鐘、室內實坪26坪格局方正',
        cons: '周邊餐飲機能仍在發展中，往信義區通勤約44分鐘',
        media_folder_url: '',
        overall_verdict: '總價與月付壓力最輕鬆，列入前二候選'
      }
    ];

    localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(evaluated));
    localStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(listings));
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history));
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
    return evaluated;
  }

  function getGasUrl() {
    return (localStorage.getItem(STORAGE_KEYS.GAS_URL) || '').trim();
  }

  function setGasUrl(url) {
    localStorage.setItem(STORAGE_KEYS.GAS_URL, String(url || '').trim());
  }

  function getConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.CONFIG) || 'null');
      return saved ? { ...DEFAULT_CONFIG, ...saved } : { ...DEFAULT_CONFIG };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfigLocal(patch) {
    const merged = { ...getConfig(), ...patch };
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(merged));
    // 本機模式重算所有物件
    const props = getLocalProperties().map((p) => evaluateProperty(p, merged));
    localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(props));
    return merged;
  }

  function getLocalProperties() {
    const raw = localStorage.getItem(STORAGE_KEYS.PROPERTIES);
    if (!raw) return seedDemoData(getConfig());
    try {
      return JSON.parse(raw);
    } catch {
      return seedDemoData(getConfig());
    }
  }

  function genId(prefix) {
    const d = new Date();
    const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
    return `${prefix}-${ymd}-${Math.floor(1000 + Math.random() * 9000)}`;
  }

  // === 統一 API 呼叫層（自動切換 GAS 正式模式 / 本機展示模式）===
  const Api = {
    isLiveGas() {
      return /^https:\/\/script\.google\.com\//.test(getGasUrl());
    },

    async getProperties(filters = {}) {
      if (this.isLiveGas()) {
        const qs = new URLSearchParams({ action: 'getProperties', ...filters }).toString();
        const res = await fetch(`${getGasUrl()}?${qs}`);
        return await res.json();
      }
      let list = getLocalProperties();
      if (filters.district && filters.district !== '全部') list = list.filter((p) => p.city_district === filters.district);
      if (filters.status && filters.status !== '全部') list = list.filter((p) => p.status === filters.status);
      else if (!filters.include_excluded) list = list.filter((p) => p.status !== '已淘汰' && p.status !== '已下架');
      if (Number(filters.max_price) > 0) list = list.filter((p) => Number(p.total_price_min) <= Number(filters.max_price));
      return { ok: true, properties: list };
    },

    async getPropertyDetail(propId) {
      if (this.isLiveGas()) {
        const res = await fetch(`${getGasUrl()}?action=getPropertyDetail&prop_id=${encodeURIComponent(propId)}`);
        return await res.json();
      }
      const props = getLocalProperties();
      const property = props.find((p) => p.prop_id === propId);
      const listings = JSON.parse(localStorage.getItem(STORAGE_KEYS.LISTINGS) || '[]').filter((r) => r.prop_id === propId);
      const history = JSON.parse(localStorage.getItem(STORAGE_KEYS.HISTORY) || '[]').filter((h) => h.prop_id === propId);
      const notes = JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTES) || '[]').filter((n) => n.prop_id === propId);
      return { ok: !!property, property, listings, history, notes };
    },

    async importUrl(url, manualOverride = null) {
      if (this.isLiveGas()) {
        const res = await fetch(getGasUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'importUrl', url, manual_override_json: manualOverride })
        });
        return await res.json();
      }
      // 本機模式：若尚未提供手動補欄，提示半自動表單（因瀏覽器 CORS 無法直接抓 591/樂居）
      const platform = detectPlatform(url);
      if (!manualOverride || !manualOverride.total_price_min || !manualOverride.city_district) {
        return {
          ok: false,
          needs_manual: true,
          message: '本機模式無法跨網域直接抓取房源 HTML，請貼上網頁文字或填寫核心欄位（連線 GAS 後支援自動抓取）',
          partial_data: { url, platform, ...(manualOverride || {}) }
        };
      }
      const cfg = getConfig();
      const props = getLocalProperties();
      const listings = JSON.parse(localStorage.getItem(STORAGE_KEYS.LISTINGS) || '[]');
      const history = JSON.parse(localStorage.getItem(STORAGE_KEYS.HISTORY) || '[]');
      const cand = { ...manualOverride, url, platform };
      const dup = findDuplicate(cand, props);
      const nowIso = new Date().toISOString();

      if (dup) {
        const target = dup.property;
        listings.push({
          raw_id: genId('RAW'), prop_id: target.prop_id, platform, url,
          agent_name: cand.agent_name || `${platform}刊登`, listed_price: Number(cand.total_price_min),
          listed_date: nowIso, last_checked_at: nowIso, is_active: true
        });
        const propListings = listings.filter((l) => l.prop_id === target.prop_id && l.is_active);
        const prices = propListings.map((l) => Number(l.listed_price)).filter((n) => n > 0);
        const newMin = Math.min(...prices), newMax = Math.max(...prices);
        if (newMin < Number(target.total_price_min)) {
          history.push({
            history_id: genId('HIST'), prop_id: target.prop_id, platform, event_type: '降價',
            old_price: target.total_price_min, new_price: newMin,
            diff_amount: Number((newMin - target.total_price_min).toFixed(1)),
            diff_percent: Number((((newMin - target.total_price_min) / target.total_price_min) * 100).toFixed(2)),
            recorded_at: nowIso
          });
        }
        const platforms = [...new Set(propListings.map((l) => l.platform))];
        const updated = evaluateProperty({
          ...target,
          total_price_min: newMin, total_price_max: newMax,
          source_platforms: platforms.join(', '), source_count: propListings.length,
          price_diff_total: Number((newMin - (Number(target.first_price) || newMin)).toFixed(1))
        }, cfg);
        const idx = props.findIndex((p) => p.prop_id === target.prop_id);
        props[idx] = updated;
        localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(props));
        localStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(listings));
        localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history));
        return { ok: true, merged: true, similarity_score: dup.similarityScore, property: updated };
      }

      const propId = genId('PROP');
      const newProp = evaluateProperty({
        prop_id: propId, status: '新收錄待篩', reject_reason: '',
        ...cand,
        total_price_max: Number(cand.total_price_min),
        source_platforms: platform, source_count: 1, primary_url: url,
        first_seen_at: nowIso, first_price: Number(cand.total_price_min), price_diff_total: 0, relist_count: 0
      }, cfg);
      props.unshift(newProp);
      listings.push({
        raw_id: genId('RAW'), prop_id: propId, platform, url,
        agent_name: cand.agent_name || `${platform}刊登`, listed_price: Number(cand.total_price_min),
        listed_date: nowIso, last_checked_at: nowIso, is_active: true
      });
      history.push({
        history_id: genId('HIST'), prop_id: propId, platform, event_type: '首次收錄',
        old_price: Number(cand.total_price_min), new_price: Number(cand.total_price_min),
        diff_amount: 0, diff_percent: 0, recorded_at: nowIso
      });
      localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(props));
      localStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(listings));
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history));
      return { ok: true, merged: false, property: newProp };
    },

    async updateStatus(propId, status, rejectReason = '') {
      if (this.isLiveGas()) {
        const res = await fetch(getGasUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'updateStatus', prop_id: propId, status, reject_reason: rejectReason })
        });
        return await res.json();
      }
      const props = getLocalProperties();
      const idx = props.findIndex((p) => p.prop_id === propId);
      if (idx === -1) return { ok: false, error: '找不到物件' };
      props[idx].status = status;
      props[idx].reject_reason = rejectReason;
      localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(props));
      return { ok: true, property: props[idx] };
    },

    async saveViewingNote(propId, notePayload) {
      if (this.isLiveGas()) {
        const res = await fetch(getGasUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'saveViewingNote', prop_id: propId, note_payload: notePayload })
        });
        return await res.json();
      }
      const notes = JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTES) || '[]');
      const note = { note_id: genId('NOTE'), prop_id: propId, ...notePayload };
      notes.unshift(note);
      localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));

      const props = getLocalProperties();
      const idx = props.findIndex((p) => p.prop_id === propId);
      if (idx !== -1) {
        if (['新收錄待篩', '有興趣追蹤', '已約看房'].includes(props[idx].status)) props[idx].status = '已現場看';
        const avg = (Number(note.lighting_score) + Number(note.ventilation_score) + Number(note.noise_score)) / 3;
        const base = evaluateProperty(props[idx], getConfig());
        base.score_total = Math.max(0, Math.min(100, base.score_total + Math.round((avg - 3) * 3)));
        props[idx] = base;
        localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(props));
      }
      return { ok: true, note_id: note.note_id, property: props[idx] };
    },

    async syncCalculator(propId, toolType, value) {
      if (this.isLiveGas()) {
        const res = await fetch(getGasUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'syncCalculator', prop_id: propId, tool_type: toolType, value })
        });
        return await res.json();
      }
      const props = getLocalProperties();
      const idx = props.findIndex((p) => p.prop_id === propId);
      if (idx === -1) return { ok: false, error: '找不到物件' };
      if (toolType === 'commute') props[idx].commute_mins = Number(value);
      if (toolType === 'reno') props[idx].reno_budget_est = Number(value);
      props[idx] = evaluateProperty(props[idx], getConfig());
      localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(props));
      return { ok: true, property: props[idx] };
    },

    async triggerWeeklyReport(dryRun = true) {
      if (this.isLiveGas()) {
        const res = await fetch(getGasUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'triggerWeeklyReport', dry_run: dryRun })
        });
        return await res.json();
      }
      const props = getLocalProperties();
      const sevenDays = Date.now() - 7 * 86400000;
      const newList = props.filter((p) => p.first_seen_at && new Date(p.first_seen_at).getTime() >= sevenDays);
      const dropCount = props.filter((p) => Number(p.price_diff_total) < 0).length;
      const hwExcluded = newList.filter((p) => p.status === '已淘汰' && String(p.reject_reason || '').includes('50m')).length;
      const top5 = props.filter((p) => p.status !== '已淘汰' && p.status !== '已下架').sort((a, b) => b.score_total - a.score_total).slice(0, 5);
      return {
        ok: true,
        dry_run: true,
        summary: {
          date: new Date().toLocaleDateString('zh-TW'),
          newCount: newList.length,
          dropCount,
          highwayExcludedCount: hwExcluded,
          top5
        }
      };
    },

    resetDemoData() {
      return seedDemoData(getConfig());
    }
  };

  return {
    TARGET_DISTRICTS,
    STATUS_OPTIONS,
    HIGHWAY_POLYLINES,
    MRT_STATIONS,
    DAQIAOTOU_CENTER,
    getGasUrl,
    setGasUrl,
    getConfig,
    saveConfigLocal,
    wgs84ToTwd97,
    haversineDistM,
    calcHighwayDistance,
    findNearestMrt,
    calcMonthlyMortgage,
    evaluateProperty,
    parsePastedText,
    detectPlatform,
    Api
  };
})();
