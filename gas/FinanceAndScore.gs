/**
 * 財務反推、車位拆算、硬性條件過濾與 100 分綜合評分模型
 * 對應系統規格書 Section 2, 3.1, 4.4
 */

/**
 * 依行政區與車位類型查詢預設車位估價（萬）
 */
function estimateParkingPrice_(cityDistrict, parkingType, config) {
  if (!parkingType || parkingType === '無車位') return 0;
  const key = 'parking_price_' + cityDistrict + '_' + parkingType;
  if (config[key]) return Number(config[key]);
  if (parkingType === '坡道平面') return 220;
  if (parkingType === '坡道機械') return 145;
  if (parkingType === '倉儲機械') return 120;
  return 180;
}

/**
 * 計算 30 年期本息平均攤還月付金（元）
 */
function calcMonthlyMortgage(loanWan, annualRatePct, years) {
  if (!loanWan || loanWan <= 0) return 0;
  const principal = loanWan * 10000;
  const r = (annualRatePct / 100) / 12;
  const n = years * 12;
  if (r === 0) return Math.round(principal / n);
  const factor = Math.pow(1 + r, n);
  return Math.round(principal * (r * factor) / (factor - 1));
}

/**
 * 解析格局中的房數（如 "3房2廳2衛" -> 3）
 */
function parseRoomCount_(layout) {
  const m = String(layout || '').match(/(\d+)\s*房/);
  return m ? Number(m[1]) : 0;
}

/**
 * 計算物件全部衍生指標、財務試算、硬性門檻、100分評分與自動標籤
 */
