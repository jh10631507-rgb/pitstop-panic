# ASSET_001 缺陷紀錄（Agent A 填寫處置；狀態由監工驗證後才可改為 Closed）

## Round-01（監工 72/100，NOT APPROVED）
| ID | 嚴重度 | 標題 | Agent A 處置 | 狀態 |
|---|---|---|---|---|
| D-R01-001 | Major | 擋風無中柱 | 擋風改為左右兩片開口，中柱寬 0.12 m；驗證含中柱實體射線 | Fixed-Pending-Verify |
| D-R01-002 | Major | 頂蓋前突缺失 | Round-03：屋頂邊條改為「底面平台→前緣面→圓角→平頂」折線（前端 k=1、轉角漸變回圓角屋緣）；yFrontTop 2.77。輪廓多邊形依監工 round-02 §4 另存 landmarks_r2_addendum.json（landmarks.json 未改）。measure：ROOF-visor-tip 0.020、-under yn 0.928/厚 0.073H、-overhang 0.0517 zn、-width 1.12 m；IoU 0.991/0.991/0.991；SIL-dev 0.0194H | Fixed-Pending-Verify |
| D-R01-003 | Major | 內裝 UV 拉伸 | 內裝改世界座標等向投影，移除木紋橫線；11/12 號圖檢視 | Fixed-Pending-Verify |
| D-R01-004 | Major | 碰撞轉角方塊伸出殼外 | 前轉角拆 6 段、後轉角重算；測試：外凸 ≤0.05 m | Fixed-Pending-Verify |
| D-R01-005 | Major | 05/06/13 視角 | 俯/仰視正交範圍加大（bodyFullyInView=true）、底視補光、13 開啟錨點顯示 | Fixed-Pending-Verify |
| D-R01-006 | Major | Living_R 窗過寬 | 寬 2.20 m；measure 補量 Cab_R/Living_R/Cargo_R；移除 0.02 m 解析度加料（6c） | Fixed-Pending-Verify |
| D-R01-007 | Major | 輪拱 mesh 內非流形 | 內側板併入裙板零件；新增測試：單一零件內非流形邊=0 | Fixed-Pending-Verify |
| D-R01-008 | Minor | 前後視輪廓方盒 | Round-03：整車分段線性後處理變形（warp.ts，先沿節點平面切分再移位）：前臉中央外凸 0.11 m（measure BOX-bulge 0.082 m）、側面內收 0.05 m（BOX-taper 0.078）、下緣圓角 r=0.15/0.158（BOX-fillet 0.156）、最寬 2.800。前臉貼附錨點隨表面前移。LOD0 5594 tri | Fixed-Pending-Verify |
| D-R01-009 | Minor | 前後下緣無深棕帶／裙板木紋 | 貼圖加整圈 y<0.65 深棕帶；裙板 UV 改等向 | Fixed-Pending-Verify |
| D-R01-010 | Minor | 條紋色滲入輪拱 | 側/前面板開口側牆 UV 改橡膠區 | Fixed-Pending-Verify |
| D-R01-011 | Minor | 拱頂過高 | ARCH.r 0.66→0.60，拱頂 yn 0.373 ≤0.377 | Fixed-Pending-Verify |

## Round-02（監工 85/100，NOT APPROVED）新增
| ID | 嚴重度 | 標題 | Agent A 處置 | 狀態 |
|---|---|---|---|---|
| D-R02-001 | Minor | 外殼 UV 密度統計與整理 | Round-03：新增 `uvStats`（geometryChecks.ts）與 `uv-report.json`；tile 投影改為法線感知、tile/paint 以每公尺 1/TOTAL 等向；paint 圖高度改為與周長等比（方格不拉伸）；屋頂邊條 v 改為剖面弧長；內裝/地板/屋頂與 paint 同密度。測試：Left/Right/Rear paint、Floor、InteriorWall_L/R、Ceiling、Roof tile 區 badShare ≤10%。**仍超標（如實列出）**：FrontShell paint 20.2%、RoofShell paint 16.6%、LowerSkirt skirt 區 33.8%、輪拱 17–25%、InteriorWall_Front 18.4%、WindowFrames rubber 13.1%、BodyTrim 10.1%；原因＝UV 指定後的下緣圓角/內收/前臉外凸變形使帶狀區密度變化；零 UV 面積三角形剩 FrontShell 108、RearShell 58、Left/Right 17、RoofShell 24、InteriorWall_Rear 12（皆為反壁/窄面）。 | Partially-Fixed（請監工判定） |
