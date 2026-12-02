# PITSTOP PANIC

三個人搭一台高速行駛的卡通掀背車，其中一個是內鬼。修車、搶方向盤、在崩塌的高架橋上衝向終點。
瀏覽器遊戲（PC、Mac、iPhone、Android、平板），3 名真人玩家連線。

![主選單](docs/screenshots/01-menu.png)

| 大廳 | 駕駛中 |
|---|---|
| ![大廳](docs/screenshots/02-lobby.png) | ![駕駛中](docs/screenshots/04-driver.png) |

## 目前進度

| 階段 | 狀態 |
|---|---|
| Phase 0 盤點 | 完成（`docs/AUDIT.md`） |
| Phase 1 三人連線原型 | **完成**：過關標準有自動化測試（見下方「測試」） |
| Phase 2 車輛與移動系統（抓握、甩飛、故障維修） | **完成**：慣性滑動、抓握、甩飛與安全繩（爬回／救援／重生）、9 種故障、6 件工具、修補包、氮氣與引擎熱度、請求讓位與強行搶奪、駕駛端車輛預測 |
| Phase 3 內鬼與推理 | **完成**：隨機 1 名內鬼（只有自己知道）、剪繩、破壞零件、緊急投票、勝負條件 |
| Phase 4 道路陷阱、崩塌線、完整勝負 | **完成**：4 種道路陷阱、無人機、崩塌線、內鬼呼叫無人機；隨機故障已移除。數值待真人試玩調整 |
| Phase 5 完整遊戲體驗 | **完成**：車庫（車漆）、商店（金幣）、個人資料（戰績）、事件音效 |
| AI 隊友 | **完成**：房主在大廳加入 AI，2 人（甚至 1 人）也能開局 |
| Phase 6 手機與效能 | **完成**：觸控操作、動態解析度、效能面板、按鍵重新綁定、比賽中螢幕常亮 |

每次工作的細節、測試結果與已知問題在 `docs/DEVLOG.md`。

## 直接玩（claude.ai 網址版）

https://claude.ai/artifact/JzbtQHJeE3uCmZbJ2B7rFG

- 一個人：主選單的「教學」。
- 三個人：擁有者從 claude.ai 的分享選單邀請朋友（要登入 Claude；公開連結只能玩教學）。一人建立房間並複製邀請連結，另外兩人打開連結或輸入房號。
- 建房的人的頁面就是伺服器，請讓它保持在前景（D-028）。
- 自己重新建置：`node tools/build-artifact.ts --url=<artifact 網址>`，輸出在 `dist/artifact/`。

## 不用登入的網頁版

**https://jh10631507-rgb.github.io/pitstop-panic/** ：任何人打開就能玩，一人建房、按「複製邀請連結」傳給另外兩人。

`node tools/build-artifact.ts --target=web` 輸出 `dist/web/`，可以放在任何靜態網站（例如 GitHub Pages）。
玩家之間用 WebRTC 直連，找房間與配對走公開的免費 MQTT broker（D-033），不需要任何帳號。

## 需求

- **Node.js 22.18 以上**（直接執行 TypeScript，不需要編譯）。檢查：`node --version`
- 遊戲本身沒有任何執行期套件：**玩遊戲不需要 `npm install`**。

## 快速開始（一台電腦）

```bash
npm run dev
```

打開 http://localhost:8080 。同一台電腦開 3 個分頁（或 3 個不同瀏覽器）就能湊滿 3 人測試：第一個分頁「建立房間」，按「複製邀請連結」，貼到另外兩個分頁。

## 用三台裝置在區域網路測試

1. 電腦與手機連同一個 Wi-Fi。
2. 電腦執行 `npm run dev`，終端機會印出區域網路網址，例如 `http://192.168.1.23:8080/`。
3. 電腦開這個網址並建立房間；手機用瀏覽器打開同一個網址，輸入 5 碼房號（或掃描／貼上邀請連結 `http://192.168.1.23:8080/?room=XXXXX`）。
4. 三人都按「我準備好了」，房主按「開始比賽」。

連不上時：確認電腦防火牆允許 Node 的 8080 埠；可用 `PORT=9000 npm run dev` 換埠。

### iPhone 需要 HTTPS 的情況

區域網路的 `http://` 可以直接玩。若需要 HTTPS（部分 iOS 功能、加入主畫面）：

- **自簽憑證**：`npm run cert`（需要 openssl），再用 `HTTPS_KEY=certs/key.pem HTTPS_CERT=certs/cert.pem npm run dev` 啟動，手機第一次開啟時同意憑證警告。
- **Tunnel**（不用處理憑證）：例如 `cloudflared tunnel --url http://localhost:8080` 或 `ngrok http 8080`，把產生的 https 網址傳給朋友，也可以讓不同網路的人一起玩。

## 幀率（120 fps）

