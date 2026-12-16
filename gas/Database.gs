/**
 * House_Hunting_DB — Google Sheets 資料庫結構與讀寫核心模組
 * 對應系統規格書 Section 3
 */

const SHEET_NAMES = {
  PROPERTIES: 'Properties',
  LISTINGS_RAW: 'Listings_Raw',
  PRICE_HISTORY: 'Price_History',
  VIEWING_NOTES: 'Viewing_Notes',
  LVR_REFERENCE: 'LVR_Reference',
  CONFIG: 'Config'
};

const SCHEMAS = {
  Properties: [
    'prop_id', 'status', 'reject_reason', 'score_total', 'auto_tags',
    'city_district', 'community_name', 'address_raw', 'lat', 'lng', 'highway_dist_m',
    'total_price_min', 'total_price_max', 'has_parking', 'parking_type', 'parking_price', 'parking_estimated',
    'net_house_price', 'unit_price_net', 'unit_price_indoor',
    'total_ping', 'main_ping', 'sub_ping', 'indoor_ping', 'public_ping', 'parking_ping', 'public_ratio',
    'layout', 'floor_info', 'building_type', 'house_age', 'est_completion', 'orientation', 'decoration_level', 'mgmt_fee_monthly',
    'lvr_median_unit', 'price_to_lvr_ratio', 'est_down_payment', 'est_loan_amount', 'est_monthly_pay', 'pay_to_income_ratio', 'reno_budget_est',
    'mrt_station_nearest', 'commute_mins', 'liquefaction_risk', 'flood_risk',
    'source_platforms', 'source_count', 'primary_url', 'first_seen_at', 'first_price', 'price_diff_total', 'relist_count', 'extra_json'
  ],
  Listings_Raw: [
    'raw_id', 'prop_id', 'platform', 'url', 'agent_name', 'listed_price',
    'listed_date', 'last_checked_at', 'is_active', 'raw_snapshot_json'
  ],
  Price_History: [
    'history_id', 'prop_id', 'platform', 'event_type', 'old_price', 'new_price',
    'diff_amount', 'diff_percent', 'recorded_at'
  ],
  Viewing_Notes: [
    'note_id', 'prop_id', 'view_date', 'weather_condition', 'lighting_score',
    'ventilation_score', 'noise_score', 'water_leak_check', 'west_sun_exposure',
    'elevator_ratio', 'pros', 'cons', 'media_folder_url', 'overall_verdict'
  ],
  LVR_Reference: [
    'ref_id', 'ref_type', 'city_district', 'name', 'lat', 'lng',
    'median_unit_price', 'avg_age', 'sample_count', 'meta_json', 'updated_at'
  ],
  Config: [
    'key', 'value', 'description'
  ]
};

