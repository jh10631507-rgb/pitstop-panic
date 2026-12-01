# 網路協定（PROTOCOL）

版本：`PROTOCOL_VERSION = 1`（`shared/config.ts`）。型別定義與編碼器在 `shared/protocol.ts`，伺服器與客戶端共用。

## 連線

- WebSocket 路徑：`/ws`（同一個 Node 程序也提供網頁）。
- 文字訊息 = JSON 控制訊息；二進位訊息 = 高頻資料（小端序）。
- 單一訊息上限 64 KB（超過即以 1009 關閉）；每秒最多 90 則（超過丟棄，超過 270 則斷線）。
- 伺服器每 2 秒在大廳重送房間狀態；客戶端每 2 秒送 `ping`。

## JSON：客戶端 → 伺服器

| `t` | 欄位 | 說明 |
|---|---|---|
| `hello` | `v`, `name`, `uid`, `token?` | 第一則訊息。帶 `token` 表示重連，伺服器恢復原本的 session 與房間 |
| `create` | `dev?: { straightRoad? }` | 建立房間；`dev` 只在伺服器以 `--dev` 啟動時生效 |
| `join` | `code` | 以房號加入（伺服器會正規化大小寫與空白） |
| `quick` | | 加入任一等待中的房間，沒有就建立 |
| `leave` | | 離開房間 |
| `ready` | `ready` | 準備／取消準備 |
| `char` | `character` | 選角色：`cone`｜`can`｜`nut`，同房間不可重複 |
| `name` | `name` | 改暱稱（最多 12 字，移除控制字元） |
| `kick` | `id` | 房主踢人（只限大廳） |
| `start` | | 房主開始（需 3 人都準備好且在線） |
| `again` | | 結算時投票再來一局（三人都投就直接重開） |
| `tolobby` | | 結算時回到大廳 |
| `ping` | `ct`, `rtt?` | 延遲量測；`rtt` 是客戶端量到的往返時間，顯示在大廳 |
| `callVote` | | 比賽中發起投票（每人每局一次，開賽 30 秒後，D-041） |
| `vote` | `target` | 投票：玩家 id，`0` = 跳過；不能投自己、每次投票只能投一次 |

## JSON：伺服器 → 客戶端

| `t` | 欄位 | 說明 |
|---|---|---|
| `welcome` | `token`, `resumed` | 連線成功；客戶端把 `token` 存在 sessionStorage |
| `room` | `room: RoomView`, `youId` | 房間狀態（玩家、房主、準備、延遲、在線、階段） |
| `left` | `reason` | 離開房間：`kicked`｜`closed`｜`left` |
| `start` | `info: RaceStartInfo` | 開賽：道路種子、是否直線、你的玩家 id、玩家列表、倒數與發車 tick、**你的身分 `role`**（`crew`｜`impostor`｜`none`，只有自己的）、`hasImpostor` |
| `phase` | `phase`, `tick` | 階段改變（`race`） |
| `results` | `result`, `votes` | 結算：原因（`finish`｜`destroyed`｜`timeout`｜`abandoned`｜`caught`｜`misvote`）、勝方 `winner`、被投出的 `ejected`、距離、用時、HP、撞擊次數；每人駕駛時間、修理次數、救援次數與**公開的身分** |
| `meeting` | `by`, `endsTick` | 有人發起投票 |
| `ballots` | `voted` | 已投票的人（不公開投給誰） |
| `verdict` | `tally`, `ejected` | 投票結果：每個選項的票數（`id` 0 = 跳過）、被投出的人（0 = 沒有） |
| `votes` | `votes` | 再來一局的投票者 id |
| `evt` | `e: 'impact'`, `side`, `speed`, `damage` | 撞護欄 |
| `evt` | `e: 'seat'`, `id`, `seated` | 有人坐上／離開駕駛座 |
| `pong` | `ct`, `tick` | 回應 `ping` |
| `err` | `code` | 錯誤碼：`ROOM_NOT_FOUND`、`ROOM_FULL`、`ROOM_IN_PROGRESS`、`NOT_HOST`、`NOT_READY`、`BAD_REQUEST`、`VOTE_UNAVAILABLE`、`NAME_INVALID`、`CHARACTER_TAKEN`、`VERSION`、`RATE_LIMIT`、`NOT_IN_ROOM` |

## 二進位：輸入（客戶端 → 伺服器，30 Hz，15 bytes）

| 位移 | 型別 | 欄位 | 編碼 |
|---|---|---|---|
| 0 | u8 | 類型 | `1` |
| 1 | u32 | seq | 每局從 1 開始遞增 |
| 5 | u8 | buttons | bit0 蹲下、bit1 互動（按住）、bit2 離座（單次）、bit3 氮氣（按下）、bit4 抓握（按住）、bit5 修理（按住）、bit6 爬回（按下）、bit7 內鬼技能（按住，D-040；車組員送了也沒用） |
| 6 | i8 | moveX | ×127，右 + |
| 7 | i8 | moveY | ×127，前 + |
| 8 | u16 | yaw | 相對車輛，0..2π → 0..65535 |
| 10 | i16 | pitch | ×10000 |
| 12 | u8 | throttle | ×255 |
| 13 | u8 | brake | ×255（停住時＝倒車） |
| 14 | i8 | steer | ×127，右 + |

