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

## JSON：伺服器 → 客戶端

| `t` | 欄位 | 說明 |
|---|---|---|
| `welcome` | `token`, `resumed` | 連線成功；客戶端把 `token` 存在 sessionStorage |
| `room` | `room: RoomView`, `youId` | 房間狀態（玩家、房主、準備、延遲、在線、階段） |
| `left` | `reason` | 離開房間：`kicked`｜`closed`｜`left` |
| `start` | `info: RaceStartInfo` | 開賽：道路種子、是否直線、你的玩家 id、玩家列表、倒數與發車 tick |
| `phase` | `phase`, `tick` | 階段改變（`race`） |
| `results` | `result`, `votes` | 結算：原因、距離、用時、HP、撞擊次數、每人駕駛時間 |
| `votes` | `votes` | 再來一局的投票者 id |
| `evt` | `e: 'impact'`, `side`, `speed`, `damage` | 撞護欄 |
| `evt` | `e: 'seat'`, `id`, `seated` | 有人坐上／離開駕駛座 |
| `pong` | `ct`, `tick` | 回應 `ping` |
| `err` | `code` | 錯誤碼：`ROOM_NOT_FOUND`、`ROOM_FULL`、`ROOM_IN_PROGRESS`、`NOT_HOST`、`NOT_READY`、`BAD_REQUEST`、`NAME_INVALID`、`CHARACTER_TAKEN`、`VERSION`、`RATE_LIMIT`、`NOT_IN_ROOM` |

## 二進位：輸入（客戶端 → 伺服器，30 Hz，15 bytes）

| 位移 | 型別 | 欄位 | 編碼 |
|---|---|---|---|
| 0 | u8 | 類型 | `1` |
| 1 | u32 | seq | 每局從 1 開始遞增 |
| 5 | u8 | buttons | bit0 蹲下、bit1 互動（按住）、bit2 離座（單次）、bit3 氮氣（Phase 2） |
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
| 玩家數 | | u8 |
| 每位玩家（14 B） | id、旗標、層、xyz（車輛本地座標，mm）、yaw、pitch、長按進度 | u8、u8、u8、i16×3、u16、i16、u8 |

車輛旗標：bit0 擦到護欄、bit1 有駕駛、bit2 發車自動駕駛中、bit3 停車中。
玩家旗標：bit0 在線、bit1 蹲下、bit2 坐在駕駛座、bit3 正在長按互動。

三名玩家時每則 122 bytes，20 Hz 約 2.4 KB/s（規格上限 30 KB/s）。

## 時間與插值

- 伺服器 tick = 1/30 秒；快照在每 3 個 tick 中送 2 次（20 Hz，間隔 33／67 ms 交錯，客戶端以 tick 為時間戳插值）。
- 客戶端估計伺服器時鐘（偏向最短延遲），渲染時間 = 伺服器時間 − 插值延遲（100 ms，網路不穩時自動加大到最多 400 ms），渲染時鐘每幀依真實時間前進並以小增益修正，不會跳格。
- 超過最新快照時，車輛位置最多外插 3 tick。

## 重連

- 斷線後客戶端自動重試（間隔逐漸拉長），60 秒內帶 `token` 送 `hello` 即可恢復同一個玩家；伺服器重送 `room`、`start`、`phase`（以及結算中的 `results`），輸入序號從 1 重新開始。
- 斷線期間其他人看到該玩家標示斷線、角色蹲低不動；駕駛斷線會自動離座。
- 超過 60 秒：玩家被移出房間（Phase 3 起依身分處理勝負）。