const DEFAULT_CONFIG = [
  ['cash_deposit_wan', '1000', '可動用現金存款（萬）'],
  ['annual_income_wan', '150', '個人年薪（萬）'],
  ['loan_years', '30', '貸款年限（年）'],
  ['loan_rate_pct', '2.5', '預設房貸年利率（%）'],
  ['loan_ltv_pct', '80', '預設銀行核貸成數（%）'],
  ['base_reserve_wan', '180', '交易規費與基礎預備金預留（萬）'],
  ['parking_price_新北市三重區_坡道平面', '230', '三重區坡道平面車位估算行情（萬）'],
  ['parking_price_新北市三重區_坡道機械', '150', '三重區坡道機械車位估算行情（萬）'],
  ['parking_price_新北市新莊區_坡道平面', '210', '新莊區坡道平面車位估算行情（萬）'],
  ['parking_price_新北市新莊區_坡道機械', '135', '新莊區坡道機械車位估算行情（萬）'],
  ['parking_price_新北市板橋區_坡道平面', '250', '板橋區坡道平面車位估算行情（萬）'],
  ['parking_price_新北市板橋區_坡道機械', '165', '板橋區坡道機械車位估算行情（萬）'],
  ['parking_price_桃園市蘆竹區_坡道平面', '180', '蘆竹區坡道平面車位估算行情（萬）'],
  ['parking_price_桃園市蘆竹區_坡道機械', '115', '蘆竹區坡道機械車位估算行情（萬）'],
  ['parking_price_台北市大同區_坡道平面', '280', '大同區坡道平面車位估算行情（萬）'],
  ['parking_price_台北市大同區_坡道機械', '185', '大同區坡道機械車位估算行情（萬）'],
  ['commute_destinations_json', JSON.stringify([
    { name: '公司辦公室（台北101/信義）', address: '台北市信義區信義路五段7號', lat: 25.033964, lng: 121.564468 },
    { name: '內湖科學園區', address: '台北市內湖區瑞光路', lat: 25.079651, lng: 121.575267 },
    { name: '台北車站', address: '台北市中正區北平西路3號', lat: 25.04776, lng: 121.517055 }
  ]), '常用通勤終點清單 JSON'],
  ['google_maps_api_key', '', 'Google Maps Routes / Distance Matrix API Key（選填）'],
  ['line_channel_access_token', '', 'LINE Messaging API Channel Access Token'],
  ['line_user_id', '', 'LINE 推播目標 User ID'],
  ['webapp_frontend_url', '', '前端 PWA 網址（供 LINE 週報卡片連結用）'],
  ['drive_media_folder_id', '', '看房照片上傳之 Google Drive 資料夾 ID（選填）']
];

/**
 * 取得綁定試算表（或透過 ScriptProperties 指定 SPREADSHEET_ID）
 */
function getSpreadsheet_() {
  const propId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (propId) {
    return SpreadsheetApp.openById(propId);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('找不到綁定的 Google 試算表，請從試算表開啟 Apps Script 或設定 SPREADSHEET_ID');
  }
  return active;
}

/**
 * 一鍵初始化 House_Hunting_DB 六個工作表與預設參數
 */
function initDatabase() {
  const ss = getSpreadsheet_();

  Object.keys(SCHEMAS).forEach(function(sheetName) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    const headers = SCHEMAS[sheetName];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#1e293b')
        .setFontColor('#ffffff')
        .setFontWeight('bold');
    }
  });

  // 寫入預設 Config（僅補齊缺少的鍵）
  const configSheet = ss.getSheetByName(SHEET_NAMES.CONFIG);
  const existingConfig = getConfigMap();
  const rowsToAdd = [];
  DEFAULT_CONFIG.forEach(function(item) {
    if (existingConfig[item[0]] === undefined) {
      rowsToAdd.push(item);
    }
  });
  if (rowsToAdd.length > 0) {
    configSheet.getRange(configSheet.getLastRow() + 1, 1, rowsToAdd.length, 3).setValues(rowsToAdd);
  }

  // 若 LVR_Reference 為空，寫入初始五區參考均價
  const lvrSheet = ss.getSheetByName(SHEET_NAMES.LVR_REFERENCE);
  if (lvrSheet.getLastRow() <= 1) {
    const nowIso = new Date().toISOString();
    const seedLvr = [
      ['LVR-001', 'community', '新北市三重區', '潤泰CITYLINK三重', 25.0558, 121.4841, 76.5, 4, 28, '{}', nowIso],
      ['LVR-002', 'community', '新北市三重區', '冠德天漾', 25.0612, 121.4889, 68.0, 9, 19, '{}', nowIso],
      ['LVR-003', 'community', '新北市三重區', '重陽重劃區平均', 25.0842, 121.4875, 62.5, 13, 42, '{}', nowIso],
      ['LVR-004', 'community', '新北市新莊區', '遠雄國匯', 25.0575, 121.4488, 66.0, 7, 22, '{}', nowIso],
      ['LVR-005', 'community', '新北市新莊區', '頭前重劃區平均', 25.0532, 121.4618, 63.5, 10, 35, '{}', nowIso],
      ['LVR-006', 'community', '新北市板橋區', '江翠北側平均', 25.0335, 121.4685, 72.0, 5, 48, '{}', nowIso],
      ['LVR-007', 'community', '新北市板橋區', '新板特區周邊', 25.0138, 121.4638, 84.0, 14, 30, '{}', nowIso],
      ['LVR-008', 'community', '桃園市蘆竹區', '南崁下南崁平均', 25.0488, 121.2925, 41.5, 11, 38, '{}', nowIso],
      ['LVR-009', 'community', '桃園市蘆竹區', '山鼻重劃區平均', 25.0815, 121.2852, 43.0, 3, 25, '{}', nowIso],
      ['LVR-010', 'community', '台北市大同區', '大橋頭生活圈平均', 25.0631, 121.5129, 92.0, 12, 24, '{}', nowIso]
    ];
    lvrSheet.getRange(2, 1, seedLvr.length, seedLvr[0].length).setValues(seedLvr);
  }

  return { ok: true, message: 'House_Hunting_DB 初始化完成' };
}