function evaluatePropertyMetrics(prop, config) {
  const p = Object.assign({}, prop);

  // 1. 坪數與公設比拆算
  const totalPing = Number(p.total_ping) || 0;
  const mainPing = Number(p.main_ping) || 0;
  const subPing = Number(p.sub_ping) || 0;
  const parkingPing = Number(p.parking_ping) || 0;
  const indoorPing = Number((mainPing + subPing).toFixed(2)) || Number(p.indoor_ping) || 0;
  const housePingExclParking = Math.max(0, totalPing - parkingPing);
  const publicPing = Number(p.public_ping) || Math.max(0, Number((housePingExclParking - indoorPing).toFixed(2)));
  const publicRatio = housePingExclParking > 0
    ? Number(((publicPing / housePingExclParking) * 100).toFixed(1))
    : 0;

  p.indoor_ping = indoorPing;
  p.public_ping = publicPing;
  p.public_ratio = publicRatio;

  // 2. 車位拆算與單價計算
  const totalPriceMin = Number(p.total_price_min) || 0;
  const hasParking = p.has_parking === true || String(p.has_parking).toUpperCase() === 'TRUE' || (p.parking_type && p.parking_type !== '無車位');
  p.has_parking = hasParking;
  if (!hasParking) {
    p.parking_type = '無車位';
    p.parking_price = 0;
    p.parking_estimated = false;
  } else {
    if (!p.parking_type || p.parking_type === '無車位') p.parking_type = '未標明';
    if (!p.parking_price || Number(p.parking_price) <= 0) {
      p.parking_price = estimateParkingPrice_(p.city_district, p.parking_type, config);
      p.parking_estimated = true;
    } else {
      p.parking_estimated = p.parking_estimated === true || String(p.parking_estimated).toUpperCase() === 'TRUE';
    }
  }

  const netHousePrice = Math.max(0, Number((totalPriceMin - Number(p.parking_price || 0)).toFixed(1)));
  const unitPriceNet = housePingExclParking > 0 ? Number((netHousePrice / housePingExclParking).toFixed(2)) : 0;
  const unitPriceIndoor = indoorPing > 0 ? Number((netHousePrice / indoorPing).toFixed(2)) : 0;

  p.net_house_price = netHousePrice;
  p.unit_price_net = unitPriceNet;
  p.unit_price_indoor = unitPriceIndoor;

  // 3. 實價登錄比對
  if (!p.lvr_median_unit || Number(p.lvr_median_unit) <= 0) {
    p.lvr_median_unit = lookupLvrMedianUnit(p.city_district, p.community_name, p.lat, p.lng, Number(p.house_age));
  }
  const lvrUnit = Number(p.lvr_median_unit) || 0;
  p.price_to_lvr_ratio = (lvrUnit > 0 && unitPriceNet > 0)
    ? Number(((unitPriceNet / lvrUnit) * 100).toFixed(1))
    : 0;

  // 4. 個人財務反推
  const cashDeposit = Number(config.cash_deposit_wan) || 1000;
  const annualIncome = Number(config.annual_income_wan) || 150;
  const monthlyIncomeYuan = (annualIncome * 10000) / 12;
  const loanYears = Number(config.loan_years) || 30;
  const loanRate = Number(config.loan_rate_pct) || 2.5;
  const ltvPct = Number(config.loan_ltv_pct) || 80;
  const renoReserve = (p.reno_budget_est !== '' && p.reno_budget_est !== undefined && Number(p.reno_budget_est) > 0)
    ? Number(p.reno_budget_est)
    : (Number(config.base_reserve_wan) || 180);

  p.reno_budget_est = renoReserve;
  const maxLoanByLtv = Math.round(totalPriceMin * (ltvPct / 100));
  const minDownPayment = Math.max(0, totalPriceMin - maxLoanByLtv);
  const totalCashNeeded = Number((minDownPayment + renoReserve).toFixed(1));
  const estLoan = Math.max(0, Number((totalPriceMin - minDownPayment).toFixed(1)));
  const monthlyPay = calcMonthlyMortgage(estLoan, loanRate, loanYears);
  const payToIncomeRatio = monthlyIncomeYuan > 0
    ? Number(((monthlyPay / monthlyIncomeYuan) * 100).toFixed(1))
    : 0;

  p.est_down_payment = totalCashNeeded;
  p.est_loan_amount = estLoan;
  p.est_monthly_pay = monthlyPay;
  p.pay_to_income_ratio = payToIncomeRatio;

  // 5. 空間過濾與硬性門檻檢查
  const hw = calcHighwayDistance(p.lat, p.lng);
  if (p.lat && p.lng) {
    p.highway_dist_m = hw.distM;
    const mrt = findNearestMrt(p.lat, p.lng);
    p.mrt_station_nearest = mrt.label;
    if (!p.liquefaction_risk || !p.flood_risk) {
      const hazard = lookupHazardRisks(p.city_district, p.lat, p.lng);
      p.liquefaction_risk = p.liquefaction_risk || hazard.liquefaction_risk;
      p.flood_risk = p.flood_risk || hazard.flood_risk;
    }
  }

  const autoRejectReasons = [];
  const areaCheck = checkTargetArea(p.city_district, p.lat, p.lng);
  if (!areaCheck.valid) autoRejectReasons.push(areaCheck.reason);

  const allowedTypes = ['電梯大樓', '電梯華廈', '預售屋'];
  if (p.building_type && allowedTypes.indexOf(p.building_type) === -1) {
    autoRejectReasons.push('物件類型不符（' + p.building_type + '）');
  }

  const houseAge = Number(p.house_age);
  if (houseAge > 25) {
    autoRejectReasons.push('屋齡超標（' + houseAge + '年>25年）');
  } else if (houseAge === -1 && p.est_completion) {
    const parts = String(p.est_completion).split('-');
    if (parts.length === 2) {
      const compDate = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
      const yearsLeft = (compDate.getTime() - Date.now()) / (365.25 * 24 * 3600 * 1000);
      if (yearsLeft > 3) {
        autoRejectReasons.push('預售完工超過3年（預計' + p.est_completion + '）');
      }
    }
  }

  if (indoorPing > 0 && (indoorPing < 19.5 || indoorPing > 30.5)) {
    autoRejectReasons.push('室內實坪不符（' + indoorPing + '坪）');
  }

  const rooms = parseRoomCount_(p.layout);
  if (rooms > 0 && (rooms < 2 || rooms > 3)) {
    autoRejectReasons.push('格局房數不符（' + rooms + '房）');
  }

  if (p.highway_dist_m !== '' && p.highway_dist_m !== undefined && Number(p.highway_dist_m) < 50) {
    autoRejectReasons.push('距快速道路/國道 ' + p.highway_dist_m + 'm (<50m)');
  }

  if (autoRejectReasons.length > 0 && (!p.status || p.status === '新收錄待篩')) {
    p.status = '已淘汰';
    p.reject_reason = autoRejectReasons.join('；');
  } else if (!p.status) {
    p.status = '新收錄待篩';
  }

  // 6. 100 分綜合評分模型 (Section 4.4)
  // (A) 價格競爭力（30分）
  let scorePrice = 15;
  const ratio = Number(p.price_to_lvr_ratio) || 0;
  if (ratio > 0) {
    if (ratio <= 95) scorePrice = 30;
    else if (ratio <= 100) scorePrice = Math.round(30 - ((ratio - 95) / 5) * 8);
    else if (ratio <= 105) scorePrice = Math.round(22 - ((ratio - 100) / 5) * 7);
    else if (ratio < 115) scorePrice = Math.round(15 - ((ratio - 105) / 10) * 10);
    else scorePrice = 5;
  }

  // (B) 地段與通勤（25分）
  let scoreLocation = 0;
  const mrtMatch = String(p.mrt_station_nearest || '').match(/(\d+)\s*m/);
  const mrtDist = mrtMatch ? Number(mrtMatch[1]) : 9999;
  if (mrtDist <= 500) scoreLocation += 15;
  else if (mrtDist <= 800) scoreLocation += 10;
  else if (mrtDist <= 1200) scoreLocation += 5;

  const commuteMins = Number(p.commute_mins) || 0;
  if (commuteMins > 0) {
    if (commuteMins <= 30) scoreLocation += 10;
    else if (commuteMins <= 45) scoreLocation += 6;
    else scoreLocation += 2;
  } else {
    scoreLocation += 5; // 尚未試算通勤給基準分
  }

  // (C) 屋況與格局（25分）
  let scoreCondition = 0;
  if (publicRatio > 0 && publicRatio <= 32) scoreCondition += 8;
  else if (publicRatio <= 35) scoreCondition += 4;

  if (houseAge === -1 || (houseAge >= 0 && houseAge <= 10)) scoreCondition += 7;
  else if (houseAge <= 18) scoreCondition += 4;

  if (p.parking_type === '坡道平面') scoreCondition += 5;
  else if (p.parking_type === '坡道機械') scoreCondition += 2;

  let extra = {};
  try { extra = typeof p.extra_json === 'string' && p.extra_json ? JSON.parse(p.extra_json) : (p.extra_json || {}); } catch (e) {}
  if (extra.double_bath_window === true) scoreCondition += 5;
  else if (String(p.layout || '').indexOf('2衛') !== -1) scoreCondition += 3;

  // (D) 環境安全（20分）
  let scoreEnv = 0;
  const hwDist = Number(p.highway_dist_m);
  if (!isNaN(hwDist)) {
    if (hwDist > 150) scoreEnv += 10;
    else if (hwDist >= 50) scoreEnv += 5;
  }
  if (p.liquefaction_risk === '低潛勢' && p.flood_risk === '無淹水風險') {
    scoreEnv += 10;
  } else if (p.liquefaction_risk === '中潛勢' && p.flood_risk === '無淹水風險') {
    scoreEnv += 6;
  } else {
    scoreEnv += 2;
  }

  p.score_total = Math.min(100, scorePrice + scoreLocation + scoreCondition + scoreEnv);

  // 7. 自動標籤
  const tags = [];
  if (ratio > 0 && ratio < 100) tags.push('低於實登');
  if (Number(p.price_diff_total) < 0) tags.push('降價物件');
  if (publicRatio > 0 && publicRatio <= 32) tags.push('低公設比');
  if (mrtDist <= 600) tags.push('近捷運' + mrtDist + 'm');
  if (indoorPing >= 19.5 && indoorPing < 20.0 || (indoorPing > 30.0 && indoorPing <= 30.5)) tags.push('實坪邊界緩衝');
  if (totalCashNeeded > cashDeposit) tags.push('自備款缺口' + Math.round(totalCashNeeded - cashDeposit) + '萬');
  if (payToIncomeRatio > 60) tags.push('月付紅燈');
  else if (payToIncomeRatio > 50) tags.push('月付黃燈');
  else if (payToIncomeRatio > 0) tags.push('月付綠燈');

  if (p.first_seen_at) {
    const daysSince = (Date.now() - new Date(p.first_seen_at).getTime()) / (24 * 3600 * 1000);
    if (daysSince <= 7) tags.push('本週新上架');
  }
  p.auto_tags = tags.join(',');

  return p;
}
