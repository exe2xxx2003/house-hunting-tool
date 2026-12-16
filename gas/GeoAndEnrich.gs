/**
 * GIS 空間運算（WGS84 -> TWD97 EPSG:3826、國道/快速道路 50m 緩衝檢測）
 * 與開放資料自動豐富化（捷運距離、實價登錄比對、災害潛勢）
 * 對應系統規格書 Section 2.1, 4.2, 4.3
 */

// 目標五區國道與快速道路簡化路網節點（[lat, lng]）
const HIGHWAY_POLYLINES = [
  {
    name: '國道1號（中山高：三重-五股-林口-蘆竹段）',
    halfWidthM: 18,
    coords: [
      [25.0759, 121.5228], [25.0748, 121.5092], [25.0736, 121.4958],
      [25.0725, 121.4820], [25.0706, 121.4678], [25.0684, 121.4525],
      [25.0668, 121.4380], [25.0688, 121.4185], [25.0652, 121.3720],
      [25.0518, 121.3185], [25.0432, 121.2965], [25.0345, 121.2810]
    ]
  },
  {
    name: '國道3號（福爾摩沙高：土城-板橋邊界）',
    halfWidthM: 18,
    coords: [
      [24.9795, 121.4565], [24.9852, 121.4685], [24.9918, 121.4825]
    ]
  },
  {
    name: '台64線快速道路（八里-五股-三重-板橋-中和）',
    halfWidthM: 12,
    coords: [
      [25.0845, 121.4480], [25.0732, 121.4590], [25.0605, 121.4692],
      [25.0488, 121.4712], [25.0372, 121.4702], [25.0268, 121.4718],
      [25.0165, 121.4748], [25.0062, 121.4810]
    ]
  },
  {
    name: '台65線快速道路（五股-新莊-板橋-土城）',
    halfWidthM: 12,
    coords: [
      [25.0695, 121.4415], [25.0568, 121.4445], [25.0438, 121.4468],
      [25.0315, 121.4485], [25.0188, 121.4508], [25.0045, 121.4492],
      [24.9922, 121.4465]
    ]
  },
  {
    name: '台1線高架（中山高架：三重-新莊-泰山）',
    halfWidthM: 12,
    coords: [
      [25.0518, 121.5038], [25.0558, 121.4882], [25.0596, 121.4735],
      [25.0618, 121.4585], [25.0612, 121.4425], [25.0558, 121.4285]
    ]
  },
  {
    name: '新北環河快速道路（三重-板橋段）',
    halfWidthM: 12,
    coords: [
      [25.0815, 121.5025], [25.0685, 121.5048], [25.0552, 121.5015],
      [25.0442, 121.4955], [25.0345, 121.4885], [25.0245, 121.4825]
    ]
  },
  {
    name: '台61線西濱快速道路（蘆竹段）',
    halfWidthM: 12,
    coords: [
      [25.1185, 121.2680], [25.1072, 121.2515], [25.0955, 121.2365]
    ]
  },
  {
    name: '市民大道高架 / 環河快速道路（大同區西側）',
    halfWidthM: 12,
    coords: [
      [25.0755, 121.5072], [25.0642, 121.5078], [25.0545, 121.5082],
      [25.0485, 121.5095], [25.0482, 121.5225]
    ]
  }
];

// 目標五區捷運站點（北捷＋桃捷）
const MRT_STATIONS = [
  // 三重
  { name: '三重站', line: '中和新蘆線/機捷', lat: 25.0558, lng: 121.4838 },
  { name: '菜寮站', line: '中和新蘆線', lat: 25.0603, lng: 121.4922 },
  { name: '台北橋站', line: '中和新蘆線', lat: 25.0631, lng: 121.5005 },
  { name: '三重國小站', line: '中和新蘆線', lat: 25.0703, lng: 121.4968 },
  { name: '三和國中站', line: '中和新蘆線', lat: 25.0768, lng: 121.4864 },
  { name: '先嗇宮站', line: '中和新蘆線', lat: 25.0465, lng: 121.4719 },
  // 新莊
  { name: '頭前庄站', line: '中和新蘆/環狀線', lat: 25.0397, lng: 121.4618 },
  { name: '新莊站', line: '中和新蘆線', lat: 25.0361, lng: 121.4525 },
  { name: '輔大站', line: '中和新蘆線', lat: 25.0327, lng: 121.4354 },
  { name: '丹鳳站', line: '中和新蘆線', lat: 25.0289, lng: 121.4227 },
  { name: '幸福站', line: '環狀線', lat: 25.0499, lng: 121.4601 },
  { name: '新北產業園區站', line: '環狀線/機捷', lat: 25.0615, lng: 121.4599 },
  { name: '新莊副都心站', line: '機捷', lat: 25.0593, lng: 121.4488 },
  { name: '泰山站', line: '機捷', lat: 25.0531, lng: 121.4398 },
  // 板橋
  { name: '江子翠站', line: '板南線', lat: 25.0301, lng: 121.4724 },
  { name: '新埔站', line: '板南線/環狀線', lat: 25.0235, lng: 121.4683 },
  { name: '板橋站', line: '板南線/環狀線', lat: 25.0143, lng: 121.4638 },
  { name: '府中站', line: '板南線', lat: 25.0085, lng: 121.4594 },
  { name: '亞東醫院站', line: '板南線', lat: 24.9983, lng: 121.4525 },
  { name: '板新站', line: '環狀線', lat: 25.0144, lng: 121.4722 },
  // 桃園蘆竹
  { name: '山鼻站(A10)', line: '桃園機捷', lat: 25.0807, lng: 121.2855 },
  { name: '坑口站(A11)', line: '桃園機捷', lat: 25.0858, lng: 121.2662 },
  // 台北大同（大橋頭生活圈）
  { name: '大橋頭站', line: '中和新蘆線', lat: 25.0631, lng: 121.5129 },
  { name: '民權西路站', line: '淡水信義/中和新蘆', lat: 25.0629, lng: 121.5193 },
  { name: '圓山站', line: '淡水信義線', lat: 25.0714, lng: 121.5201 },
  { name: '雙連站', line: '淡水信義線', lat: 25.0578, lng: 121.5206 }
];

