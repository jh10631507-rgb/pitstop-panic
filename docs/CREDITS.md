# 素材與授權（CREDITS）

## 字型（隨遊戲發佈子集）

| 字型 | 作者 | 授權 | 用途 |
|---|---|---|---|
| Anton | Vernon Adams | SIL Open Font License 1.1 | 標題、儀表數字、車牌房號、倒數 |
| Noto Sans CJK TC（Medium、Black） | Google、Adobe（Source Han Sans） | SIL Open Font License 1.1 | 中文介面文字 |

子集由 `tools/subset_fonts.py` 產生（只含語系檔與 HTML 用到的字元），檔名已改為 `*-subset.woff`，不使用原字型的保留名稱。自由輸入的文字（暱稱等）若有子集外的字，會退回系統字型。

## 3D 模型

全部由程式建立（`client/scene/`），沒有外部模型檔：
- Kuroda Bitz（虛構車款，無真實品牌或商標）
- 角色「錐仔」「油罐」「螺帽」：原創設計，以修車廠物件為主題（見 DECISIONS D-008）
- 高架橋、城市、路燈、門架、招牌文字（Canvas 即時繪製）

## 音效

全部由 Web Audio API 即時合成（`client/core/audio.ts`），沒有錄音素材。

## 程式碼

遊戲本身沒有任何第三方執行期程式碼。開發工具：TypeScript、Playwright、esbuild（devDependencies，僅用於型別檢查、測試與正式版打包）。