/**
 * 讀取整張工作表為物件陣列
 */
function readSheetAsObjects_(sheetName) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const result = [];
  for (let i = 1; i < data.length; i++) {
    const rowObj = { _rowIndex: i + 1 };
    let hasValue = false;
    for (let j = 0; j < headers.length; j++) {
      const val = data[i][j];
      if (val !== '' && val !== null && val !== undefined) hasValue = true;
      rowObj[headers[j]] = val;
    }
    if (hasValue) result.push(rowObj);
  }
  return result;
}

/**
 * 新增一筆物件至指定工作表
 */
function appendRowObject_(sheetName, obj) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  const headers = SCHEMAS[sheetName];
  const row = headers.map(function(h) {
    return obj[h] !== undefined && obj[h] !== null ? obj[h] : '';
  });
  sheet.appendRow(row);
  return obj;
}

/**
 * 依指定欄位鍵值更新既有列
 */
function updateRowByKey_(sheetName, keyCol, keyVal, patchObj) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  const headers = SCHEMAS[sheetName];
  const data = sheet.getDataRange().getValues();
  const keyIdx = headers.indexOf(keyCol);
  if (keyIdx === -1) throw new Error('未知欄位: ' + keyCol);

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][keyIdx]) === String(keyVal)) {
      const updatedRow = headers.map(function(h, colIdx) {
        if (patchObj[h] !== undefined) return patchObj[h];
        return data[i][colIdx];
      });
      sheet.getRange(i + 1, 1, 1, headers.length).setValues([updatedRow]);
      const result = {};
      headers.forEach(function(h, idx) { result[h] = updatedRow[idx]; });
      return result;
    }
  }
  return null;
}

/**
 * 讀取 Config 為 key-value map
 */
function getConfigMap() {
  const rows = readSheetAsObjects_(SHEET_NAMES.CONFIG);
  const map = {};
  DEFAULT_CONFIG.forEach(function(d) { map[d[0]] = d[1]; });
  rows.forEach(function(r) {
    if (r.key) map[String(r.key)] = String(r.value);
  });
  return map;
}

/**
 * 批次更新 Config
 */
function saveConfigMap(patchMap) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(SHEET_NAMES.CONFIG);
  const rows = readSheetAsObjects_(SHEET_NAMES.CONFIG);
  const existingKeys = {};
  rows.forEach(function(r) { existingKeys[String(r.key)] = r._rowIndex; });

  Object.keys(patchMap).forEach(function(k) {
    const val = typeof patchMap[k] === 'object' ? JSON.stringify(patchMap[k]) : String(patchMap[k]);
    if (existingKeys[k]) {
      sheet.getRange(existingKeys[k], 2).setValue(val);
    } else {
      sheet.appendRow([k, val, '自訂參數']);
    }
  });
  return getConfigMap();
}

/**
 * 產生唯一 ID
 */
function generateId_(prefix) {
  const now = new Date();
  const ymd = Utilities.formatDate(now, 'Asia/Taipei', 'yyyyMMdd');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return prefix + '-' + ymd + '-' + rand;
}
