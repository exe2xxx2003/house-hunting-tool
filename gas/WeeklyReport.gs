/**
 * 每週四 22:00 自動排程（含 4.5 分鐘批次接力 Trigger）與 LINE Messaging API Flex Message 推播
 * 對應系統規格書 Section 6.2
 */

const WEEKLY_BATCH_SIZE = 15;
const MAX_EXECUTION_MS = 4.5 * 60 * 1000; // 4.5 分鐘安全閾值

/**
 * 設定每週四晚間 22:00 定時觸發器（只需執行一次）
 */
function setupWeeklyTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function(t) {
    if (t.getHandlerFunction() === 'runWeeklyJob') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('runWeeklyJob')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.THURSDAY)
    .atHour(22)
    .nearMinute(0)
    .create();
  return { ok: true, message: '已設定每週四 22:00 自動執行 runWeeklyJob()' };
}

/**
 * 週報排程主控函式（支援分批接力）
 */
function runWeeklyJob() {
  const startTime = Date.now();
  const scriptProps = PropertiesService.getScriptProperties();
  const offset = Number(scriptProps.getProperty('WEEKLY_BATCH_OFFSET') || '0');
  const config = getConfigMap();

  const allRaws = readSheetAsObjects_(SHEET_NAMES.LISTINGS_RAW).filter(function(r) {
    return r.is_active === true || String(r.is_active).toUpperCase() === 'TRUE';
  });

  // 清除前一次接力用一次性 Trigger
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'runWeeklyJobRelay_') {
      ScriptApp.deleteTrigger(t);
    }
  });

  let idx = offset;
  let processed = 0;
  while (idx < allRaws.length) {
    if (processed >= WEEKLY_BATCH_SIZE || (Date.now() - startTime) >= MAX_EXECUTION_MS) {
      // 建立 1 分鐘後的接力 Trigger
      scriptProps.setProperty('WEEKLY_BATCH_OFFSET', String(idx));
      ScriptApp.newTrigger('runWeeklyJobRelay_')
        .timeBased()
        .after(60 * 1000)
        .create();
      Logger.log('已處理至第 ' + idx + ' 筆，建立 1 分鐘接力 Trigger');
      return { status: 'continuing', nextOffset: idx };
    }

    const raw = allRaws[idx];
    checkListingStatus_(raw, config);
    idx++;
    processed++;
  }

  // 全庫重算評分與財務指標
  const allProps = readSheetAsObjects_(SHEET_NAMES.PROPERTIES);
  allProps.forEach(function(p) {
    const updated = evaluatePropertyMetrics(p, config);
    updateRowByKey_(SHEET_NAMES.PROPERTIES, 'prop_id', p.prop_id, updated);
  });

  scriptProps.deleteProperty('WEEKLY_BATCH_OFFSET');
  return sendWeeklyLineReport(false);
}

/**
 * 一次性接力觸發進入點
 */
function runWeeklyJobRelay_() {
  runWeeklyJob();
}

/**
 * 檢查單一原始連結是否仍上架或調價
 */