伺服器規則：
- `seq` 必須大於上一筆，否則丟棄並記錄（重複、過期）；跳號超過 600 也丟棄。
- 每位玩家佇列最多 30 筆；超過丟最舊的並記錄。每 tick 處理 1 筆，佇列超過 3 筆時處理 2 筆追上。
- 伺服器只接受「意圖」：位置由伺服器依輸入計算，客戶端無法傳送座標。互動距離、按住時間都由伺服器判定。
- 客戶端預測使用編碼後再解碼的同一組數值（`quantizeInput`），伺服器每 tick 把玩家座標量化到 mm，兩邊從完全相同的狀態出發。

## 二進位：快照（伺服器 → 客戶端，20 Hz）

每位接收者各送一份（`ack` 不同；Phase 3 起也會依身分過濾內容）。

| 區段 | 欄位 | 型別 |
|---|---|---|
| 標頭（10 B） | 類型 `2`、tick、ack（此玩家最後處理的 seq）、階段 | u8、u32、u32、u8 |
| 車輛（69 B） | 原點位置 xyz | f32×3 |
| | 姿態四元數 | i16×4（×32767） |
| | 線速度、角速度 | f32×3、f32×3 |
| | 道路弧長 s | f32 |
| | 方向盤、HP、側向 G、縱向 G、旗標 | i8、u8、i8（×50）、i8（×50）、u8 |
| | 四輪懸吊壓縮量、四輪轉角 | u16×4、u16×4 |
| 零件（52 B，Phase 2） | 引擎熱度 ×255、氮氣（低 4 位元剩餘次數，bit7 作用中） | u8、u8 |
| | 四輪狀態（低 3 位元：0 正常、1 慢漏氣、2 爆胎、3 鬆動；bit3 懸吊斷裂） | u8×4 |
| | 引擎（bit0 起火、bit1 熄火）、車體（bit0 引擎蓋彈開、bit1 泥巴、bit2 電瓶短路） | u8、u8 |
| | 修補包剩餘、請求讓位的玩家 id | u8、u8 |
| | 6 件工具：持有者（0 工具箱、255 掉在車上、其他＝玩家 id）、掉落位置 xyz（mm） | （u8＋i16×3）×6 |
| 無人機（9 B，Phase 4） | 狀態（0 無、1 飛近、2 懸停、3 墜落）、位置 xyz（車輛本地座標，mm）、懸停剩餘秒數 ×10、已被打幾下 | u8、i16×3、u8、u8 |
| 崩塌線（2 B） | 落後車子的距離 (m)；65535 = 這局沒有 | u16 |
| 只給收件人（2 B） | 內鬼技能冷卻秒數、剪繩冷卻秒數（車組員一律 0） | u8、u8 |
| 玩家數 | | u8 |
| 每位玩家（17 B） | id、旗標、層、xyz（車輛本地座標，mm）、yaw、pitch、長按進度、動作、附加資料、手上工具 | u8、u8、u8、i16×3、u16、i16、u8、u8、u8、u8 |

車輛旗標：bit0 擦到護欄、bit1 有駕駛、bit2 發車自動駕駛中、bit3 停車中。
玩家旗標：bit0 在線、bit1 蹲下、bit2 坐在駕駛座、bit3 正在長按、bit4 抓握中、bit5 被甩飛（安全繩拖行）、bit6 被推到車身外緣、bit7 安全繩被剪斷（Phase 3）。
玩家動作（`act`）：0 無、1 坐上空駕駛座、2 強行搶奪、3 救援、4 爬回（附加資料＝重生倒數 ×10）、5 修理（附加資料＝目標編號）、6 修補包、7 剪繩、8 破壞（附加資料＝目標編號）。7、8 只會出現在內鬼自己的快照；其他人收到的是 3、5（資訊隔離，D-039）。
工具編號：1 千斤頂、2 補胎工具、3 扳手、4 滅火器、5 刮水器、6 絕緣手套（0 = 沒拿）。

三名玩家時每則 196 bytes，20 Hz 約 3.8 KB/s（規格上限 30 KB/s）。PROTOCOL_VERSION 4。

### 事件（JSON `evt`，Phase 2 新增）

`fault`（故障發生：fault、target）、`fixed`（修好：fault、target、by）、`nitro`（left）、`fling`（id 被甩飛）、`back`（id 回到車上，how = climb／rescue／respawn，救援時帶 by）、`kit`（by、left）、`seatReq`（id 請求讓位）、`grab`（id 強行搶走方向盤，from 原駕駛）。

