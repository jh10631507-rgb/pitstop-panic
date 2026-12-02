# 交接文件：PITSTOP PANIC

給接手的 AI（或人）。先讀這份，再讀 `README.md`、`docs/DECISIONS.md`、`docs/PROTOCOL.md`。

## 1. 專案是什麼

3 人連線（2 名車組員＋1 名內鬼）的瀏覽器遊戲：車在高速公路上開，玩家在車上走動、爬車頂、修車。
原始規格是使用者上傳的繁體中文文件（不在 repo 內）。使用者在手機上玩，回覆請用**繁體中文**。

規格中不能違反的限制：
- 不用真實車廠、商標；不用有版權的素材（使用者提過海綿寶寶，已拒絕，角色是原創）。
- 沒有真實付款、沒有原生 App／Roblox。
- 正式對戰不加 AI 機器人（只有測試用的無頭客戶端）；單人只限教學關。
- 伺服器權威、30 Hz 模擬、20 Hz 快照；UI 目標 120 fps。

## 2. 現況

| 階段 | 狀態 |
|---|---|
| Phase 1 基礎（連線、房間、車、走動、渲染、教學關） | 完成 |
| 無登入網頁版（GitHub Pages） | 完成，線上可玩 |
| Phase 2 抓握、甩飛、安全繩、故障、工具、修理、氮氣、駕駛權 | 完成（數值是初始值） |
| Phase 2 尾巴：駕駛端車輛預測 | 完成（D-037） |
| Phase 3 內鬼、剪繩、投票、勝負 | 完成（D-039～D-041，數值是初始值） |
| Phase 4 道路陷阱、無人機、崩塌線、內鬼技能；移除隨機故障 | 完成（D-038、D-040，數值是初始值） |
| Phase 5 車庫、商店、個人資料、音效 | 完成（D-042） |
| Phase 6 按鍵綁定、螢幕常亮 | 完成（D-043） |
| AI 隊友（2 人也能玩） | 完成（D-044，`server/bots.ts`） |
| 數值真人試玩調整 | **未做**（需要 3 位真人） |

線上網址：https://jh10631507-rgb.github.io/pitstop-panic/
GitHub：https://github.com/jh10631507-rgb/pitstop-panic （原始碼在 `main`，網站成品在 `gh-pages`）

## 3. 怎麼跑

需要 Node 22（原生 TypeScript，不用編譯；只能用「可擦除」語法：不能用 enum、namespace、參數屬性）。

```
npm install           # 需要網路；esbuild、playwright
npm run typecheck
npm test              # 123 個單元／邏輯／網路測試，約 1 分鐘
npm run test:e2e      # 4 個瀏覽器 e2e（Playwright），約 3～4 分鐘
npm run dev           # 開發伺服器，另開網頁 http://localhost:PORT/?test=1&straight=1
node --disable-warning=ExperimentalWarning tools/build-artifact.ts --target=web   # 產生 dist/web
```

網址參數：`?test=1` 或 `#test` 開測試鉤子 `window.__pp`；`#dev` 建開發房（可單人開始）；`straight=1` 直線測試路（沒有隨機故障）。

## 4. 架構（三種部署共用同一套邏輯）

```
shared/   純 TS：設定、協定、車輛物理、玩家運動、車體座標、零件與故障定義
server/   Room（單場比賽，權威模擬）、Lobby（建房／加入／快速加入）、carSystems（熱度、故障）、ws（自製 WebSocket）
client/   渲染（WebGL2 卡通）、遊戲（race、input、touch、stage）、UI（hud、menu、panels）、net
```

`Room`／`Lobby` 是不依賴 Node 的純 TS，所以能跑在三個地方：

1. **Node 伺服器**（`server/main.ts`）：一般 WebSocket。
2. **claude.ai artifact 版**：頁面內自己當主機（`client/net/hostEngine.ts`），用 `room` 能力（presence）傳資料，加密（meshHost／meshClient／secureChannel）。需要登入 claude.ai，**不是**給朋友玩的路。
3. **網頁版（無登入，目前主要用這個）**：房主的瀏覽器當主機；用公開 MQTT broker（emqx、hivemq）配對與信令，WebRTC DataChannel 直連，連不上時走 MQTT 轉送（`client/net/webRoom.ts`、`mqtt.ts`）。

用戶端一律透過 `NetLike` 介面（`client/net/types.ts`）收發，所以三種傳輸對遊戲碼是透明的。

## 5. 重要設計與地雷