function checkListingStatus_(raw, config) {
  if (!raw.url) return;
  try {
    const res = UrlFetchApp.fetch(raw.url, {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const code = res.getResponseCode();
    const nowIso = new Date().toISOString();
    if (code === 404 || code === 410) {
      updateRowByKey_(SHEET_NAMES.LISTINGS_RAW, 'raw_id', raw.raw_id, {
        is_active: false,
        last_checked_at: nowIso
      });
      recordPriceEvent_(raw.prop_id, raw.platform, '下架', raw.listed_price, 0);
    } else {
      updateRowByKey_(SHEET_NAMES.LISTINGS_RAW, 'raw_id', raw.raw_id, {
        last_checked_at: nowIso
      });
    }
  } catch (e) {
    Logger.log('Check listing failed for ' + raw.url + ': ' + e.message);
  }
}

/**
 * 產生週報統計與 LINE Flex Message 卡片（支援 dryRun 測試）
 */
function sendWeeklyLineReport(dryRun) {
  const config = getConfigMap();
  const props = readSheetAsObjects_(SHEET_NAMES.PROPERTIES);
  const history = readSheetAsObjects_(SHEET_NAMES.PRICE_HISTORY);
  const sevenDaysAgo = Date.now() - 7 * 24 * 3600 * 1000;

  const newThisWeek = props.filter(function(p) {
    return p.first_seen_at && new Date(p.first_seen_at).getTime() >= sevenDaysAgo;
  });

  const priceDropIds = {};
  history.forEach(function(h) {
    if (h.event_type === '降價' && h.recorded_at && new Date(h.recorded_at).getTime() >= sevenDaysAgo) {
      priceDropIds[h.prop_id] = true;
    }
  });

  const highwayExcluded = newThisWeek.filter(function(p) {
    return p.status === '已淘汰' && String(p.reject_reason || '').indexOf('50m') !== -1;
  });

  const activeTop5 = props
    .filter(function(p) { return p.status !== '已淘汰' && p.status !== '已下架'; })
    .sort(function(a, b) { return (Number(b.score_total) || 0) - (Number(a.score_total) || 0); })
    .slice(0, 5);

  const dateStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd');
  const frontendUrl = config.webapp_frontend_url || 'https://example.com';

  const summary = {
    date: dateStr,
    newCount: newThisWeek.length,
    dropCount: Object.keys(priceDropIds).length,
    highwayExcludedCount: highwayExcluded.length,
    top5: activeTop5.map(function(p) {
      return {
        prop_id: p.prop_id,
        community_name: p.community_name || '未命名社區',
        city_district: p.city_district,
        total_price_min: p.total_price_min,
        unit_price_net: p.unit_price_net,
        price_to_lvr_ratio: p.price_to_lvr_ratio,
        score_total: p.score_total
      };
    })
  };

  const flexPayload = buildLineFlexMessage_(summary, frontendUrl);

  if (dryRun) {
    return { ok: true, dry_run: true, summary: summary, flex_payload: flexPayload };
  }

  const token = config.line_channel_access_token;
  const userId = config.line_user_id;
  if (!token || !userId) {
    return {
      ok: false,
      error: '尚未設定 line_channel_access_token 或 line_user_id，請於 Config 分頁補填',
      summary: summary,
      flex_payload: flexPayload
    };
  }

  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ to: userId, messages: [flexPayload] }),
    muteHttpExceptions: true
  });

  return {
    ok: res.getResponseCode() === 200,
    status_code: res.getResponseCode(),
    line_response: res.getContentText(),
    summary: summary
  };
}

/**
 * 組裝 LINE Flex Message 週報卡片
 */
function buildLineFlexMessage_(summary, frontendUrl) {
  const itemRows = summary.top5.map(function(p, idx) {
    const detailLink = frontendUrl + (frontendUrl.indexOf('?') === -1 ? '?' : '&') + 'prop_id=' + encodeURIComponent(p.prop_id);
    return {
      type: 'box',
      layout: 'vertical',
      margin: 'md',
      paddingAll: '10px',
      backgroundColor: '#F8FAFC',
      cornerRadius: '8px',
      action: { type: 'uri', label: '查看詳情', uri: detailLink },
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: (idx + 1) + '. ' + p.community_name, weight: 'bold', size: 'sm', color: '#0F172A', flex: 4, wrap: true },
            { type: 'text', text: p.score_total + '分', weight: 'bold', size: 'sm', color: '#059669', align: 'end', flex: 1 }
          ]
        },
        {
          type: 'text',
          text: p.city_district + '｜總價 ' + p.total_price_min + '萬｜淨單價 ' + p.unit_price_net + '萬/坪｜實登比 ' + (p.price_to_lvr_ratio || '--') + '%',
          size: 'xs',
          color: '#475569',
          margin: 'xs',
          wrap: true
        }
      ]
    };
  });

  if (itemRows.length === 0) {
    itemRows.push({
      type: 'text',
      text: '目前尚無符合條件之追蹤物件',
      size: 'sm',
      color: '#64748B',
      margin: 'md'
    });
  }

  return {
    type: 'flex',
    altText: '🏠 本週看房週報（' + summary.date + '）',
    contents: {
      type: 'bubble',
      size: 'giga',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#0F172A',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: '🏠 本週看房週報（' + summary.date + '）', color: '#FFFFFF', weight: 'bold', size: 'lg' },
          {
            type: 'text',
            text: '新增 ' + summary.newCount + ' 筆｜降價 ' + summary.dropCount + ' 筆｜排除高架50m內 ' + summary.highwayExcludedCount + ' 筆',
            color: '#94A3B8',
            size: 'xs',
            margin: 'sm',
            wrap: true
          }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        contents: [
          { type: 'text', text: '本週高分精選 Top 5', weight: 'bold', size: 'md', color: '#1E293B' }
        ].concat(itemRows)
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#2563EB',
            action: { type: 'uri', label: '開啟買房決策儀表板', uri: frontendUrl }
          }
        ]
      }
    }
  };
}
