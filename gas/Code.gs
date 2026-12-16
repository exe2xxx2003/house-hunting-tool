/**
 * GAS Web App API 入口（doGet / doPost）
 * 對應系統規格書 Section 7
 */

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET 端點：getProperties, getPropertyDetail, getConfig, initDatabase
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = params.action || 'getProperties';

    if (action === 'initDatabase') {
      return jsonResponse_(initDatabase());
    }

    if (action === 'getConfig') {
      return jsonResponse_({ ok: true, config: getConfigMap() });
    }

    if (action === 'getPropertyDetail') {
      const propId = params.prop_id;
      const props = readSheetAsObjects_(SHEET_NAMES.PROPERTIES);
      const prop = props.find(function(p) { return p.prop_id === propId; });
      if (!prop) return jsonResponse_({ ok: false, error: '找不到物件 ' + propId });

      const listings = readSheetAsObjects_(SHEET_NAMES.LISTINGS_RAW).filter(function(r) { return r.prop_id === propId; });
      const history = readSheetAsObjects_(SHEET_NAMES.PRICE_HISTORY).filter(function(h) { return h.prop_id === propId; });
      const notes = readSheetAsObjects_(SHEET_NAMES.VIEWING_NOTES).filter(function(n) { return n.prop_id === propId; });

      return jsonResponse_({ ok: true, property: prop, listings: listings, history: history, notes: notes });
    }

    if (action === 'getProperties') {
      const district = params.district || '';
      const status = params.status || '';
      const maxPrice = Number(params.max_price) || 0;
      const includeExcluded = String(params.include_excluded || 'false').toLowerCase() === 'true';

      let list = readSheetAsObjects_(SHEET_NAMES.PROPERTIES);
      if (district && district !== '全部') {
        list = list.filter(function(p) { return p.city_district === district; });
      }
      if (status && status !== '全部') {
        list = list.filter(function(p) { return p.status === status; });
      } else if (!includeExcluded) {
        list = list.filter(function(p) { return p.status !== '已淘汰' && p.status !== '已下架'; });
      }
      if (maxPrice > 0) {
        list = list.filter(function(p) { return Number(p.total_price_min) <= maxPrice; });
      }

      list.sort(function(a, b) { return (Number(b.score_total) || 0) - (Number(a.score_total) || 0); });
      return jsonResponse_({ ok: true, count: list.length, properties: list });
    }

    return jsonResponse_({ ok: false, error: '不支援的 GET action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message, stack: err.stack });
  }
}

/**
 * POST 端點：importUrl, updateStatus, saveViewingNote, syncCalculator, triggerWeeklyReport, saveConfig
 */
function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    const action = body.action || (e && e.parameter ? e.parameter.action : '');
    const config = getConfigMap();

    if (action === 'importUrl') {
      return jsonResponse_(handleImportUrl_(body, config));
    }

    if (action === 'updateStatus') {
      const updated = updateRowByKey_(SHEET_NAMES.PROPERTIES, 'prop_id', body.prop_id, {
        status: body.status,
        reject_reason: body.reject_reason !== undefined ? body.reject_reason : ''
      });
      if (!updated) return jsonResponse_({ ok: false, error: '找不到物件 ' + body.prop_id });
      return jsonResponse_({ ok: true, property: updated });
    }

    if (action === 'saveViewingNote') {
      return jsonResponse_(handleSaveViewingNote_(body, config));
    }

    if (action === 'syncCalculator') {
      return jsonResponse_(handleSyncCalculator_(body, config));
    }

    if (action === 'triggerWeeklyReport') {
      const dryRun = body.dry_run === true || String(body.dry_run) === 'true';
      return jsonResponse_(sendWeeklyLineReport(dryRun));
    }

    if (action === 'saveConfig') {
      const updatedCfg = saveConfigMap(body.config || {});
      return jsonResponse_({ ok: true, config: updatedCfg });
    }

    return jsonResponse_({ ok: false, error: '不支援的 POST action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message, stack: err.stack });
  }
}

/**
 * 處理 importUrl：解析 -> 地理編碼 -> 去重合併或新增 -> 評分與 50m 高架檢測
 */