- **所有決策有編號**在 `docs/DECISIONS.md`（D-001…D-041，其中 D-033 是網頁版、D-035 駕駛權、D-036 慣性不預測、D-037 車輛預測、D-038 AI 導演、D-039～D-041 內鬼與投票）。改設計前先看有沒有相關決策，並續編新編號。
- **協定版本 4**（`PROTOCOL_VERSION`）。改快照或輸入格式要同步：`shared/protocol.ts`、`docs/PROTOCOL.md`、`tests/unit/protocol.test.ts`，並提高版本號。三人快照 196 B。快照是**每位收件人各編一次**：內鬼的剪繩／破壞動作在別人的快照裡偽裝成救援／修理，技能冷卻只寫給內鬼（`server/room.ts` 的 `sendSnapshots`）。身分只在自己的 `start` 訊息，結算才公開。
- **所有互動判定都在伺服器**（`server/room.ts` 的 `applyInput`）。客戶端只做提示（`client/game/race.ts` 的 `aimPrompt`、`inertia` 不預測），兩邊都用 `shared/parts.ts` 的 `pickTarget`，改瞄準規則要兩邊一起。
- **客戶端不能 import `server/` 檔案**：開發伺服器只提供 client 與 shared，一旦引用整頁會載不起來（曾經踩過）。測試鉤子要放在 Room 的方法上（例：`debugFault`）。
- **背景分頁的 `requestAnimationFrame` 會停**：`client/main.ts` 的 `backgroundStep` 用計時器維持約 10 Hz 的輸入與網路；網頁版的 `onPeers` 批次也有計時器備援。別移除。
- **GitHub Pages 會快取舊檔**：build 時資源網址帶內容雜湊（`main.js?v=...`）。部署流程：`build-artifact.ts --target=web` → 把 `dist/web` 內容整個複製到 `gh-pages` 分支（含 `.nojekyll`）→ push。更新後約 1～3 分鐘才生效，手機可能還要等。
- **沙箱網路**：這個環境的 Bash 不能裝套件、也連不到 github.io；網頁驗證要用內建瀏覽器（Claude Browser）。接手者的環境可能不同。
- **故障來源**（D-038）：陷阱（`shared/traps.ts`，種子決定，客戶端畫在路面）、無人機與崩塌線（`server/director.ts`）、內鬼技能（`room.ts` 的 `impostorSkill`）、撞擊與過熱。隨機故障已關（`FAULT.WEAR_ENABLED`）。直線測試路沒有陷阱、無人機、崩塌線；教學只有陷阱。測試鉤子：`room.debugDrone()`、`room.debugFault()`。
- **車輛預測**（D-037）：`client/net/vehiclePrediction.ts`，只在自己坐駕駛座、比賽中啟用；`race.ts` 裡插值車與預測車切換時有 0.4 秒平滑。改 `stepVehicle` 時兩邊自動一致。
- **Git 提交**要在結尾加上當時系統指定的 `Co-Authored-By`／`Claude-Session` 行；不要提交祕密（沒有 .env，也不應有）。

## 6. 接下來要做（建議順序）

1. **數值試玩調整。** Phase 2～4 都是初始值，見 `docs/BALANCE.md`（含「試玩時要特別看的」清單）。需要真人 3 人實測（至少一次跨網路），看內鬼勝率、崩塌線壓力、無人機頻率。
2. **更多外觀**：目前商店只有 8 種車漆（`shared/cosmetics.ts`），可以加角色配件；要跨裝置保存進度需要帳號／後端。
3. **網路穩健性：** 沒有 TURN，某些手機網路 WebRTC 打不通會退到 MQTT 轉送（延遲較高）。可考慮加 TURN；公開 broker 若掛掉則多人無法配對（教學仍可玩）。
4. 規格中的 AUDIT 項目見 `docs/AUDIT.md`。
5. 已知限制：網頁版／artifact 版的房主瀏覽器當主機，房主用開發者工具看得到所有人身分（D-039）；要真正隔離得改用 Node 伺服器部署。

## 7. 文件地圖

- `README.md`：怎麼玩（按鍵表、手機操作）、網址、建置。
- `docs/DECISIONS.md`：設計決策與原因。
- `docs/PROTOCOL.md`：網路協定、快照格式、事件。
- `docs/BALANCE.md`：數值表與調整紀錄。
- `docs/DEVLOG.md`：開發日誌（每個階段做了什麼、修了什麼）。
- `docs/AUDIT.md`：對照規格的檢核表。
- `docs/CREDITS.md`：字型與素材來源。
- `tests/`：`unit`、`logic`（Room 邏輯，含 `phase2.test.ts`）、`net`、`e2e`；`tests/helpers/lobbyHarness.ts` 可直接驅動 Room（不用網路）。

## 8. 提醒

- 動手前先跑 `npm test` 確認基線全綠（123 個）。
- 沙箱沒有網路裝套件時：把 `/opt/npm-tools/node_modules` 裡的 `esbuild`、`playwright`、`typescript`、`@types/node` 用符號連結放進 `node_modules/` 就能跑測試與建置（`node_modules` 已在 .gitignore）。
- 做完一個階段要更新：`docs/DEVLOG.md`、`docs/DECISIONS.md`、`docs/BALANCE.md`（若有數值）、`docs/PROTOCOL.md`（若改協定）、`README.md`。
- 使用者要的是「直接給網址就能玩」：改完要重新部署 `gh-pages`，並用瀏覽器實測一次再回報。