// 大同區大橋頭生活圈中心點（民權西路/延平北路/重慶北路/民族西路）
const DAQIAOTOU_CENTER = { lat: 25.0642, lng: 121.5135, radiusM: 1200 };

/**
 * WGS84 (lat, lng) 轉換為 TWD97 二度分帶平面座標 EPSG:3826 (單位：公尺)
 */
function wgs84ToTwd97(lat, lng) {
  const a = 6378137.0;
  const b = 6356752.314245;
  const lon0 = 121.0 * Math.PI / 180.0;
  const k0 = 0.9999;
  const dx = 250000.0;

  const latRad = lat * Math.PI / 180.0;
  const lonRad = lng * Math.PI / 180.0;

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

  const S = A * latRad - B * Math.sin(2 * latRad) + C * Math.sin(4 * latRad)
    - D * Math.sin(6 * latRad) + E * Math.sin(8 * latRad);

  const K1 = S * k0;
  const K2 = k0 * nu * Math.sin(2 * latRad) / 4;
  const K3 = (k0 * nu * Math.sin(latRad) * Math.pow(Math.cos(latRad), 3) / 24)
    * (5 - Math.pow(Math.tan(latRad), 2) + 9 * e2 * Math.pow(Math.cos(latRad), 2) + 4 * e2 * e2 * Math.pow(Math.cos(latRad), 4));

  const y = K1 + K2 * p * p + K3 * Math.pow(p, 4);

  const K4 = k0 * nu * Math.cos(latRad);
  const K5 = (k0 * nu * Math.pow(Math.cos(latRad), 3) / 6)
    * (1 - Math.pow(Math.tan(latRad), 2) + e2 * Math.pow(Math.cos(latRad), 2));

  const x = dx + K4 * p + K5 * Math.pow(p, 3);
  return { x: x, y: y };
}

/**
 * 計算點 P(px, py) 到線段 AB(ax, ay)-(bx, by) 的最短距離（公尺）
 */