Phase 3、4 新增：`cut`（id 的安全繩被剪斷，不說是誰剪的）、`trap`（kind = spikes／oil／mud／pothole）、`drone`（state = incoming／down（by）／bomb）、`collapse`（崩塌線追上車子，最多每 5 秒一次）。

## 時間與插值

- 伺服器 tick = 1/30 秒；快照在每 3 個 tick 中送 2 次（20 Hz，間隔 33／67 ms 交錯，客戶端以 tick 為時間戳插值）。
- 客戶端估計伺服器時鐘（偏向最短延遲），渲染時間 = 伺服器時間 − 插值延遲（100 ms，網路不穩時自動加大到最多 400 ms），渲染時鐘每幀依真實時間前進並以小增益修正，不會跳格。
- 超過最新快照時，車輛位置最多外插 3 tick。

## 重連

- 斷線後客戶端自動重試（間隔逐漸拉長），60 秒內帶 `token` 送 `hello` 即可恢復同一個玩家；伺服器重送 `room`、`start`、`phase`（以及結算中的 `results`），輸入序號從 1 重新開始。
- 斷線期間其他人看到該玩家標示斷線、角色蹲低不動；駕駛斷線會自動離座。
- 超過 60 秒：玩家被移出房間（Phase 3 起依身分處理勝負）。

## artifact 傳輸（claude.ai 頁內主機，D-028～D-030）

JSON 與二進位訊息的內容完全相同，只是改由 `room` 能力的 presence 承載。presence 頂層欄位一律是 `pp`。

大廳（所有開著頁面的人）——只有主持房間的頁面設定：

```
{ pp: { v: 1, ep: <主機頁面編號>, pv: <PROTOCOL_VERSION>, pk: <主機公鑰>, ads: [ { c: 房號, n: 人數, m: 上限, p: 階段, x: 1=開發房 } ] } }
```

房間 `pp-<房號小寫>`：

```
主機： { pp: { v: 1, r: 'h', c: 房號, ep, pk, ch: { <玩家 peer>: <加密封包>, ... } } }
玩家： { pp: { v: 1, r: 'c', c: 房號, h: <主機 peer>, ep, pk: <玩家公鑰>, cn: <握手編號>, d: <加密封包> } }
```

加密封包 = base64(IV 12 bytes ‖ AES-GCM 密文)，附加資料 `pp1:h2c:<cn>` 或 `pp1:c2h:<cn>`。明文格式（小端序）：

| 方向 | 欄位 |
|---|---|
| 主機 → 玩家 | u8 版本=1、u8 種類=1、u32 握手編號、u32 已收序號、u32 首筆序號、u8 訊息數、u16 快照長度、快照、訊息×(u16 長度＋UTF-8 JSON) |
| 玩家 → 主機 | u8 版本=1、u8 種類=2、u32 已收序號、u32 首筆序號、u8 訊息數、u32 首筆輸入編號、u8 輸入數、輸入×15 bytes、訊息×(u16 長度＋UTF-8 JSON) |

- 握手：玩家產生新的 `cn`，第一則可靠訊息是 `hello`（有重連憑證就附上），接著 `join`。主機看到新的 `(peer, cn)` 就建立一條連線。
- 主機超過 6 秒沒有新封包 → 玩家換新的 `cn` 重新握手（用憑證接回原位置）；主機離開房間 15 秒，或 `ep` 改變（主機重新整理）→ 房間結束。
- 玩家離開房間 presence 10 秒 → 主機視為斷線（駕駛離座，60 秒內可重連）。

## 網頁版傳輸（不用登入，D-033）

`client/net/webRoom.ts` 用 MQTT＋WebRTC 實作與 `room` 能力相同的介面，presence 內容（`pp` 欄位）與上一節完全相同。

| 用途 | 路徑 | 內容（JSON） |
|---|---|---|
| 房間狀態 | MQTT `<ns>/r/<房間>`（大廳是 `lobby`） | `{k:'p', f:<peer>, s:<序號>, p:<presence>}`；加入時 `{k:'q', f}` 請大家回報；離開 `{k:'b', f}` |
| WebRTC 配對 | MQTT `<ns>/s/<對方 peer>` | `{k:'o'｜'a', f, n:<配對編號>, sdp}`（不分段 ICE：收集完候選才送） |
| 遊戲房內的 presence | WebRTC 資料通道 `pp` | `{r:<房間>, s:<序號>, p:<presence>}`、離開 `{r, k:'b'}` |

- `<ns>` = `ppanic/w1/<網站位址雜湊>`；peer 是每個頁面隨機的 12 字元標籤。
- 序號從頁面加入房間的時間（毫秒）起算，兩條路徑同時送時舊的一律丟掉。
- 每 2 秒經 MQTT 送一次完整 presence（心跳），7 秒沒聽到就視為離開。
- 字典序較小的 peer 發起 WebRTC；12 秒沒打通就重試（最多 4 次），這段期間走 MQTT 轉送。
