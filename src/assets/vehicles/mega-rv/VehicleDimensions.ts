/**
 * Mega-RV 統一尺寸設定（單位：公尺）。所有後續車輛資產（輪胎、底盤、保險桿、內裝…）必須從這裡取值，
 * 不得在各模組硬編碼。座標：X 左右（右 +X）、Y 上、Z 前後（車頭 +Z）、原點＝車輛地面投影中心。
 */
export const VEHICLE_DIMENSIONS = Object.freeze({
  /** 整車包絡（含後續保險桿、絞盤、掛架）。主車殼本身必須在此包絡之內。 */
  length: 12.0,
  width: 2.8,
  /** 含後續車頂設備的整車高度上限（不是主車殼高度）。 */
  heightLimit: 4.2,
  wheelbase: 6.2,
  trackWidth: 2.35,
  tireRadius: 0.52,
  /** 輪胎寬（本階段僅用於輪拱間隙；輪胎資產尚未製作，標記為待整合驗證）。 */
  tireWidth: 0.32,
  groundClearance: 0.38,
  /** 車廂地板（上表面）高度。 */
  floorHeight: 0.65,
  /** 室內淨高：地板上表面到天花板下表面。 */
  interiorHeight: 2.05,
  roofDeckHeight: 3.0,
  aisleWidth: 0.95,
  doorWidth: 0.9,
  doorHeight: 1.95,
  ladderWidth: 0.65,
  /** 前/後軸 Z（軸距 6.2；對應鎖定地標 zn=0.179/0.697：前懸 2.0 m、後懸 3.4 m）。 */
  frontAxleZ: 3.8,
  rearAxleZ: -2.4,
  /** 保險桿/絞盤預留：主車殼前後端各退讓此距離（使包絡剛好是 12.00 m）。 */
  bumperBay: 0.2,
  /** 側面預留（車殼 2.76＋裝飾條到 2.80）。 */
  trimOverhang: 0.02,
});

export type VehicleDimensions = typeof VEHICLE_DIMENSIONS;

/** 由基本尺寸推導的常用值（單一來源）。 */
export const DERIVED = Object.freeze({
  ceilingUnderY: VEHICLE_DIMENSIONS.floorHeight + VEHICLE_DIMENSIONS.interiorHeight,
  wheelX: VEHICLE_DIMENSIONS.trackWidth / 2,
  wheelCenterY: VEHICLE_DIMENSIONS.tireRadius,
  halfLength: VEHICLE_DIMENSIONS.length / 2,
  halfWidth: VEHICLE_DIMENSIONS.width / 2,
  shellHalfLength: VEHICLE_DIMENSIONS.length / 2 - VEHICLE_DIMENSIONS.bumperBay,
});

export const MEGA_RV_ASSET_ID = 'ASSET_001_MEGA_RV_BODY_SHELL';
export const MEGA_RV_ASSET_VERSION = '1.0.0';
export const MEGA_RV_SEED = 0x5eed001;