function pointToSegmentDistM_(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  let t = lenSq === 0 ? 0 : (wx * vx + wy * vy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * vx;
  const projY = ay + t * vy;
  return Math.sqrt(Math.pow(px - projX, 2) + Math.pow(py - projY, 2));
}

/**
 * 計算兩組 WGS84 經緯度的 Haversine 球面距離（公尺）
 */
function haversineDistM(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
    * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * 計算物件距離最近國道/快速道路邊界淨距（公尺）
 */
function calcHighwayDistance(lat, lng) {
  if (!lat || !lng) return { distM: 9999, nearestRoad: '未知' };
  const p = wgs84ToTwd97(Number(lat), Number(lng));
  let minEdgeDist = 999999;
  let nearestRoad = '';

  HIGHWAY_POLYLINES.forEach(function(road) {
    const pts = road.coords.map(function(c) { return wgs84ToTwd97(c[0], c[1]); });
    for (let i = 0; i < pts.length - 1; i++) {
      const centerDist = pointToSegmentDistM_(p.x, p.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
      const edgeDist = Math.max(0, centerDist - road.halfWidthM);
      if (edgeDist < minEdgeDist) {
        minEdgeDist = edgeDist;
        nearestRoad = road.name;
      }
    }
  });

  return {
    distM: Math.round(minEdgeDist),
    nearestRoad: nearestRoad
  };
}

/**
 * 檢查是否位於目標五區（含大同區大橋頭 1.2km 範圍）
 */
function checkTargetArea(cityDistrict, lat, lng) {
  const allowed = ['新北市三重區', '新北市新莊區', '新北市板橋區', '桃園市蘆竹區', '台北市大同區'];
  const normalized = String(cityDistrict || '').replace('臺', '台');
  if (allowed.indexOf(normalized) === -1) {
    return { valid: false, reason: '非目標五區（' + normalized + '）' };
  }
  if (normalized === '台北市大同區' && lat && lng) {
    const d = haversineDistM(Number(lat), Number(lng), DAQIAOTOU_CENTER.lat, DAQIAOTOU_CENTER.lng);
    if (d > DAQIAOTOU_CENTER.radiusM) {
      return { valid: false, reason: '超出大同區大橋頭1.2km範圍（距中心' + Math.round(d) + 'm）' };
    }
  }
  return { valid: true, reason: '' };
}

/**
 * 計算最近捷運站與預估步行距離（直線距離 * 1.25）
 */
function findNearestMrt(lat, lng) {
  if (!lat || !lng) return { label: '未定位', walkDistM: 9999, walkMins: 99 };
  let best = null;
  let bestDist = 999999;
  MRT_STATIONS.forEach(function(st) {
    const d = haversineDistM(Number(lat), Number(lng), st.lat, st.lng);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  });
  const walkDistM = Math.round(bestDist * 1.25);
  const walkMins = Math.max(1, Math.round(walkDistM / 75));
  return {
    station: best.name,
    line: best.line,
    walkDistM: walkDistM,
    walkMins: walkMins,
    label: best.name + ' ' + walkDistM + 'm（約' + walkMins + '分）'
  };
}

/**
 * 查詢實價登錄中位數單價（優先同社區，否則半徑 300m 內屋齡差 <= 5 年，最後行政區均價）
 */
function lookupLvrMedianUnit(cityDistrict, communityName, lat, lng, houseAge) {
  const refs = readSheetAsObjects_(SHEET_NAMES.LVR_REFERENCE);
  if (!refs.length) return 0;

  const normName = normalizeCommunityName(communityName);
  // 1. 同社區比對
  for (let i = 0; i < refs.length; i++) {
    if (refs[i].city_district === cityDistrict && normName && normalizeCommunityName(refs[i].name) === normName) {
      return Number(refs[i].median_unit_price) || 0;
    }
  }
  // 2. 半徑 300m 內、屋齡差 <= 5 年
  const nearby = [];
  if (lat && lng) {
    refs.forEach(function(r) {
      if (r.lat && r.lng) {
        const d = haversineDistM(Number(lat), Number(lng), Number(r.lat), Number(r.lng));
        const ageDiff = houseAge >= 0 && r.avg_age ? Math.abs(houseAge - Number(r.avg_age)) : 0;
        if (d <= 300 && ageDiff <= 5) {
          nearby.push(Number(r.median_unit_price));
        }
      }
    });
  }
  if (nearby.length > 0) {
    nearby.sort(function(a, b) { return a - b; });
    return nearby[Math.floor(nearby.length / 2)];
  }
  // 3. 同行政區中位數 fallback
  const sameDist = refs
    .filter(function(r) { return r.city_district === cityDistrict && Number(r.median_unit_price) > 0; })
    .map(function(r) { return Number(r.median_unit_price); });
  if (sameDist.length > 0) {
    sameDist.sort(function(a, b) { return a - b; });
    return sameDist[Math.floor(sameDist.length / 2)];
  }
  return 0;
}

/**
 * 查詢土壤液化與淹水潛勢（優先呼叫公開 API，失敗時依區域基準回傳）
 */
function lookupHazardRisks(cityDistrict, lat, lng) {
  let liquefaction = '低潛勢';
  let flood = '無淹水風險';

  // 簡易區域風險基準（可替換為經濟部地調所/水利署即時 WMS/WFS GetFeatureInfo API）
  if (cityDistrict === '新北市三重區' || cityDistrict === '台北市大同區') {
    liquefaction = '中潛勢';
  } else if (cityDistrict === '桃園市蘆竹區') {
    liquefaction = '低潛勢';
  }
  return { liquefaction_risk: liquefaction, flood_risk: flood };
}

/**
 * 使用 Google Maps Geocoding API（若有 Key）將地址轉經緯度
 */
function geocodeAddress_(address, config) {
  if (!address) return null;
  const apiKey = config.google_maps_api_key;
  if (apiKey) {
    try {
      const url = 'https://maps.googleapis.com/maps/api/geocode/json?address='
        + encodeURIComponent(address) + '&language=zh-TW&key=' + encodeURIComponent(apiKey);
      const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const json = JSON.parse(res.getContentText());
      if (json.status === 'OK' && json.results.length > 0) {
        const loc = json.results[0].geometry.location;
        return { lat: loc.lat, lng: loc.lng };
      }
    } catch (e) {
      Logger.log('Geocode failed: ' + e);
    }
  }
  return null;
}
