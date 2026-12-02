/**
 * 全部可調數值集中在這裡。
 * 【規格】= 規格明定，不可隨意更改；【初始值】= 需依實測調整，調整時記錄在 docs/BALANCE.md。
 */

export const PROTOCOL_VERSION = 4;

/** 【規格】人數寫成設定值，方便未來擴充到 4～6 人（目前不實作擴充）。 */
export const ROSTER = {
  total: 3,
  impostors: 1,
  crew: 2,
} as const;

export const NET = {
  /** 【規格】伺服器模擬頻率 */
  SIM_HZ: 30,
  /** 【規格】狀態廣播頻率 */
  SNAPSHOT_HZ: 20,
  /** 【規格】插值延遲 */
  INTERP_DELAY_MS: 100,
  /** 【規格】短暫斷線保留時間 */
  RECONNECT_GRACE_SEC: 60,
  /** 單一玩家最多排隊的輸入數，超過就丟棄最舊的並記錄 */
  MAX_INPUT_QUEUE: 30,
  /** 排隊超過此數量時，伺服器每 tick 多處理一筆追上進度 */
  INPUT_CATCHUP_THRESHOLD: 3,
  /** 【規格】延遲超過此值顯示警告 */
  LAG_WARN_MS: 250,
  MAX_MESSAGE_BYTES: 64 * 1024,
  /** 每秒最多接受的訊息數（輸入 30 + 控制訊息餘裕） */
  MAX_MESSAGES_PER_SEC: 90,
  PING_INTERVAL_MS: 2000,
} as const;

export const SIM_DT = 1 / NET.SIM_HZ;

export const LOBBY = {
  /** 【規格】5 碼房號，排除 0/O、1/I */
  CODE_LENGTH: 5,
  CODE_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  /** 【規格】房間閒置自動關閉 */
  IDLE_CLOSE_MIN: 10,
  MAX_NAME_LENGTH: 12,
} as const;

export const RACE = {
  /** 【規格】終點距離 (m) */
  FINISH_DISTANCE: 5000,
  /** 【規格】比賽硬性時間上限 (s) */
  TIME_LIMIT_SEC: 360,
  /** 沒有內鬼時（教學、開發房間不足 3 人）的發車前倒數 (s) */
  COUNTDOWN_SEC: 5,
  /** 【規格】有內鬼的正式比賽：15 秒身分分配階段（倒數期間顯示身分卡） */
  ROLE_COUNTDOWN_SEC: 15,
  /** 【初始值】發車自動駕駛巡航速度 (km/h)，見 DECISIONS D-011 */
  LAUNCH_CRUISE_KMH: 40,
  /** 結算畫面顯示秒數（超過後所有人回到大廳） */
  RESULTS_SEC: 30,
} as const;

/** 教學關卡：唯一允許單人進入車輛的模式（規格）。不派發身分、沒有內鬼。 */
export const TUTORIAL = {
  /** 新手不需要趕時間：時間上限放寬到 15 分鐘 */
  TIME_LIMIT_SEC: 900,
  /** 「把車速開到 X」的目標 */
  TARGET_KMH: 100,
} as const;

export const VEHICLE = {
  /** 【初始值】巡航極速 (km/h) */
  TOP_SPEED_KMH: 120,
  /** 【初始值】氮氣極速 (km/h)（Phase 2） */
  NITRO_TOP_SPEED_KMH: 150,
  /** 【初始值】倒車極速 (km/h) */
  REVERSE_TOP_SPEED_KMH: 18,
  /** 【初始值】起步加速度 (m/s²)，高速時依引擎曲線遞減 */
  ACCEL: 4.5,
  /** 【初始值】煞車減速度 (m/s²) */
  BRAKE_DECEL: 8,
  /** 【初始值】無人駕駛時減速度 (m/s²) */
  AUTOPILOT_DECEL: 1.5,
  /** 【初始值】車重 (kg) */
  MASS: 1050,
  /** 【初始值】車體 HP */
  MAX_HP: 100,
  /** 【初始值】撞擊傷害範圍與對應的垂直撞擊速度 (m/s)，見 D-016 */
  IMPACT_DAMAGE_MIN: 8,
  IMPACT_DAMAGE_MAX: 15,
  IMPACT_SPEED_MIN: 1.5,
  IMPACT_SPEED_MAX: 10,
  IMPACT_COOLDOWN_SEC: 1,
  /** 【初始值】懸吊 */
  SPRING_K: 20000,
  SPRING_DAMP: 1700,
  /** 【初始值】輪胎摩擦係數（一般路面） */
  TIRE_MU: 1.0,
  /** 【初始值】護欄反彈係數與摩擦 */
  RAIL_RESTITUTION: 0.25,
  RAIL_FRICTION: 0.35,
  /** 物理子步數（30 Hz × 4 = 120 Hz） */
  SUBSTEPS: 4,
} as const;

