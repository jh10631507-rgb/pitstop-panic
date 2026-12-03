# ASSET_001 — MEGA-RV BODY SHELL：規格摘要（Agent A 由使用者任務書整理；數值即為驗收依據）

資產只含「主車殼」。玻璃、保險桿、水箱護罩、燈具、後視鏡、實體車門、儲物艙門、輪胎、輪框、底盤、懸吊、引擎、絞盤、護欄、實體爬梯、完整內裝、玩家、場景 **本階段禁止製作**（只要開口、包絡、錨點）。監工不得因這些缺件扣分。

## 參考資料優先順序
1. 任務書工程尺寸與功能要求 2. 使用者附的建模參考總圖（docs/mega-rv/reference/ref_sheet.png）3. 《RV There Yet?》整體美術風格 4. 真實復古 Class A 露營車結構。
參考圖內文字寫 7.20 m × 2.55 m × 3.10 m（舊版另一份提示詞），與本任務書 12.00 m 衝突 → 以任務書為準，參考圖只作為「造型、比例關係、色彩、條紋」依據，且必須在報告中記錄。

## 工程尺寸（公尺）
長 12.00（含後續保險桿/絞盤的包絡）、寬 2.80、整車高度上限 4.20（含後續車頂設備，非車殼本體）、軸距 6.20、輪距 2.35、輪胎半徑 0.52、最低離地 0.38、地板高 0.65、室內淨高 2.05、車頂甲板高 3.00、中央走道淨寬 ≥0.95、乘客門淨寬 ≥0.90、淨高 ≥1.95、梯子寬 0.65。
座標：X 左右（右側 +X）、Y 上、Z 前後，車頭 +Z，原點在車輛地面投影中心。

## 必要節點（名稱唯一、固定）
MegaRV_Root → Body{FrontShell, RearShell, LeftShell, RightShell, RoofShell, FloorShell, FrontWheelArch_L/_R, RearWheelArch_L/_R, LowerSkirt_L/_R, InteriorWall_L/_R/_Front/_Rear, InteriorCeiling, WindowFrames, DoorFrames, BodyTrim}, MountPoints, Colliders, DebugHelpers, LOD。

## 必要錨點（每個需 Position/Quaternion/Scale/安裝方向/對應資產/安裝包絡/唯一 ID）
車頭：WindshieldMount HeadlightMount_L/R FrontIndicatorMount_L/R FrontGrilleMount FrontBumperMount FrontWinchMount FrontTowHookMount_L/R WiperMount_L/R MirrorMount_L/R FrontPlateMount
車身：DriverWindowMount PassengerWindowMount LivingWindowMount_L/R KitchenWindowMount SideDoorMount SideDoorHingeMount SideStepMount StorageHatchMount_L/R
底盤：ChassisMount FrontAxleMount RearAxleMount FrontWheelMount_L/R RearWheelMount_L/R EngineMount FuelTankMount
車尾：RearWindowMount TaillightMount_L/R RearBumperMount RearWinchMount RearLadderMount RearPlateMount RearTowHookMount_L/R
車頂：InteriorLadderMount RoofRailingMount SpotlightMount PlankRackMount RoofWinchControlMount RoofStorageMount SafetyRopeMount_Front/_Rear

## 必要開口（須為真實貫穿幾何，不可用黑色貼圖）
前擋風玻璃、駕駛側窗、副駕側窗、生活區窗(L/R)、廚房窗、後段貨艙窗、右側乘客門、4 個輪拱(FrontWheelArch_L/R, RearWheelArch_L/R)、後窗、車頂梯口。

## 效能預算
LOD0 ≤ 6000 tris、LOD1 ≤ 3000、LOD2 ≤ 800；貼圖桌面 1024²、行動 512²；LOD 切換不得改變錨點與碰撞；完整 dispose；固定 seed 可重現。

## 幾何品質
零退化三角形、零非預期破面/裂縫/重複面/自相交/Z-fighting；法線方向正確；不得用 DoubleSide 掩蓋；不得單一 Box 當車身；不得用方塊拼接敷衍；條紋用貼圖（不可大量薄片）。

## 碰撞
簡化複合碰撞（前車身、後車身、左右側壁、地板、車頂甲板、車內天花板），不得單一實心 Box 封死車廂；保留車門、梯口通行；ColliderDebug 模式；未裝物理引擎只交付描述資料＋幾何測試。

## 預覽器必備
Orbit、Perspective/Orthographic、中性背景、棚拍光、自動旋轉、地面網格、座標軸、尺寸標註、線框、純灰、法線、UV Checker、碰撞顯示、錨點顯示、LOD 切換、Triangle/Draw call/FPS、材質貼圖統計；禁止景深/動態模糊/Bloom。

## 19 張必要截圖（固定相機/背景/光照，1920×1080，每輪保存不覆蓋）
正前、正後、正左、正右、正上、正下、前左45、前右45、後左45、後右45、車內前方、車內後方、車頂甲板、輪拱特寫、車身曲面特寫、線框、純灰、碰撞代理、安裝錨點。

## 量化門檻（建模前鎖定，不得事後放寬）
指定工程尺寸誤差 ≤0.01 m；門淨寬 ≥0.90、淨高 ≥1.95；室內淨高 ≥2.05；走道 ≥0.95；甲板高誤差 ≤0.01；節點/錨點/截圖/測試 100%；破面、退化三角、重疊面、Runtime Error、WebGL Error 皆為 0；三角面不超預算。對可對齊的參考圖另訂輪廓 IoU、關鍵點偏差、色差門檻。

## 評分（100 分制，每項必須滿分才算 PASS；99.9 不合格；無平均抵銷）
整體輪廓與造型 15｜尺寸與比例 15｜幾何結構與曲面品質 15｜局部細節 10｜材質與表面質感 10｜色彩與貼圖 5｜多視角一致性 10｜美術風格一致性 5｜工程結構與互動相容性 5｜效能與資源管理 5｜完整度與交付品質 5。

## 配色
主車漆 #E3D6B9、主條紋 #9E5736、次條紋 #654735、橡膠 #373A38、金屬 #A5A7A0；半光澤烤漆；日曬褪色、細刮痕、局部鏽蝕、板件接縫、邊緣磨損、下半部灰塵、輪拱泥漿、粗糙度變化、污漬；舊化適量（不是報廢車）；保留動態泥漿/損傷/維修材質介面。

## 監工缺陷報告格式
Defect ID / Severity / Component / Camera View / Expected / Actual / Reference Evidence / Render Evidence / Root Cause / Required Fix / Verification Method / Current Status。禁止「不夠精緻」類模糊描述。
