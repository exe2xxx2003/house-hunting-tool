/**
 * 多平台房源網址解析器（HTML / JSON-LD / OpenGraph / 正則啟發式）
 * 對應系統規格書 Section 1, 6.1, 7
 */

/**
 * 判斷平台來源
 */
function detectPlatform(url) {
  const u = String(url || '').toLowerCase();
  if (u.indexOf('591.com.tw') !== -1) return '591';
  if (u.indexOf('leju.com.tw') !== -1) return '樂居';
  if (u.indexOf('sinyi.com.tw') !== -1) return '信義';
  if (u.indexOf('yungching.com.tw') !== -1) return '永慶';
  if (u.indexOf('housefun.com.tw') !== -1) return '好房網';
  if (u.indexOf('hbhousing.com.tw') !== -1) return '住商';
  if (u.indexOf('twhg.com.tw') !== -1) return '台灣房屋';
  return '手動匯入';
}

/**
 * 嘗試抓取並解析房源網址（若遭防爬蟲阻擋則回傳 needs_manual: true）
 */
function parsePropertyUrl(url, manualOverride) {
  const platform = detectPlatform(url);
  const parsed = {
    platform: platform,
    url: url || '',
    needs_manual: false,
    parse_note: ''
  };

  if (url && (!manualOverride || !manualOverride.skip_fetch)) {
    try {
      const res = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        followRedirects: true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'zh-TW,zh;q=0.9'
        }
      });
      const code = res.getResponseCode();
      const html = res.getContentText('UTF-8');

      if (code >= 400 || html.length < 1500 || /cloudflare|captcha|驗證您是人類|access denied/i.test(html)) {
        parsed.needs_manual = true;
        parsed.parse_note = '來源網站啟用防爬蟲保護（HTTP ' + code + '），請貼上網頁文字或手動補欄';
      } else {
        extractFromHtml_(html, parsed);
      }
    } catch (e) {
      parsed.needs_manual = true;
      parsed.parse_note = '無法自動抓取網頁：' + e.message;
    }
  }

  // 若有手動補欄或貼上文字解析結果，覆寫上去
  if (manualOverride && typeof manualOverride === 'object') {
    Object.keys(manualOverride).forEach(function(k) {
      if (manualOverride[k] !== '' && manualOverride[k] !== undefined && manualOverride[k] !== null) {
        parsed[k] = manualOverride[k];
      }
    });
    if (parsed.total_price_min && parsed.city_district) {
      parsed.needs_manual = false;
    }
  }

  return parsed;
}

/**
 * 從 HTML 擷取 Meta / JSON-LD / 關鍵欄位
 */
function extractFromHtml_(html, out) {
  // 1. og:title / <title>
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (ogTitle) out.raw_title = ogTitle[1].trim();

  // 2. JSON-LD
  const ldMatches = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  ldMatches.forEach(function(block) {
    try {
      const inner = block.replace(/<script[^>]*>|<\/script>/gi, '').trim();
      const obj = JSON.parse(inner);
      if (obj.geo && obj.geo.latitude && obj.geo.longitude) {
        out.lat = Number(obj.geo.latitude);
        out.lng = Number(obj.geo.longitude);
      }
      if (obj.address && typeof obj.address === 'object') {
        out.address_raw = (obj.address.addressRegion || '') + (obj.address.addressLocality || '') + (obj.address.streetAddress || '');
      }
      if (obj.offers && obj.offers.price) {
        const p = Number(obj.offers.price);
        out.total_price_min = p > 100000 ? Math.round(p / 10000) : p;
      }
    } catch (e) {}
  });

  // 3. 純文字啟發式抽取
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  extractFromPlainText_(text, out);

  if (!out.total_price_min || !out.city_district) {
    out.needs_manual = true;
    out.parse_note = '部分欄位未能自動辨識，請確認或補填後匯入';
  }
}

/**
 * 從純文字抽取關鍵房源資訊（也供半自動貼上文字使用）
 */
function extractFromPlainText_(text, out) {
  // 行政區
  const distMatch = text.match(/(新北|台北|臺北|桃園)市?\s*(三重|新莊|板橋|蘆竹|大同)區/);
  if (distMatch && !out.city_district) {
    out.city_district = distMatch[1].replace('臺', '台') + '市' + distMatch[2] + '區';
  }

  // 總價（萬）
  const priceMatch = text.match(/(\d{3,4}(?:\.\d+)?)\s*萬/);
  if (priceMatch && !out.total_price_min) {
    out.total_price_min = Number(priceMatch[1]);
  }

  // 權狀坪數
  const totalPingMatch = text.match(/(?:權狀|建坪|總坪數)[^\d]{0,6}(\d{2,3}(?:\.\d+)?)\s*坪/);
  if (totalPingMatch && !out.total_ping) out.total_ping = Number(totalPingMatch[1]);

  // 主建物
  const mainPingMatch = text.match(/主建物[^\d]{0,6}(\d{1,2}(?:\.\d+)?)\s*坪/);
  if (mainPingMatch && !out.main_ping) out.main_ping = Number(mainPingMatch[1]);

  // 附屬建物
  const subPingMatch = text.match(/附屬建物[^\d]{0,6}(\d{1,2}(?:\.\d+)?)\s*坪/);
  if (subPingMatch && !out.sub_ping) out.sub_ping = Number(subPingMatch[1]);

  // 格局
  const layoutMatch = text.match(/(\d房\d廳\d衛)/);
  if (layoutMatch && !out.layout) out.layout = layoutMatch[1];

  // 樓層
  const floorMatch = text.match(/(\d{1,2})\s*[F樓]\s*\/\s*(\d{1,2})\s*[F樓]/i);
  if (floorMatch && !out.floor_info) out.floor_info = floorMatch[1] + 'F/' + floorMatch[2] + 'F';

  // 屋齡
  const ageMatch = text.match(/屋齡[^\d]{0,4}(\d{1,2}(?:\.\d+)?)\s*年/);
  if (ageMatch && out.house_age === undefined) out.house_age = Number(ageMatch[1]);

  // 車位類型
  if (!out.parking_type) {
    if (/坡道平面|坡平/.test(text)) { out.has_parking = true; out.parking_type = '坡道平面'; }
    else if (/坡道機械|坡機/.test(text)) { out.has_parking = true; out.parking_type = '坡道機械'; }
    else if (/倉儲|機械塔/.test(text)) { out.has_parking = true; out.parking_type = '倉儲機械'; }
  }
}