export const PLAYER = {
  /** 【初始值】走路速度 (m/s，相對車輛) */
  WALK_SPEED: 2.5,
  /** 【初始值】蹲下速度 */
  CROUCH_SPEED: 1.2,
  /** 【規格】眼高 */
  EYE_HEIGHT: 1.6,
  CROUCH_EYE_HEIGHT: 0.9,
  SEATED_EYE_HEIGHT: 0.72,
  /** 【規格】蹲下鏡頭過渡時間 */
  CROUCH_BLEND_SEC: 0.2,
  /** 碰撞半徑 */
  RADIUS: 0.2,
  /** 單一子步可跨越的高度差 */
  MAX_STEP: 0.3,
  PITCH_LIMIT: 1.45,
} as const;

export const INTERACT = {
  /** 【規格】空駕駛座長按 1 秒接手 */
  SEAT_HOLD_SEC: 1.0,
  /** 與駕駛座中心的水平距離上限 (m) */
  SEAT_RANGE: 1.0,
  /** 規格：互動距離 ≤ 2 m（零件維修，Phase 2） */
  PART_RANGE: 2.0,
} as const;

/** 【初始值】慣性與滑動（規格第 06 節） */
export const INERTIA = {
  /** 側向 G 門檻：超過就朝外側滑動 */
  LAT_G: 0.75,
  /** 縱向 G 門檻（急煞、加速、撞擊） */
  LONG_G: 0.6,
  /** 蹲下時門檻提高 30% */
  CROUCH_MUL: 1.3,
  /** 抓握中只有超過這個 G 才滑動（避免無敵） */
  GRIP_G: 1.5,
  /** 滑動速度（m/s）＝ G 值 × 此係數（滑動速度與 G 值成正比） */
  SPEED_PER_G: 1.8,
  /** 滑到車身外緣後的緩衝時間，之後判定甩飛 */
  EDGE_BUFFER_SEC: 0.5,
} as const;

/** 【規格】抓握：車頂行李架、車門把手、後車廂邊框、引擎蓋前緣 */
export const GRIP = {
  /** 玩家與抓握點的水平距離上限 (m) */
  RANGE: 0.8,
  /** 抓握點與手部高度（腳底 + 1 m）的垂直差上限 (m) */
  REACH_Y: 1.1,
} as const;

/** 【規格／初始值】被甩飛：安全繩拖行、自行爬回、隊友救援、逾時重生 */
export const TETHER = {
  /** 自行爬回：連按次數 */
  CLIMB_PRESSES: 15,
  /** 停止按壓時，進度每秒下降（滿值 1） */
  CLIMB_DECAY_PER_SEC: 0.15,
  /** 隊友救援：靠近車尾長按互動鍵秒數 */
  RESCUE_HOLD_SEC: 2,
  /** 「靠近車尾」：站在後車廂且 z ≥ 此值 */
  RESCUE_MIN_Z: 1.8,
  /** 超過秒數未回到車上：重生在後座 */
  RESPAWN_SEC: 12,
  /** 安全繩被剪斷時的重生秒數 */
  RESPAWN_CUT_SEC: 18,
  /** 重生時車體扣 HP */
  RESPAWN_HP_PENALTY: 5,
  /** 安全繩長 (m)：拖在車尾後方 */
  LENGTH: 4.2,
} as const;

/** 【初始值】氮氣：每局 3 次（後車廂氮氣裝置，駕駛按鍵使用），每次 2.5 秒，極速 150 km/h */
export const NITRO = {
  CHARGES: 3,
  DURATION_SEC: 2.5,
  /** 額外加速度 (m/s²) */
  ACCEL_BONUS: 3.5,
} as const;

/** 【初始值】引擎熱度 0～1，滿了引擎起火 */
export const HEAT = {
  /** 高速（≥ 90 km/h）踩油門時每秒上升 */
  RISE_PER_SEC: 0.009,
  /** 氮氣時每秒上升（一次 2.5 秒約 +20%） */
  NITRO_RISE_PER_SEC: 0.08,
  /** 其他時候每秒下降 */
  COOL_PER_SEC: 0.015,
  /** 滅火後熱度回到 */
  AFTER_FIRE: 0.55,
  /** 開始升溫的車速 (km/h) */
  HOT_SPEED_KMH: 90,
} as const;

