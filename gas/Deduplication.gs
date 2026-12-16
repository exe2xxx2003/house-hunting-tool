/**
 * 跨平台重複物件合併演算法（Deduplication Engine）
 * 對應系統規格書 Section 4.1
 */

/**
 * 社區名稱正規化：去除廣告字眼與常見後綴（社區、大廈、花園、華廈等）
 */
function normalizeCommunityName(rawName) {
  if (!rawName) return '';
  let s = String(rawName).trim();
  const noiseWords = [
    '全新裝潢', '精美裝潢', '高樓層', '景觀戶', '邊間', '採光佳', '含車位', '平面車位',
    '近捷運', '降價', '急售', '屋主自售', '稀有釋出', '社區', '大廈', '花園', '華廈', '大樓', '名廈', '國宅'
  ];
  noiseWords.forEach(function(w) {
    s = s.split(w).join('');
  });
  return s.replace(/[\s\-_【】\[\]()（）「」『』,，.。/]/g, '').toLowerCase();
}

/**
 * 計算兩字串之最長共同子序列長度比例（0 ~ 1）
 */
function lcsSimilarity_(a, b) {
  if (!a || !b) return 0;
  const m = a.length;
  const n = b.length;
  const dp = [];
  for (let i = 0; i <= m; i++) {
    dp[i] = new Array(n + 1).fill(0);
  }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  return dp[m][n] / Math.max(m, n);
}

/**
 * 兩階段比對：回傳匹配之既有 Property 與相似度分數，未匹配則回傳 null
 */
function findDuplicateProperty(candidate, existingProperties) {
  let bestMatch = null;
  let bestScore = 0;

  const candFloor = String(candidate.floor_info || '').replace(/\s+/g, '').toUpperCase();
  const candComm = normalizeCommunityName(candidate.community_name);
  const candMain = Number(candidate.main_ping) || 0;
  const candTotal = Number(candidate.total_ping) || 0;
  const candLayout = String(candidate.layout || '').replace(/\s+/g, '');

  existingProperties.forEach(function(prop) {
    // Stage 1: 同行政區 + 經緯度 <= 50m（若皆有座標）
    if (String(prop.city_district) !== String(candidate.city_district)) return;

    if (candidate.lat && candidate.lng && prop.lat && prop.lng) {
      const dist = haversineDistM(Number(candidate.lat), Number(candidate.lng), Number(prop.lat), Number(prop.lng));
      if (dist > 50) return;
    } else if (candComm && normalizeCommunityName(prop.community_name) !== candComm) {
      return;
    }

    // Stage 2: 特徵相似度計分（總分 100，>= 80 判定為同一物件）
    let score = 0;

    // 1) 樓層完全一致 +35；若樓層明確不同直接排除
    const propFloor = String(prop.floor_info || '').replace(/\s+/g, '').toUpperCase();
    if (candFloor && propFloor) {
      if (candFloor === propFloor) {
        score += 35;
      } else {
        return; // 明確不同樓層即為不同戶
      }
    }

    // 2) 社區名稱正規化 LCS >= 70% (+25)
    const propComm = normalizeCommunityName(prop.community_name);
    if (candComm && propComm && lcsSimilarity_(candComm, propComm) >= 0.7) {
      score += 25;
    }

    // 3) 主建物或權狀總坪數誤差 <= 0.5 坪 (+25)
    const propMain = Number(prop.main_ping) || 0;
    const propTotal = Number(prop.total_ping) || 0;
    const mainClose = candMain > 0 && propMain > 0 && Math.abs(candMain - propMain) <= 0.5;
    const totalClose = candTotal > 0 && propTotal > 0 && Math.abs(candTotal - propTotal) <= 0.5;
    if (mainClose || totalClose) {
      score += 25;
    }

    // 4) 格局完全一致 (+15)
    const propLayout = String(prop.layout || '').replace(/\s+/g, '');
    if (candLayout && propLayout && candLayout === propLayout) {
      score += 15;
    }

    if (score >= 80 && score > bestScore) {
      bestScore = score;
      bestMatch = prop;
    }
  });

  return bestMatch ? { property: bestMatch, similarityScore: bestScore } : null;
}

/**
 * 記錄價格或上下架異動事件至 Price_History
 */
