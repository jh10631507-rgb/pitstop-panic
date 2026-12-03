# ASSET_001 MEGA-RV BODY SHELL — 監工第 1 輪正式審查（Agent B）

審查對象：`docs/mega-rv/renders/round-01/` 19 張截圖 + 原始碼 commit 12452b4（工作樹另含未提交的 geometryChecks.ts / test 修改、tools/mega-rv/reports.ts、docs/mega-rv/reports/*）。
依據：`ACCEPTANCE_LOCK.md`、`landmarks.json`（門檻未放寬）。本輪只讀不改；唯一寫入檔案為本報告。

## 結論

**NOT APPROVED — 總分 72 / 100。** 缺陷 11 件（Blocker 0 / Major 7 / Minor 4），全部 Open。
數值層面（尺寸、地標、條紋、色差、測試）大致過關，但影像層面有多項被 Agent A 的量測腳本漏掉的真缺陷：擋風無中柱、頂蓋前突缺失、內裝天花 UV 放射狀拉伸、碰撞代理轉角方塊伸出車殼外 0.5–0.7 m、上視/下視截圖未拍全車、右側生活區窗寬超標、輪拱 mesh 內部非流形。

---

## 1. 實際 Read 過的檔案（未列者不評論）

文件/資料：
- /home/user/pitstop-panic/docs/mega-rv/supervisor/ACCEPTANCE_LOCK.md（Bash cat 全文）
- /home/user/pitstop-panic/docs/mega-rv/supervisor/landmarks.json（Bash cat）
- /home/user/pitstop-panic/docs/mega-rv/SPEC_DIGEST.md（Bash cat）
- /home/user/pitstop-panic/docs/mega-rv/reports/geometry-report.json、nonmanifold-report.json、performance-report.json、validation-report.json、validation-report.md（只讀，未重跑 reports.ts）
- /home/user/pitstop-panic/docs/mega-rv/renders/round-01/shots.json
- 原始碼：src/assets/vehicles/mega-rv/body/geometryChecks.ts、colliders.ts、layout.ts（節錄）、VehicleMountPoints.ts（grep）、tools/mega-rv/reports.ts（開頭）、tests/asset/mega-rv-body.test.ts（import 區）

影像（全部以 Read 工具實際檢視）：
- /home/user/pitstop-panic/docs/mega-rv/reference/ref_sheet.png
- /home/user/pitstop-panic/docs/mega-rv/renders/round-01/01_front.png … 19_mounts.png（共 19 張，逐一檢視）
- 另檢視我自己裁切的放大圖（scratchpad）：c01.png（01_front 擋風/前臉放大）、c18.png（18_colliders 車頭放大）

## 2. 驗證指令與結果

| 指令 | 結果 |
|---|---|
| `node --disable-warning=ExperimentalWarning --test tests/asset/mega-rv-body.test.ts` | 12/12 pass，0 fail |
| `node --disable-warning=ExperimentalWarning tools/mega-rv/measure.ts /tmp/measure-b.json` | 55/55 passed；另列 CONFLICT：WHEEL-yn 0.1733 vs 0.142±0.015（見 6a）。IoU 0.990/0.9901/0.9900、SIL-dev 0.0194H、WS-rake 36.9°、條紋邊緣偏差≤0.0010、ΔE 全 ≤5.07 |
| 自寫獨立腳本 `strict.ts`（嚴格自相交，見 §4） | 見 §4 |
| 自寫 `nm.ts`/`nm2.ts`（非流形邊逐條驗證，見 §5） | 見 §5 |
| 像素量測（03_left.png / 04_right.png） | 見下 |

獨立像素抽查（03_left.png，車身 bbox x187–1733、y347–696；yn=(0.38+(696−y)/349·2.62)/3.0）：
- 前段主條紋 y559–586.5 → yn 0.469–0.401（鎖定 0.402–0.470 ✓）；前段次條紋 y591–611 → 0.389–0.339（鎖定 0.339–0.391 ✓）。
- 後段主條紋 y535.5–559 → yn 0.528–0.470（鎖定 0.465–0.530；厚度 0.058 vs 0.065，−10% ✓）；後段次條紋 y566.5–586.5 → 0.451–0.401（鎖定 0.397–0.451 ✓）。與 measure.ts 結論一致。
- 輪拱中心（03_left）：前拱 x≈1467 → zn 0.172；後拱 x≈640 → zn 0.707（measure.ts 0.1721/0.7057 一致；鎖定 0.179/0.697，偏差 0.007/0.010 ✓）。
- 輪廓橫掃（y=359, yn≈0.97）：車頂前端 x=1607 → zn 0.082（與鎖定多邊形一致，**但與 landmarks 的頂蓋前突點 (0.02,0.97) 相差 0.062**，見 D-R01-002）。
- 自行光柵化 IoU（欄位填實窗洞、排除 0.19H 輪拱圓、多邊形裁於 yn≥0.142）：兩側皆 0.946；不填實窗洞僅 0.787。比 measure.ts 的 0.990 低，差異集中於前下裙板內縮與前緣光柵取樣；兩者皆 ≥0.93，**通過，但我不採信 0.990 這個高度，以 ≈0.946 為準**。

## 3. 評分（D 節，每項需滿分才 PASS）

| # | 項目 | 得分/滿分 | 缺一條件（量化證據） |
|---|---|---|---|
| 1 | 整體輪廓與造型 | **10 / 15** | ①IoU ✓（0.946~0.990）；②前視輪廓：側邊垂直、下緣兩角為直角（01_front 左緣 x646/右緣 x1274 於 y=803 直角），僅上緣圓角 → 未達「圓角不呈方盒」（D-R01-008）；③**頂蓋前突缺失**：車頂前端 zn 0.082 vs 頂蓋前突點 0.02（D-R01-002）；擋風後傾 36.5° ✓（見 6e）；④車頂線/圓角 ✓（前 0.349 m、後 0.344 m）；⑤車頭曲面：轉角有圓弧但前臉在 |x|≤1.03 m（74% 寬）為平面、無兩側內收（D-R01-008）；⑥輪拱 zn ✓；⑦擋風無中柱，前臉像單孔方窗（D-R01-001）；⑧與 hero 圖相比缺少頂蓋與兩片式擋風特徵 |
| 2 | 尺寸與比例 | **11 / 15** | C1-1~12 全過；C2 地標：右側 Living_R 窗寬 2.40 m（zn 0.2065）vs 鎖定 0.184，+12.2% >8%，左緣 zn 0.345 vs 0.268（D-R01-006，measure.ts 只量左側）；頂蓋前突點偏差 0.062（D-R01-002）；輪心 yn 偏差 0.031 依 6a 豁免；拱頂 yn 0.409（D-R01-011） |
| 3 | 幾何結構與曲面品質 | **12 / 15** | 真中空 ✓、開口貫穿 ✓、自相交/退化/翻面 0 ✓（§4 驗證）；**4 個輪拱 mesh 內部非流形邊 32 條**，違反 C1-18「非流形邊=0」（D-R01-007）；內裝 UV 拉伸造成天花著色放射紋（D-R01-003）；法線無接縫 ✓ |
| 4 | 局部細節 | **7 / 10** | 輪拱唇邊（約 0.07 m）✓、窗框/門框凹陷 ✓、車頂飾線 yn 0.942–0.955 ✓、接縫線 ✓；缺：擋風中柱（D-R01-001）、前/後下裙板未整圈包覆且質感似木紋（D-R01-009）、頭燈/格柵為純黑雜訊平面凹槽（01_front 750–1170,640–765 看似黑色貼圖） |
| 5 | 材質與表面質感 | **8 / 10** | 半光澤、舊化適量、污漬/刮痕可見 ✓；缺：內牆/天花雜訊貼圖放大後模糊波浪（11/12/15）、裙板木紋似實木（14_arch_closeup x0–720,y440–640）、條紋色滲入輪拱內（D-R01-010） |
| 6 | 色彩與貼圖 | **3 / 5** | ΔE 全過（paint/stripe/rubber/metal 0.000；舊化 2.75/5.07/3.84 ≤6）✓、尺寸 1024² ✓；**UV 拉伸 >15%**：11_interior_front 天花（x380–1500,y0–380）與 12_interior_rear 天花呈放射狀拉絲；01_front 擋風內側（x760–930,y320–460）波浪拉伸（D-R01-003）；條紋滲入拱內 |
| 7 | 多視角一致性 | **6 / 10** | 左右條紋一致 ✓；缺：05_top、06_bottom 未拍全車（shots.json bodyFullyInView=false）→ E5/E6 無法驗證；13_roof_deck 看不到任何甲板錨點；右生活區窗與左不一致（D-R01-006）；18 碰撞方塊伸出車殼（D-R01-004） |
| 8 | 美術風格一致性 | **3 / 5** | 暖色、圓潤 ✓；前臉平板、無頂蓋、單孔擋風、黑色雜訊凹槽使整體偏「巴士」而非 hero 圖的復古 Class A；內裝雜訊過粗 |
| 9 | 工程結構與互動相容性 | **3 / 5** | 節點/錨點/LOD/門與梯口可通行 ✓；**碰撞代理 FrontCorner_L/R 伸出擋風外**（D-R01-004） |
| 10 | 效能與資源管理 | **5 / 5** | LOD 3486/809/402 ✓、貼圖 1024² ✓、1 材質；20 個具名 mesh（≤8 的例外理由＝規格強制節點，performance-report 已載）；dispose/seed 重現測試 ✓ |
| 11 | 完整度與交付品質 | **4 / 5** | 測試 12/12、19/19 張、無 console/GL error、報告齊；扣：05/06 截圖構圖不合格（D-R01-005）；報告未揭露嚴格模式自相交統計（建議補，見 §4） |
| | **總分** | **72 / 100** | 非 100 → 不通過 |

## 4. 容差審查（geometryChecks.ts：segPierceTri eps 1e-6→1e-4、近共面略過、端點距 >0.2 mm）

方法：`/tmp/.../scratchpad/strict.ts` 以相同三角形（世界座標、float32 頂點升為 float64 運算）重跑全部候選配對，三種模式：
- **loose**（與現行相同：eps=1e-4、近共面略過、0.2 mm）→ 0 筆（與官方 runGeometryChecks 相同，確認我複製正確）
- **strict**（eps=1e-9、不略過近共面、無絕對距離容差；仍沿用「共用焊接頂點的相鄰面略過」與「共面重疊另檢」兩個原有規則）→ **108 筆**
- eps=1e-6 → 同為 108 筆

108 筆逐一分類（以「穿刺端點到被穿三角形平面的最小距離＝穿透深度」與「穿刺點到被穿三角形最近邊的距離」判斷）：

| 類別 | 筆數 | 證據 | 判定 |
|---|---|---|---|
| A. 線段端點恰落在對方平面上（穿透深度 <1e-6 m） | 93 | 深度直方圖：`<1e-6` 共 93，無任何 1e-6~5e-4 之間的值 | 接觸（框條牆底邊恰在面板平面），**非穿插**，屬 float32 雜訊/共平面接觸 |
| B. 窗框牆邊與殼面三角形的邊相交（穿刺點距三角形邊 <1 µm，重心 w≈1e-5） | 15 | 全為 `FrontShell × WindowFrames`（擋風框斜角牆，如 (-0.912,1.915,5.614)-(−0.760,1.864,5.627) 與殼面三角形 (0.760,1.900,5.600)(−0.760,1.900,5.600)(−1.030,1.860,5.630)）；邊上深度 0.034–0.089 m 是因殼面三角形為跨整個擋風底緣的長細三角形 | 兩個 mesh 的邊在線上相遇（T 接縫），**非體積穿插**；不是 float32 雜訊，而是真實的幾何拓撲（見 §5） |
| C. 真實內部穿插（穿刺點距邊 >0.05 mm 且深度 >0.2 mm） | **0** | — | 無 |

結論：
1. 放寬後的 eps/近共面略過/0.2 mm 容差**沒有掩蓋任何真實穿插**；被吸收的 108 筆全為接觸或邊上相遇。容差調整**合理，予以接受**，不開缺陷。
2. 但 Agent A 的敘述「float32 頂點雜訊」只對 A 類成立；B 類 15 筆是真實的非共形 T 接縫（殼面三角形未在窗框牆邊處切分）。要求報告改為如實揭露：「嚴格模式 108 筆＝93 接觸 + 15 邊上相遇，穿透深度 >0.2 mm 的內部穿插 0」，並將此嚴格掃描納入 tools/mega-rv/reports.ts（建議，非缺陷）。
3. 近共面略過門檻 |det|<1e-4·|e1×e2|·|d|（夾角 <0.0057°）可忽略。

## 5. 327 個非流形邊審查

重建邊表（焊接 1e-5）並對每條 >2 面的邊計算各面「離邊方向」夾角：總數 327、maxFacesPerEdge=3、任兩面離邊方向最小夾角 53.5°（>5°，無同側重疊），與 Agent A 主張一致。逐組抽查（每組 2 條，共 16 條、涵蓋 14 個不同組別，含端點座標、三面零件、離邊方向與法線）：

| 組別 | 抽查邊 | 三面關係 | 判定 |
|---|---|---|---|
| LeftShell+WindowFrames | (−1.380,1.708,3.268)→(−1.380,1.750,3.250) | 外殼面(−X 法線)、窗口反壁(法線 (0,.383,.924)，離邊 +X)、框條牆(同法線，離邊 −X，與反壁共面反向延伸) | 合理 T：框條牆為反壁往外的共面延伸 |
| InteriorWall_L+LeftShell+WindowFrames | (−1.310,1.779,−1.721)→(−1.310,1.850,−1.750) | 內牆、外殼、窗框三者夾角 90°/共面反向 | 合理 |
| RightShell+WindowFrames | (1.380,2.470,−2.970)→(1.380,2.470,−4.800) | 外殼(+X)、窗口上緣反壁(−Y)、框條牆(同向外延) | 合理 |
| FrontShell+WindowFrames | (0.880,1.940,5.571)→(0.760,1.900,5.600) | 前殼兩面(離邊 (0.383,−.743,.550)、(−.216,−.072,−.974))+框牆(與後者反向共面) | 合理 |
| RearShell+WindowFrames / InteriorWall_Rear+… | (−0.140,2.350,−5.800)→(−0.140,1.750,−5.800)；(0.600,1.650,−5.730)→(0.671,1.679,−5.730) | 90° 三面 | 合理 |
| BodyTrim+LeftShell / +RightShell | (−1.380,0.650,−3.047)→(−1.380,0.860,−2.966)；(1.380,1.142,3.578)→(1.380,1.031,3.382) | 外殼+拱口反壁+飾條牆 | 合理 |
| InteriorWall_*+*Shell+*WheelArch_* | (−1.310,1.180,−2.400)→(−1.310,1.142,−2.178) 等 | 外殼、拱板、內牆 90°/共面反向 | 合理 |
| DoorFrames+RightShell(+InteriorWall_R) | (1.380,0.650,2.920)→(1.380,2.500,2.920)；(1.310,2.620,2.800)→(1.310,2.620,2.100) | 門洞外殼面、側反壁、門框牆 | 合理 |
| FloorShell+*WheelArch_* | (0.880,0.650,−1.712)→(0.880,0.650,−3.088) | 地板上表面+拱槽側壁兩面（穿過地板邊） | 合理（輪槽壁貫穿地板邊） |
| InteriorWall_L+LowerSkirt_L | 3 條 | T 接縫 | 合理 |
| **FrontWheelArch_L/R、RearWheelArch_L/R（單一 mesh 內）** | (−0.740,0.876,3.197)→(−0.740,0.650,3.112) | 三個面都屬同一 mesh：兩個法線同向的拱面（離邊 ±X）+一片 −X 面 | **mesh 內部非流形**（見 D-R01-007） |

裁定：跨 mesh 的 295 條為「分件節點共用邊」的 T 接縫，可接受（各 mesh 自身須為流形，故不計入 C1-18）。**每個輪拱 mesh 內部另有 8 條（共 32 條）3 面共邊，屬 mesh 自身非流形，違反 C1-18「非流形邊=0」，開缺陷 D-R01-007。** 「327 皆為殼面+側面+框牆」的主張對 295 條成立，對 32 條不成立。

## 6. 對 Agent A 揭露事項的裁定

**6a 輪心 yn（0.1733 vs 0.142±0.015）：裁定「規格衝突豁免」，僅限輪心 yn。**
理由：任務書固定輪半徑 0.52 m 且輪胎著地 → 輪心 y=0.52（yn 0.173）是物理必然；lock §A/§H-7 明定任務書優先；參考圖輪半徑等效 0.67 m 與任務書不可兼得。豁免條件：①輪拱中心 zn 仍須達標（✓ 0.1721/0.7057）；②因輪心被迫上移，拱頂 yn 必須「盡量貼近」——可行下限為 (0.52+0.52)/3=0.347，現況 0.409（r=0.66 +唇緣），開 Minor D-R01-011 要求 r≤0.60。

**6b 側視 IoU 以窗洞填實量測：裁定「可接受，附條件」。**
lock C2 的 IoU 比的是殼體外輪廓（「殼體不含輪胎」），窗洞為尚未裝玻璃的開口，輪廓定義上應視為實體；填實只應針對封閉孔洞，不得填實輪拱（輪拱本來就被排除圓遮罩）。條件：報告必須同時列出未填實與填實值（我的獨立量測：填實 0.946、未填實 0.787），且填實方式須為「封閉洞填補」而非逐欄 min-max 包絡。

**6c 窗口邊緣偏差容差含 0.02 m 解析度：裁定「該容差本身不接受，但結果可接受」。**
鎖定門檻不得加料。實測 Cab_L zn 0.0068/yn 0.0027、Living_L 0.0012/0.0047、Cargo_L 0.0017/0.0027，即使加上最差解析度（zn 0.0017、yn 0.0067）仍 ≤0.012/0.015，故左側三窗**通過**。要求 measure.ts 把判定改回純 0.012/0.015，並補右側窗（Cab_R、Living_R、Cargo_R）量測 — 右側 Living_R 實際不合格（D-R01-006）。

**6d 擋風玻璃底/頂角改以開口射線掃描量得：裁定「定義合理，通過」。**
我用 layout.ts 的解析式重算（WINDSHIELD tBottom 0.05/tTop 0.9、坡度 0.74、zFront 5.8、L=11.62）：底角 zn 0.0172/yn 0.634、頂角 zn 0.0607/yn 0.861，與 measure.ts（0.0173/0.634、0.0606/0.8607）完全一致，證明掃描無誤差；偏差 底 (0.0102, 0.0134)、頂 (0.0113, 0.0061) 均在 0.012/0.015 內（底角 yn 餘裕僅 0.0016，雖薄但為精確幾何值，通過）。輪廓多邊形於 yn 0.855 處 zn≈0.056 與地標 0.072 的 0.016 落差是 lock 內部的不一致（監工自身疏失，非 Agent A 責任），裁定以「玻璃開口角點」為準。

**6e 擋風後傾 36.9°：裁定「通過」。**
幾何精確值＝atan(0.74)=36.5°（殼面法線 (0,0.595,0.804)，asin(0.595)=36.5°），在 33°±4° 上限 37° 內（餘裕 0.5°）。36.9° 是掃描量得，應以 36.5° 的解析值取代。

## 7. 19 張截圖逐張發現

1. **01_front**：W/H 0.933 ✓；上緣圓角約 25 px，兩側垂直、下緣兩角直角 → 方盒感；擋風為**單一八角大開口、無中柱**（x742–1178,y300–468）；透過開口可見後窗 (930–1117,337–462)；條紋 y572–617（主）、625–660（次）位置合理；頭燈/格柵/方向燈為純黑雜訊凹槽（750–1170,640–765）；下緣前臉為米白、未見深棕裙板帶；擋風內側有波浪拉伸紋。
2. **02_back**：後窗為真貫穿開口（793–1000,328–525；錨點 x=+0.28，從後面看偏左，與錨點一致）；兩個黑色尾燈凹槽；條紋延續 ✓；上緣圓角 ✓；左側可見污漬。尾牆接近垂直，後傾不明顯。
3. **03_left**：窗位（駕駛艙 1390–1650、生活區 1030–1323、廚房 722–932、貨艙 302–582）與地標吻合；無門 ✓；輪拱 zn 0.172/0.707 ✓；條紋階梯斜切 x≈880–990 ✓；飾線 ✓；擋風側緣暗線；窗內可見對側（窗洞貫穿 ✓）。輪拱內有一條棕色垂直條紋（x1445–1470,y590–672）= 條紋色滲入拱內（D-R01-010）。裙板為棕色方塊帶且兩端內縮（x253–553 …），質感似木紋。
4. **04_right**：門洞 x563–703（zn 0.243–0.334，中心 0.289 ✓）、貫穿 ✓、門框厚度 ✓；窗位：駕駛艙 ✓、**Living_R 716–1044（zn 0.342–0.554，寬 +12%）**、貨艙 ✓；條紋與左側一致 ✓；前拱內亦有棕色塊（x450–515）。
5. **05_top**：**只拍到車身中段約 8 m**（寬 2.8 m=370 px，視窗 1080 px），車頭頂蓋前突/車尾圓角/全長完全看不到（bodyFullyInView=false）；可見梯口方孔（989–1096,153–273）、左右圓角、縱向板縫；右側陰影。無法驗證 E5。
6. **06_bottom**：同樣未拍全；底面幾乎全黑（#201f1e）+棕色斑，只能從側緣淺色細條（x775–785,y15–120/775–945）辨認拱槽；看不出地板形體與離地高度。
7. **07_front_left45**：車頭轉角圓順、擋風傾斜 ✓、頂蓋後緣圓角 ✓、條紋階梯 ✓、車身比例像巴士；梯口方孔在車頂可見；無頂蓋前突。
8. **08_front_right45**：門洞貫穿並露出內地板 ✓；擋風單一開口（無中柱）；右窗 Living_R 偏長；輪拱唇緣 ✓。
9. **09_rear_left45**：後窗、貨艙窗、尾燈凹槽 ✓；尾部上緣圓角 ✓；板縫線 ✓；整體舊化適量。
10. **10_rear_right45**：與 09 對應，右側後段窗位與左一致；條紋階梯 ✓。
11. **11_interior_front**：真中空 ✓、地板/牆/天花皆有厚度；輪槽方塊在走道兩側；走道寬 1.40 m ✓；**天花呈放射狀拉絲（UV 拉伸）**；牆面雜訊貼圖模糊。
12. **12_interior_rear**：後窗開口（948–1010,468–528）✓、門洞可見外部 ✓、梯口洞（600–880,0–195）真貫穿；天花同樣放射紋；門框側面出現條紋色塊（1395–1420,640–760）。
13. **13_roof_deck**：僅見屋頂縱向直條紋理與梯口方孔；**看不到任何甲板錨點（護欄/聚光燈/木板架）**，E13 無法驗證；視角傾斜。
14. **14_arch_closeup**：拱形為約 14 段的多邊形，唇緣厚度約 0.07 m ✓；拱內為近黑單色；裙板有橫向木紋；左上可見窗框與反壁；右側有凹陷面板線（含邊緣磨損 ✓）。
15. **15_body_curve_closeup**：前轉角與頂蓋圓角連續、無折邊 ✓；烤漆半光澤 ✓；窗框凹陷反壁 ✓；窗內側有橫向拉絲；前臉凹槽為黑色雜訊平面；擋風無中柱。
16. **16_wireframe**：三角分布大致合理，但前擋風下與後段有跨整面的長細三角形（窗口反壁與殼面之間大量長邊）；無明顯退化。
17. **17_gray**：形體讀得出曲面、無翻面/暗斑；前臉凹槽為淺凹；擋風下緣有明顯折邊（約 y600–640）；無 Z-fighting。
18. **18_colliders**：複合方塊、非單一 Box ✓、門與梯口為空 ✓；**車頭左前轉角有一根細高方塊伸出殼外**（放大圖 c18：x≈75–165,y≈345–800 of 1000×1040 crop；原圖約 x438–483,y472–560），因其高度到 y=2.7 但擋風上段殼面在 z=5.008，方塊在 z 5.5–5.7，**伸出 0.5–0.7 m**（D-R01-004）；右前同。
19. **19_mounts**：錨點方塊/箭頭可見、顏色分組（紅=前、藍=車身、橙=底盤、紫=車尾、綠=車頂）、ID 唯一（驗證報告 53 唯一）；方向合理；前保險桿/絞盤包絡超出車殼符合規格宣告。

## 8. 缺陷清單（ACCEPTANCE_LOCK F 節格式）

```
Defect ID:            D-R01-001
Severity:             Major
Component:            FrontShell / WindowFrames（擋風開口）
Camera View:          01_front（正交前視）、15_body_curve_closeup
Expected:             兩片式擋風開口＋中央立柱（ACCEPTANCE_LOCK E1；landmarks front_view_features.windshield）
Actual:               單一八角形大開口，無中柱（開口 x742–1178,y300–468）
Reference Evidence:   ref_sheet.png 前視圖/hero 圖：兩片大玻璃、中央直柱
Render Evidence:      renders/round-01/01_front.png (742–1178,300–468)；c01.png
Root Cause:           WINDSHIELD 單一圓角矩形切口，未建中柱
Required Fix:         在開口中央加寬 ≥0.08 m 的立柱（含窗框反壁與厚度），開口仍真貫穿；錨點 WindshieldMount 不變
Verification Method:  正交前視截圖＋沿擋風法線射線：中柱處被擋、兩側貫穿；validate 增「中柱命中」檢查
Current Status:       Open
```
```
Defect ID:            D-R01-002
Severity:             Major
Component:            RoofShell / FrontShell（頂蓋 visor）
Camera View:          03_left / 04_right（正交側視），y=359 掃描
Expected:             頂蓋前突：landmarks roof_front_cap_overhang_top (zn 0.02, yn 0.97)，偏差 ≤0.012（D 節 1-③、E1）
Actual:               yn 0.97 處車頂前端 zn 0.082（偏差 0.062；頂蓋位於擋風頂角 zn 0.061 之後，無前突）
Reference Evidence:   landmarks.json front_face_profile_side_view；ref_sheet hero 圖頂蓋前突
Render Evidence:      03_left.png 橫掃 y=359 → x=1607；04_right.png y=359 → x=312
Root Cause:           造型只對齊 silhouette_outline_polygon（其頂前頂點 0.082 與前突地標本身互相矛盾，為 lock 缺陷）
Required Fix:         監工補充（收緊）：輪廓多邊形於 round-02 補入頂蓋前突頂點，Agent A 須使 yn≈0.93–0.97 的車頂前緣 zn ≤0.032，並維持擋風角點地標與 IoU≥0.93、SIL-dev≤0.02H；於報告列出新輪廓量測
Verification Method:  正交側視逐列掃描＋measure.ts 新增 ROOF-visor 項
Current Status:       Open
```
```
Defect ID:            D-R01-003
Severity:             Major
Component:            InteriorCeiling / InteriorWall_*（內裝 UV）、窗口反壁
Camera View:          11_interior_front、12_interior_rear、01_front、15_body_curve_closeup
Expected:             UV 方格形變 ≤15%、無拉伸（D 節 6）
Actual:               天花呈放射狀拉絲（11：x380–1500,y0–380；12：x840–1700,y0–400）；擋風內側波浪拉伸（01：x760–930,y320–460）；15 窗內側橫向拉絲（x1690–1900,y360–560）
Reference Evidence:   —（品質門檻）
Render Evidence:      上述截圖與像素範圍
Root Cause:           扇形/長細三角形 UV 以幾何比例外推，長邊 UV 長度與世界長度比失衡
Required Fix:         天花與內牆改以世界座標平面投影 UV（單位面積貼圖密度恆定）；報告附 UV Checker 方格形變統計（max ≤15%）
Verification Method:  UV 密度比腳本（每三角形 UV 面積/世界面積，max/min ≤1.15）＋ 11/12 重拍
Current Status:       Open
```
```
Defect ID:            D-R01-004
Severity:             Major
Component:            Colliders（FrontCorner_L/R，必要時 RearCorner_L/R）
Camera View:          18_colliders（front_right45）；放大 c18.png
Expected:             碰撞代理與外形吻合；不得在殼外形成隱形牆（C1-23、E18）
Actual:               FrontCorner 方塊中心 z=5.6、y 0.65–2.70，擋風上段殼面在 y=2.7 僅 z=5.008，方塊伸出殼外約 0.5–0.7 m
Reference Evidence:   colliders.ts FrontCorner（center z = SH.zFront−0.2，半厚 0.1）；layout.ts zFrontAt(2.7)=5.008
Render Evidence:      18_colliders.png 約 (438–483, 472–560)
Root Cause:           轉角方塊高度到 2.7 卻未隨擋風後傾切短/後移
Required Fix:         轉角碰撞分成下段（y≤1.35 垂直）與上段（沿擋風後傾，z 隨 zFrontAt(y) 後移）；任一碰撞方塊在殼外突出量 ≤0.05 m
Verification Method:  腳本：各碰撞方塊 8 角點與殼面最大外凸量；18 重拍
Current Status:       Open
```
```
Defect ID:            D-R01-005
Severity:             Major
Component:            截圖構圖（05_top、06_bottom、13_roof_deck）
Camera View:          05_top、06_bottom、13_roof_deck
Expected:             E5 正上：車頂圓角、頂蓋前突、寬 2.80、左右對稱須可見；E6 正下：地板、輪拱洞、離地 0.38；E13：梯口與護欄/聚光燈/木板架錨點位置
Actual:               05/06 只拍到中段約 8 m（bodyFullyInView=false），車頭車尾不可見；06 幾乎全黑；13 無任何錨點
Reference Evidence:   ACCEPTANCE_LOCK E 節
Render Evidence:      05_top.png、06_bottom.png、13_roof_deck.png；shots.json bodyFullyInView=false
Root Cause:           正交相機視錐寬度固定
Required Fix:         05/06 以全車入鏡（可旋轉 90° 讓長邊對 1920）；06 補底面補光；13 顯示車頂錨點（或同視角疊錨點）
Verification Method:  shots.json 對 05/06 要求 bodyFullyInView=true；人工複看
Current Status:       Open
```
```
Defect ID:            D-R01-006
Severity:             Major
Component:            WindowFrames（Living_R）
Camera View:          04_right（正交右視）
Expected:             生活區窗寬高相對誤差 ≤8%（寬 0.184 L=2.14 m）；左右窗位一致（D 節 7）
Actual:               Living_R 為 z −0.6~1.8（2.40 m，zn 0.345–0.552，寬 0.2065 → +12.2%）；Living_L 為 2.13 m；measure.ts 未量右側窗
Reference Evidence:   landmarks side_windows.living_L；layout.ts WINDOWS Living_R
Render Evidence:      04_right.png 716–1044,y413–518
Root Cause:           為避開門洞而右移並加寬
Required Fix:         允許因門洞右移（左緣 ≥ 門框右緣+0.15 m），但寬度須在 2.13 m ±8%（≤2.30 m）；measure.ts 增 Cab_R/Living_R/Cargo_R 量測
Verification Method:  measure.ts 右側窗項＋04_right 像素量測
Current Status:       Open
```
```
Defect ID:            D-R01-007
Severity:             Major
Component:            FrontWheelArch_L/_R、RearWheelArch_L/_R（mesh 內部）
Camera View:          16_wireframe、14_arch_closeup
Expected:             C1-18 非流形邊=0（每個 mesh 自身須為流形/開放邊）
Actual:               4 個輪拱 mesh 各 8 條 3 面共邊（共 32），例：FrontWheelArch_L (−0.740,0.876,3.197)→(−0.740,0.650,3.112)
Reference Evidence:   nonmanifold-report.json 組別「FrontWheelArch_L」等 8/8/8/8；我的 nm2.ts：intra-mesh 32
Render Evidence:      14_arch_closeup.png 拱唇與槽壁交界
Root Cause:           拱唇內外兩面與槽壁共用同一條邊
Required Fix:         拱槽壁與拱唇分開頂點（各自獨立邊）或改為共邊兩面的流形拓撲；跨 mesh T 接縫可保留
Verification Method:  per-mesh 非流形邊 =0（nm2.ts 重跑）
Current Status:       Open
```
```
Defect ID:            D-R01-008
Severity:             Minor
Component:            FrontShell / RearShell（前後視輪廓）
Camera View:          01_front、02_back
Expected:             前/後視輪廓為圓角、不呈方盒；車頭兩側微向內收圓（D 節 1-②⑤、landmarks wide_body_taper）
Actual:               兩側幾乎垂直（x646→650 over 500px），下緣兩角為直角（646,803）(1274,803)；前臉於 |x|≤1.03 m（74% 寬）為平面
Reference Evidence:   ref_sheet 前視圖
Render Evidence:      01_front.png 輪廓；17_gray.png
Root Cause:           前臉僅四角倒圓、無橫向冠面
Required Fix:         前臉加入橫向弧度（中央相對轉角前凸 ≥0.08 m）；下緣兩角倒圓 r≥0.15 m
Verification Method:  正交前視輪廓逐列寬度＋俯視 plan 剖面
Current Status:       Open
```
```
Defect ID:            D-R01-009
Severity:             Minor
Component:            LowerSkirt_L/_R、前/後下緣
Camera View:          01_front、14_arch_closeup、03_left
Expected:             lower_skirt_band yn 0.142–0.217「整圈深棕」，輪拱處包邊；金屬/烤漆質感
Actual:               僅左右側於拱間有棕色板，前/後下緣為米白（01_front y680–803 無深棕帶）；板面橫向木紋貼圖似實木
Reference Evidence:   landmarks lower_skirt_band
Render Evidence:      01_front.png (646–1274,680–803)；14_arch_closeup.png (0–720,440–640)
Root Cause:           裙板為側面獨立 mesh，貼圖借用條紋/木紋雜訊
Required Fix:         前後下緣以貼圖加上同色深棕帶（yn 0.142–0.217）；裙板貼圖改為塗裝金屬紋（無木紋）
Verification Method:  01/02 重拍像素量測；材質取樣 ΔE
Current Status:       Open
```
```
Defect ID:            D-R01-010
Severity:             Minor
Component:            *WheelArch_*（UV）
Camera View:          03_left、04_right、08_front_right45
Expected:             條紋僅出現在外板；拱槽內為橡膠色
Actual:               拱內出現棕色垂直條紋/色塊（03_left x1445–1470,y590–672；04_right x450–515,y590–672）
Reference Evidence:   —
Render Evidence:      上述像素範圍
Root Cause:           拱槽 UV 落在條紋貼圖區
Required Fix:         拱槽內側 UV 移至橡膠/金屬區
Verification Method:  03/04/08 重拍；拱內平均色對 #373A38 ΔE≤6
Current Status:       Open
```
```
Defect ID:            D-R01-011
Severity:             Minor
Component:            ARCH（輪拱半徑）
Camera View:          03_left/04_right（正交側視）
Expected:             輪心 yn 豁免後，拱頂應貼近可行下限（0.52+0.52）/3=0.347
Actual:               拱頂 yn≈0.409（ARCH.r=0.66，含唇緣）；參考拱圓 r=0.19H=0.57 m
Reference Evidence:   landmarks arch_circles
Render Evidence:      03_left.png 拱頂 y≈583
Root Cause:           間隙取 0.14 m
Required Fix:         ARCH.r ≤0.60（間隙 ≤0.08 m），拱頂 yn ≤0.377，拱中心 zn 維持
Verification Method:  側視掃描拱頂 y；輪拱錨點包絡仍容納 R=0.52
Current Status:       Open
```

## 9. 退回項目（第 2 輪需全部 Closed 才可 APPROVED）

Major：D-R01-001 擋風中柱；D-R01-002 頂蓋前突；D-R01-003 UV 拉伸；D-R01-004 碰撞轉角伸出；D-R01-005 05/06/13 截圖；D-R01-006 右生活區窗；D-R01-007 輪拱 mesh 非流形。
Minor：D-R01-008 前後視方盒；D-R01-009 下緣裙板；D-R01-010 條紋滲入拱內；D-R01-011 拱半徑。
另需：measure.ts 改回純門檻（不加 0.02 m 解析度）、補右側窗量測、填實/未填實 IoU 同列；reports.ts 補嚴格模式自相交揭露（建議）。

**監工結論：NOT APPROVED（72/100）。**