/** 【初始值】故障效果與觸發（規格第 08 節）。觸發來源中的陷阱、無人機、內鬼技能在 Phase 3、4 加入 */
export const FAULT = {
  /** 爆胎：極速倍率、往故障側拉的方向盤偏移 */
  FLAT_TOP_MUL: 0.6,
  FLAT_PULL: 0.07,
  /** 慢漏氣幾秒後惡化成爆胎 */
  LEAK_TO_FLAT_SEC: 20,
  /** 輪胎鬆動幾秒後脫落（等同爆胎＋撞擊傷害） */
  LOOSE_TO_OFF_SEC: 15,
  LOOSE_OFF_DAMAGE: 10,
  /** 引擎起火每秒扣 HP */
  FIRE_HP_PER_SEC: 1.5,
  /** 懸吊斷裂每秒扣 HP、操控偏移 */
  SUSP_HP_PER_SEC: 0.5,
  SUSP_PULL: 0.03,
  /** 電瓶短路幾秒後引擎熄火 */
  BATTERY_TO_STALL_SEC: 10,
  /** 放開修理鍵後進度保留秒數 */
  REPAIR_KEEP_SEC: 3,
  /**
   * Phase 2 暫代觸發：隨機機械故障的間隔（秒）。Phase 4 的陷阱與 AI 導演上線後移除（D-032）。
   * 教學關卡與開發房間（無內鬼測試）也會發生。
   */
  WEAR_MIN_SEC: 30,
  WEAR_MAX_SEC: 50,
  /** Phase 4 起不再使用隨機機械故障（D-038）；保留數值只供舊紀錄對照 */
  WEAR_ENABLED: false,
  /** 撞護欄時的故障機率（依撞擊側） */
  IMPACT_HOOD_CHANCE: 0.3,
  IMPACT_LOOSE_CHANCE: 0.2,
  IMPACT_FLAT_CHANCE: 0.1,
} as const;

/** 【規格】駕駛權：請求讓位、強行搶奪 */
export const SEAT = {
  /** 請求讓位：駕駛 5 秒內未回應則失效 */
  REQUEST_SEC: 5,
  /** 強行搶奪：長按秒數 */
  GRAB_HOLD_SEC: 3,
  /** 同一玩家硬搶後的冷卻 */
  GRAB_COOLDOWN_SEC: 20,
  /** 按住少於此秒數放開＝請求讓位 */
  TAP_MAX_SEC: 0.3,
} as const;

export const ROAD = {
  /** 【規格】每段 100 m，共 50 段 */
  SEGMENT_LENGTH: 100,
  SEGMENT_COUNT: 50,
  /** 【規格】起點前 300 m、終點前 200 m 固定直路 */
  START_STRAIGHT: 300,
  FINISH_STRAIGHT: 200,
  /** 起點後方（停車區與崩塌線起點）長度 */
  PRE_START: 200,
  /** 終點後緩衝道路 */
  RUNOUT: 400,
  /** 護欄之間半寬 (m) */
  HALF_WIDTH: 6,
  /** 取樣間距 (m) */
  SAMPLE_STEP: 1,
  /** 高架橋基準高度與上下限 (m) */
  BASE_ELEVATION: 14,
  MIN_ELEVATION: 9,
  MAX_ELEVATION: 30,
} as const;

export const SETTINGS_LIMITS = {
  FOV_MIN: 65,
  FOV_MAX: 100,
  FOV_DEFAULT: 80,
  HUD_SCALE_MIN: 0.8,
  HUD_SCALE_MAX: 1.3,
} as const;

export const KMH = 1 / 3.6;

/** 【初始值】內鬼（Phase 3，規格第 09～10 節）：剪繩、破壞零件、呼叫無人機 */
export const IMPOSTOR = {
  /** 開賽後幾秒內不能使用技能（大家還在熟悉位置） */
  FIRST_SKILL_SEC: 20,
  /** 剪斷安全繩：站在車尾長按破壞鍵秒數（外觀跟救援一樣） */
  CUT_HOLD_SEC: 1.5,
  /** 破壞零件：看著零件長按破壞鍵秒數（外觀跟修理一樣） */
  SABOTAGE_HOLD_SEC: 2,
  /** 技能共用冷卻 (s) */
  SKILL_COOLDOWN_SEC: 30,
  /** 剪繩冷卻 (s)（剪繩比較致命，冷卻另計） */
  CUT_COOLDOWN_SEC: 45,
} as const;