- 遊戲繪製跟隨螢幕更新率，沒有上限；在 120 Hz／144 Hz 螢幕上以 120 fps 以上執行。內部解析度會依實際幀時間自動調整（設定 → 畫質「自動」）。
- 按 **F3** 打開效能面板：fps、幀時間 p95、CPU 毫秒、draw call、解析度比例、網路延遲與流量。
- **60 Hz 螢幕最高就是 60 fps**（瀏覽器限制）。
- **iPhone／iPad 的 Safari 預設鎖 60 fps**。ProMotion 機型可到「設定 → App → Safari → 進階 → 功能旗標」關閉「Prefer Page Rendering Updates near 60fps」，重開 Safari 後即可 120 fps。Android Chrome 在高更新率螢幕上預設就是全速。
- 低耗電模式會讓手機降頻。

## 操作

| 動作 | PC | 手機 |
|---|---|---|
| 移動 | WASD／方向鍵 | 左側浮動搖桿 |
| 視角 | 滑鼠（點畫面接管游標） | 右側拖曳 |
| 蹲下 | C（切換） | 蹲下按鈕 |
| 坐上駕駛座 | 在座椅旁按住 E 1 秒 | 按住互動 |
| 離開駕駛座 | 駕駛中按 E | 離座按鈕 |
| 駕駛 | W 油門、S 煞車（停住後倒車）、A D 轉向 | 油門／煞車按鈕＋搖桿轉向 |
| 氮氣 | 駕駛中按空白鍵（每局 3 次） | 氮氣按鈕 |
| 請求讓位／強行搶方向盤 | 駕駛座有人時輕按 E／按住 E 3 秒 | 互動鈕 |
| 抓握（防甩飛） | 在車頂行李架、車門把手、後車廂邊框、引擎蓋前緣旁按住 Shift | 抓握按鈕（切換） |
| 拿／放工具 | 看著後車廂紅色工具箱上的工具按 E | 互動鈕 |
| 修理 | 拿對工具、看著故障零件按住 F | 修理按鈕（按住） |
| 修補包 | 看著後車廂尾端的修補包按住 E 2 秒 | 按住互動 |
| 被甩飛 | 連按空白鍵沿安全繩爬回；隊友在車尾按住 E 2 秒可以拉你回來 | 爬回按鈕 |
| 打無人機 | 爬上車頂、往上看、靠近無人機按 E 三下 | 互動鈕 |
| 發起投票 | V（開賽 30 秒後，每人每局一次）；投票用滑鼠或數字鍵 1～3 | 右上「投票」鈕 |
| 內鬼技能（只有內鬼） | 按住 G：車尾剪繩／看著零件破壞／其他地方呼叫無人機 | 「破壞」鈕（按住） |
| 選單 | Esc | 選單按鈕 |
| 效能面板 | F3 | 設定 → 介面 → 顯示幀率 |

## 正式部署

```bash
npm install          # 只安裝開發工具（TypeScript、esbuild、Playwright）
npm run build        # 輸出 dist/public（約 356 KB 傳輸量）
npm start            # 單一 Node 程序：網頁＋WebSocket，預設 0.0.0.0:8080
```

環境變數：`PORT`、`HOST`、`HTTPS_KEY`、`HTTPS_CERT`、`PITSTOP_MATCH_DIR`（對局紀錄資料夾，預設 `logs/matches`）。
任何能跑 Node 22 長時間程序並支援 WebSocket 的主機都可以（VPS、Render、Fly.io、Railway 等）；健康檢查網址 `/healthz`。
房間狀態在記憶體中，請只跑一個程序（不要水平擴展）。

## 測試

```bash
npm install
npx playwright install chromium   # 端對端測試用；也可設定 PW_CHROME=/path/to/chrome
npm test                          # 單元、遊戲邏輯、真實 WebSocket 整合（64 項）
npm run test:e2e                  # 3 個瀏覽器客戶端的 Phase 1 過關測試
npm run typecheck                 # TypeScript strict 型別檢查
```

端對端測試會：真的點按鈕建房 → 另外兩個客戶端用邀請連結加入 → 準備 → 開始 → 一人在車上走動並比對另外兩人看到的位置 → 一人長按 E 坐上駕駛座、開到 120 km/h → 在第三人的畫面追蹤其他玩家的螢幕座標量測抖動，並檢查手機觸控介面與直式提示。
有 GPU 的電腦可設 `PW_GPU=1`（不用軟體繪製），`PW_HEADED=1` 可看到瀏覽器畫面。

## 專案結構

```
shared/   伺服器與客戶端共用：數值設定、種子道路、車輛物理、車上走動、通訊協定
server/   Node 伺服器：WebSocket、靜態檔、大廳、房間模擬（30 Hz）
client/   瀏覽器：WebGL2 渲染器、3D 場景、網路同步、輸入、UI、語系
tests/    unit／logic／net（node:test）、e2e（Playwright）
tools/    正式版建置、字型子集、自簽憑證
docs/     AUDIT、DEVLOG、DECISIONS、BALANCE、PROTOCOL、CREDITS
```

## 文件

- `docs/AUDIT.md`：Phase 0 盤點與開發方案
- `docs/DEVLOG.md`：每階段完成項目、測試結果、已知問題
- `docs/DECISIONS.md`：技術與設計決策（含為何不用 Three.js、為何角色是原創修車廠物件）
- `docs/BALANCE.md`：數值與調整依據
- `docs/PROTOCOL.md`：網路訊息格式
- `docs/CREDITS.md`：字型授權與素材來源
