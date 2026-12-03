# ASSET_001 缺陷紀錄（Agent A 填寫處置；狀態由監工驗證後才可改為 Closed）

## Round-01（監工 72/100，NOT APPROVED）
| ID | 嚴重度 | 標題 | Agent A 處置 | 狀態 |
|---|---|---|---|---|
| D-R01-001 | Major | 擋風無中柱 | 擋風改為左右兩片開口，中柱寬 0.12 m；驗證含中柱實體射線 | Fixed-Pending-Verify |
| D-R01-002 | Major | 頂蓋前突缺失 | 尚未修（涉及前輪廓非單調與屋頂邊條重做；待監工補強輪廓多邊形） | Open |
| D-R01-003 | Major | 內裝 UV 拉伸 | 內裝改世界座標等向投影，移除木紋橫線；11/12 號圖檢視 | Fixed-Pending-Verify |
| D-R01-004 | Major | 碰撞轉角方塊伸出殼外 | 前轉角拆 6 段、後轉角重算；測試：外凸 ≤0.05 m | Fixed-Pending-Verify |
| D-R01-005 | Major | 05/06/13 視角 | 俯/仰視正交範圍加大（bodyFullyInView=true）、底視補光、13 開啟錨點顯示 | Fixed-Pending-Verify |
| D-R01-006 | Major | Living_R 窗過寬 | 寬 2.20 m；measure 補量 Cab_R/Living_R/Cargo_R；移除 0.02 m 解析度加料（6c） | Fixed-Pending-Verify |
| D-R01-007 | Major | 輪拱 mesh 內非流形 | 內側板併入裙板零件；新增測試：單一零件內非流形邊=0 | Fixed-Pending-Verify |
| D-R01-008 | Minor | 前後視輪廓方盒 | 尚未修 | Open |
| D-R01-009 | Minor | 前後下緣無深棕帶／裙板木紋 | 貼圖加整圈 y<0.65 深棕帶；裙板 UV 改等向 | Fixed-Pending-Verify |
| D-R01-010 | Minor | 條紋色滲入輪拱 | 側/前面板開口側牆 UV 改橡膠區 | Fixed-Pending-Verify |
| D-R01-011 | Minor | 拱頂過高 | ARCH.r 0.66→0.60，拱頂 yn 0.373 ≤0.377 | Fixed-Pending-Verify |