/** 【初始值】投票（Phase 3） */
export const VOTE = {
  /** 開賽後幾秒才能發起投票 */
  MIN_RACE_SEC: 30,
  /** 每位玩家每局可發起次數 */
  CALLS_PER_PLAYER: 1,
  /** 投票時間 (s)；比賽不停，車照開 */
  DURATION_SEC: 20,
  /** 兩次投票的最短間隔 (s) */
  COOLDOWN_SEC: 30,
  /** 被投出的票數門檻（3 人局 = 2 票） */
  MAJORITY: 2,
} as const;

/** 【初始值】道路陷阱（Phase 4）：由比賽種子生成，所有人看到同樣的位置 */
export const TRAPS = {
  FIRST_S: 380,
  GAP_MIN: 200,
  GAP_MAX: 340,
  /** 終點前這段距離內不放陷阱 */
  FINISH_CLEAR: 220,
  /** 陷阱沿道路長度 (m) */
  LENGTH: 6,
  HALF_WIDTH_MIN: 1.4,
  HALF_WIDTH_MAX: 2.4,
  /** 車身半寬（判定用） */
  CAR_HALF_WIDTH: 0.9,
  /** 油漬：車身被甩動的角速度 (rad/s) */
  OIL_YAW_KICK: 0.9,
  /** 坑洞扣 HP */
  POTHOLE_DAMAGE: 4,
} as const;

/** 【初始值】無人機（Phase 4，AI 導演）：飛到車頂上空，倒數結束前沒被打掉就投下炸彈 */
export const DRONE = {
  FIRST_SEC: 45,
  INTERVAL_MIN_SEC: 40,
  INTERVAL_MAX_SEC: 65,
  /** 飛近時間 (s) */
  APPROACH_SEC: 3,
  /** 懸停倒數 (s) */
  HOVER_SEC: 7,
  /** 被打掉後墜落動畫時間 (s) */
  FALL_SEC: 1.5,
  /** 懸停位置（車輛本地座標） */
  HOVER_X: 0, HOVER_Y: 5.0, HOVER_Z: 0.2,
  /** 站在車頂可以打到（與無人機的距離上限 m） */
  SWAT_RANGE: 3.6,
  /** 打掉需要按幾下互動鍵 */
  SWAT_HITS: 3,
  /** 炸彈傷害 */
  BOMB_DAMAGE: 8,
} as const;

/** 【初始值】崩塌線（Phase 4，AI 導演壓力）：從起點後方追上來，追到車就持續扣血 */
export const COLLAPSE = {
  START_S: -150,
  SPEED_START_KMH: 30,
  SPEED_END_KMH: 100,
  /** 速度從起始值線性增加到最終值所需秒數 */
  RAMP_SEC: 300,
  /** 追上時每秒扣 HP */
  HP_PER_SEC: 8,
  /** 崩塌線追上後最多只落後車子這麼遠（避免離太遠失去壓力，也不會超車） */
  MAX_GAP: 1200,
} as const;

/** 【初始值】AI 隊友（2 人也能玩）：一律是車組員；反應時間刻意比人慢一點 */
export const BOT = {
  /** 發現故障到開始修理的反應時間 (s)；之後走過去 2 s，再加上故障本身的修理秒數（還要拿工具，所以 ×1.5） */
  REACT_SEC: 1.5,
  WALK_SEC: 2,
  REPAIR_FACTOR: 1.5,
  /** 救援：隊友被甩飛後幾秒才去救 */
  RESCUE_SEC: 3,
  /** 無人機懸停後幾秒才打 */
  SWAT_SEC: 2.5,
  /** 打無人機失手的機率（讓真人還是要幫忙） */
  SWAT_MISS: 0.25,
  /** 開車：預瞄距離 = 車速 × 秒數 + 固定 */
  LOOKAHEAD_SEC: 0.7,
  LOOKAHEAD_MIN: 9,
  /** 開車最高速度 (km/h)，比人保守 */
  MAX_KMH: 95,
  /** 投票：可疑分數至少要這麼高才投，不然跳過 */
  VOTE_MIN_SUSPICION: 2,
  NAMES: ['小幫手', '扳手機', '雷達仔'],
} as const;
