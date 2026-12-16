# 🏠 個人買房房源聚合與決策輔助系統（MVP v1.0）

依據 `estate tool spec.md` 完整實作之 **Google Sheets + Google Apps Script（GAS）+ RWD PWA + LINE Messaging API** 買房決策輔助工具。

## 📁 專案結構

```text
house-hunting-tool/
├── gas/                        # Google Apps Script 後端引擎（貼入 Google Sheets 的 Apps Script）
│   ├── Code.gs                 # doGet / doPost 6 大 API 端點路由器
│   ├── Database.gs             # 6 張工作表 Schema、一鍵 initDatabase() 與讀寫層
│   ├── Parser.gs               # 591/樂居/信義/永慶/好房網 HTML/JSON-LD/純文字解析器
│   ├── Deduplication.gs        # 跨平台 50m + 100分相似度（>=80分）去重合併與降價追蹤
│   ├── GeoAndEnrich.gs         # WGS84→TWD97 (EPSG:3826) 高架 50m 緩衝檢測、捷運、實登比對
│   ├── FinanceAndScore.gs      # 車位拆算、30年2.5%月付紅綠燈、硬性門檻、100分綜合評分
│   └── WeeklyReport.gs         # 每週四 22:00 分批接力排程與 LINE Flex Message 週報卡片
├── web/                        # 前端 RWD 網頁與 PWA（可本機直接開或部署 GitHub Pages）
│   ├── index.html              # 主介面（快速匯入、卡片清單、Leaflet 地圖、詳情與看房筆記抽屜）
│   ├── commute.html            # 小工具 A：通勤時間試算器（可獨立開或帶 ?prop_id= 連動）
│   ├── renovation.html         # 小工具 B：裝潢與交屋預備金試算器（可獨立開或帶 ?prop_id= 連動）
│   ├── manifest.json           # PWA 設定檔（支援手機加入主畫面）
│   ├── sw.js                   # Service Worker
│   └── js/
│       ├── engine.js           # 前端同步版 GIS/去重/財務/評分引擎＋本機展示模式＋GAS API 客戶端
│       └── app.js              # 主介面互動邏輯
└── README.md                   # 本部署與使用指南
```

---

## ⚡ 方式一：立即在本機體驗（免設定直接開啟）

前端內建「**本機展示模式**（`localStorage`）」與五區（三重、新莊、板橋、蘆竹、大同大橋頭）示範物件，包含多平台合併降價物件與 1 筆距台 64 線 `<50m` 自動排除物件：

1. 直接用瀏覽器開啟 `web/index.html`（或用任意靜態伺服器如 `npx serve web` / VS Code Live Server）。
2. 可立即測試：
   - **房源清單**：篩選區域、排序淨單價／開價實登比、檢視月付紅綠燈。
   - **空間地圖**：疊加國道／快速道路 50m 紅色緩衝帶、捷運 500m/800m 同心圓、大橋頭 1.2km 範圍。
   - **詳情抽屜**：跨平台比價表、歷史開價折線圖、現場看房檢核筆記。
   - **快速匯入與半自動貼文字**：貼上 591/樂居文字自動擷取並觸發去重合併與高架 50m 檢測。
   - **小工具 A（`commute.html`）與小工具 B（`renovation.html`）**：試算並一鍵回寫至房源。

---

## ☁️ 方式二：正式部署至 Google Sheets + GAS + LINE

### 步驟 1：建立 Google 試算表與 Apps Script
1. 在 Google Drive 建立一份新試算表，命名為 **`House_Hunting_DB`**。
2. 點選上方選單 **`擴充功能` → `Apps Script`**。
3. 在左側檔案區依序建立 7 個檔案，並將 `gas/` 目錄下對應檔案內容貼上：
   - `Code.gs`
   - `Database.gs`
   - `Parser.gs`
   - `Deduplication.gs`
   - `GeoAndEnrich.gs`
   - `FinanceAndScore.gs`
   - `WeeklyReport.gs`

### 步驟 2：初始化資料庫與排程
1. 在 Apps Script 編輯器上方函式下拉選單選擇 **`initDatabase`** → 點選「執行」並授予試算表權限。
   - 系統會自動建立 `Properties`、`Listings_Raw`、`Price_History`、`Viewing_Notes`、`LVR_Reference`、`Config` 六個工作表與預設參數。
2. 選擇 **`setupWeeklyTrigger`** → 點選「執行」，即完成 **每週四 22:00** 自動重算與 LINE 推播排程。

### 步驟 3：設定 LINE Messaging API（選填，週報推播用）
回到 Google Sheets 的 **`Config`** 工作表，填入：
- `line_channel_access_token`：LINE Developers Console 取得的 Channel Access Token
- `line_user_id`：你的 LINE User ID
- `webapp_frontend_url`：你部署前端網頁的網址（例如 GitHub Pages URL）
- `google_maps_api_key`：Google Maps Geocoding API Key（選填，用於將地址自動轉經緯度）

### 步驟 4：部署 GAS Web App 並串接前端
1. 在 Apps Script 右上角點選 **`部署` → `新增部署作業`**。
2. 類型選擇 **`網頁應用程式`**，執行身分選「**我**」，誰可以存取選「**所有人**」，按「部署」。
3. 複製產生的 Web App URL（`https://script.google.com/macros/s/.../exec`）。
4. 開啟前端 `web/index.html` → 點選右上角 **`⚙️ 設定`** → 貼上 Web App URL 並儲存，狀態燈將切換為 **● GAS 雲端同步模式**。

### 步驟 5：部署前端 PWA（手機加入主畫面）
將 `web/` 資料夾推送至 GitHub 並開啟 **GitHub Pages**（或部署於 Cloudflare Pages / Vercel），用手機 Safari / Chrome 開啟網址並點選「**加入主畫面**」即可全螢幕操作。