function handleImportUrl_(body, config) {
  const url = body.url || '';
  const manual = body.manual_override_json || null;
  const parsed = parsePropertyUrl(url, manual);

  if (parsed.needs_manual) {
    return {
      ok: false,
      needs_manual: true,
      message: parsed.parse_note || '需手動補填欄位',
      partial_data: parsed
    };
  }

  // 若無經緯度但有地址，嘗試地理編碼
  if ((!parsed.lat || !parsed.lng) && parsed.address_raw) {
    const geo = geocodeAddress_(parsed.address_raw, config);
    if (geo) {
      parsed.lat = geo.lat;
      parsed.lng = geo.lng;
    }
  }

  const existingProps = readSheetAsObjects_(SHEET_NAMES.PROPERTIES);
  const dup = findDuplicateProperty(parsed, existingProps);

  if (dup) {
    const merged = mergeIntoExistingProperty(dup.property, {
      platform: parsed.platform,
      url: url,
      agent_name: parsed.agent_name || '',
      listed_price: parsed.total_price_min,
      snapshot: parsed
    }, config);
    return {
      ok: true,
      merged: true,
      similarity_score: dup.similarityScore,
      property: merged
    };
  }

  // 新增獨立房源
  const nowIso = new Date().toISOString();
  const propId = generateId_('PROP');
  const newPropBase = {
    prop_id: propId,
    status: parsed.status || '新收錄待篩',
    reject_reason: '',
    city_district: parsed.city_district || '',
    community_name: parsed.community_name || parsed.raw_title || '未命名社區',
    address_raw: parsed.address_raw || '',
    lat: parsed.lat || '',
    lng: parsed.lng || '',
    total_price_min: Number(parsed.total_price_min) || 0,
    total_price_max: Number(parsed.total_price_min) || 0,
    has_parking: parsed.has_parking !== undefined ? parsed.has_parking : (parsed.parking_type && parsed.parking_type !== '無車位'),
    parking_type: parsed.parking_type || '未標明',
    parking_price: Number(parsed.parking_price) || 0,
    total_ping: Number(parsed.total_ping) || 0,
    main_ping: Number(parsed.main_ping) || 0,
    sub_ping: Number(parsed.sub_ping) || 0,
    public_ping: Number(parsed.public_ping) || 0,
    parking_ping: Number(parsed.parking_ping) || 0,
    layout: parsed.layout || '',
    floor_info: parsed.floor_info || '',
    building_type: parsed.building_type || '電梯大樓',
    house_age: parsed.house_age !== undefined && parsed.house_age !== '' ? Number(parsed.house_age) : 0,
    est_completion: parsed.est_completion || '',
    orientation: parsed.orientation || '',
    decoration_level: parsed.decoration_level || '標準配備',
    mgmt_fee_monthly: Number(parsed.mgmt_fee_monthly) || 0,
    commute_mins: Number(parsed.commute_mins) || 0,
    reno_budget_est: Number(parsed.reno_budget_est) || '',
    source_platforms: parsed.platform || '手動匯入',
    source_count: 1,
    primary_url: url,
    first_seen_at: nowIso,
    first_price: Number(parsed.total_price_min) || 0,
    price_diff_total: 0,
    relist_count: 0,
    extra_json: JSON.stringify(parsed.extra_json || {})
  };

  const evaluated = evaluatePropertyMetrics(newPropBase, config);
  appendRowObject_(SHEET_NAMES.PROPERTIES, evaluated);

  appendRowObject_(SHEET_NAMES.LISTINGS_RAW, {
    raw_id: generateId_('RAW'),
    prop_id: propId,
    platform: parsed.platform || '手動匯入',
    url: url,
    agent_name: parsed.agent_name || '',
    listed_price: Number(parsed.total_price_min) || 0,
    listed_date: nowIso,
    last_checked_at: nowIso,
    is_active: true,
    raw_snapshot_json: JSON.stringify(parsed)
  });

  recordPriceEvent_(propId, parsed.platform || '手動匯入', '首次收錄', Number(parsed.total_price_min) || 0, Number(parsed.total_price_min) || 0);

  return {
    ok: true,
    merged: false,
    property: evaluated
  };
}

/**
 * 處理 saveViewingNote：新增現場看房筆記，並同步調整物件狀態與評分
 */
function handleSaveViewingNote_(body, config) {
  const propId = body.prop_id;
  const note = body.note_payload || {};
  const noteId = generateId_('NOTE');

  appendRowObject_(SHEET_NAMES.VIEWING_NOTES, {
    note_id: noteId,
    prop_id: propId,
    view_date: note.view_date || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd'),
    weather_condition: note.weather_condition || '晴天',
    lighting_score: Number(note.lighting_score) || 3,
    ventilation_score: Number(note.ventilation_score) || 3,
    noise_score: Number(note.noise_score) || 3,
    water_leak_check: note.water_leak_check || '無異常',
    west_sun_exposure: note.west_sun_exposure || '無',
    elevator_ratio: note.elevator_ratio || '',
    pros: note.pros || '',
    cons: note.cons || '',
    media_folder_url: note.media_folder_url || '',
    overall_verdict: note.overall_verdict || ''
  });

  // 同步更新物件狀態為「已現場看」（若原為較前段狀態）並微調分數
  const props = readSheetAsObjects_(SHEET_NAMES.PROPERTIES);
  const prop = props.find(function(p) { return p.prop_id === propId; });
  let updatedProp = null;
  if (prop) {
    const patch = {};
    if (['新收錄待篩', '有興趣追蹤', '已約看房'].indexOf(prop.status) !== -1) {
      patch.status = '已現場看';
    }
    const avgView = ((Number(note.lighting_score) || 3) + (Number(note.ventilation_score) || 3) + (Number(note.noise_score) || 3)) / 3;
    const baseEval = evaluatePropertyMetrics(Object.assign({}, prop, patch), config);
    const delta = Math.round((avgView - 3) * 3); // -6 ~ +6 分實地看房校正
    baseEval.score_total = Math.max(0, Math.min(100, baseEval.score_total + delta));
    updatedProp = updateRowByKey_(SHEET_NAMES.PROPERTIES, 'prop_id', propId, baseEval);
  }

  return { ok: true, note_id: noteId, property: updatedProp };
}

/**
 * 處理 syncCalculator：小工具 A（commute）或小工具 B（reno）回寫至 Properties 並重算
 */
function handleSyncCalculator_(body, config) {
  const propId = body.prop_id;
  const toolType = body.tool_type; // 'commute' | 'reno'
  const val = Number(body.value);

  const props = readSheetAsObjects_(SHEET_NAMES.PROPERTIES);
  const prop = props.find(function(p) { return p.prop_id === propId; });
  if (!prop) return { ok: false, error: '找不到物件 ' + propId };

  const patch = {};
  if (toolType === 'commute') {
    patch.commute_mins = val;
  } else if (toolType === 'reno') {
    patch.reno_budget_est = val;
  } else {
    return { ok: false, error: '未知 tool_type: ' + toolType };
  }

  const recalculated = evaluatePropertyMetrics(Object.assign({}, prop, patch), config);
  const updated = updateRowByKey_(SHEET_NAMES.PROPERTIES, 'prop_id', propId, recalculated);
  return { ok: true, property: updated };
}