function recordPriceEvent_(propId, platform, eventType, oldPrice, newPrice) {
  const diffAmount = (oldPrice !== '' && oldPrice !== null && newPrice !== '' && newPrice !== null)
    ? Number((Number(newPrice) - Number(oldPrice)).toFixed(1))
    : 0;
  const diffPercent = (Number(oldPrice) > 0)
    ? Number(((diffAmount / Number(oldPrice)) * 100).toFixed(2))
    : 0;

  return appendRowObject_(SHEET_NAMES.PRICE_HISTORY, {
    history_id: generateId_('HIST'),
    prop_id: propId,
    platform: platform,
    event_type: eventType,
    old_price: oldPrice,
    new_price: newPrice,
    diff_amount: diffAmount,
    diff_percent: diffPercent,
    recorded_at: new Date().toISOString()
  });
}

/**
 * 合併重複刊登連結至既有物件，並重算最低/最高價與觸發降價事件
 */
function mergeIntoExistingProperty(existingProp, newListing, config) {
  const nowIso = new Date().toISOString();
  const propId = existingProp.prop_id;

  // 寫入 Listings_Raw（若同 URL 已存在則更新價格與時間）
  const allRaw = readSheetAsObjects_(SHEET_NAMES.LISTINGS_RAW);
  const existingUrlRow = allRaw.find(function(r) {
    return r.prop_id === propId && String(r.url) === String(newListing.url);
  });

  if (existingUrlRow) {
    const oldUrlPrice = Number(existingUrlRow.listed_price) || 0;
    const newUrlPrice = Number(newListing.listed_price) || oldUrlPrice;
    updateRowByKey_(SHEET_NAMES.LISTINGS_RAW, 'raw_id', existingUrlRow.raw_id, {
      listed_price: newUrlPrice,
      last_checked_at: nowIso,
      is_active: true,
      raw_snapshot_json: JSON.stringify(newListing.snapshot || {})
    });
    if (oldUrlPrice > 0 && newUrlPrice !== oldUrlPrice) {
      recordPriceEvent_(propId, newListing.platform, newUrlPrice < oldUrlPrice ? '降價' : '漲價', oldUrlPrice, newUrlPrice);
    }
  } else {
    appendRowObject_(SHEET_NAMES.LISTINGS_RAW, {
      raw_id: generateId_('RAW'),
      prop_id: propId,
      platform: newListing.platform || '手動匯入',
      url: newListing.url || '',
      agent_name: newListing.agent_name || '',
      listed_price: Number(newListing.listed_price) || 0,
      listed_date: nowIso,
      last_checked_at: nowIso,
      is_active: true,
      raw_snapshot_json: JSON.stringify(newListing.snapshot || {})
    });
  }

  // 重新彙整該 prop_id 下所有 is_active = TRUE 的刊登
  const updatedRaws = readSheetAsObjects_(SHEET_NAMES.LISTINGS_RAW).filter(function(r) {
    return r.prop_id === propId && (r.is_active === true || String(r.is_active).toUpperCase() === 'TRUE');
  });

  const prices = updatedRaws.map(function(r) { return Number(r.listed_price); }).filter(function(p) { return p > 0; });
  const minPrice = prices.length ? Math.min.apply(null, prices) : Number(existingProp.total_price_min);
  const maxPrice = prices.length ? Math.max.apply(null, prices) : Number(existingProp.total_price_max);

  const lowestListing = updatedRaws.find(function(r) { return Number(r.listed_price) === minPrice; });
  const platforms = [];
  updatedRaws.forEach(function(r) {
    if (r.platform && platforms.indexOf(r.platform) === -1) platforms.push(r.platform);
  });

  const prevMin = Number(existingProp.total_price_min) || minPrice;
  if (minPrice < prevMin) {
    recordPriceEvent_(propId, newListing.platform || '多平台合併', '降價', prevMin, minPrice);
  } else if (minPrice > prevMin) {
    recordPriceEvent_(propId, newListing.platform || '多平台合併', '漲價', prevMin, minPrice);
  }

  const mergedProp = Object.assign({}, existingProp, {
    total_price_min: minPrice,
    total_price_max: maxPrice,
    source_platforms: platforms.join(', '),
    source_count: updatedRaws.length,
    primary_url: lowestListing ? lowestListing.url : existingProp.primary_url,
    price_diff_total: Number((minPrice - (Number(existingProp.first_price) || minPrice)).toFixed(1))
  });

  const recalculated = evaluatePropertyMetrics(mergedProp, config);
  updateRowByKey_(SHEET_NAMES.PROPERTIES, 'prop_id', propId, recalculated);
  return recalculated;
}
