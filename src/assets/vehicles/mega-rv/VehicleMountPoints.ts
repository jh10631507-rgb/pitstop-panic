/**
 * Mega-RV 安裝錨點表（單一來源）。座標與 VehicleDimensions 相同：X 右、Y 上、Z 前。
 * 每個錨點的本地 +Z 軸＝安裝方向（朝外），+Y＝向上（垂直安裝時 +Y＝車頭方向）。
 * envelope：安裝包絡（本地 size=[寬(x),高(y),深(z 沿安裝方向)]，center 偏移為沿 +Z 的 depth/2）。
 */
import { VEHICLE_DIMENSIONS as D } from './VehicleDimensions.ts';
import { frontBulgeAt } from './body/warp.ts';
/** 前臉外凸（D-R01-008）：貼附於前面板/擋風的錨點隨表面前移。 */
const ON_FRONT_FACE = new Set(['WindshieldMount', 'HeadlightMount_L', 'HeadlightMount_R', 'FrontIndicatorMount_L', 'FrontIndicatorMount_R', 'FrontGrilleMount', 'WiperMount_L', 'WiperMount_R', 'FrontPlateMount']);

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export interface MountSpec {
  id: string;
  name: string;
  group: 'front' | 'body' | 'chassis' | 'rear' | 'roof';
  position: Vec3;
  quaternion: Quat;
  scale: Vec3;
  installDirection: Vec3;
  /** 預定安裝的未來資產。 */
  asset: string;
  envelope: { size: Vec3; offset: Vec3 };
  note?: string;
  /** 是否為任務書必要錨點（false＝本專案為相容性新增）。 */
  required: boolean;
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function lookQuat(dirIn: Vec3): Quat {
  const z = norm(dirIn);
  const up: Vec3 = Math.abs(z[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0];
  const x = norm(cross(up, z));
  const y = cross(z, x);
  const m00 = x[0], m01 = y[0], m02 = z[0];
  const m10 = x[1], m11 = y[1], m12 = z[1];
  const m20 = x[2], m21 = y[2], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q: Quat;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return q;
}

const PX: Vec3 = [1, 0, 0];
const NX: Vec3 = [-1, 0, 0];
const PY: Vec3 = [0, 1, 0];
const NY: Vec3 = [0, -1, 0];
const PZ: Vec3 = [0, 0, 1];
const NZ: Vec3 = [0, 0, -1];

const SHELL_Z = D.length / 2 - D.bumperBay; // 5.80
/** 擋風玻璃面板法線（與 layout 的 F3 面一致：後傾 atan(0.74)）。 */
const TAN = 0.74;
const WS_N: Vec3 = norm([0, 1, TAN * 0 + TAN]); // 向上 0.74、向前 1 的比例（法線＝(0,tan,1)/|.|）
const WS_DIR: Vec3 = norm([0, TAN, 1]);
void WS_N;

const specs: MountSpec[] = [];
function mp(
  group: MountSpec['group'],
  name: string,
  asset: string,
  position: Vec3,
  dir: Vec3,
  size: Vec3,
  depth: number,
  required = true,
  note?: string,
): void {
  if (ON_FRONT_FACE.has(name)) position = [position[0], position[1], position[2] + frontBulgeAt(position[0])];
  specs.push({
    id: `MRV-${String(specs.length + 1).padStart(3, '0')}`,
    name,
    group,
    position,
    quaternion: lookQuat(dir),
    scale: [1, 1, 1],
    installDirection: norm(dir),
    asset,
    envelope: { size: [size[0], size[1], depth], offset: [0, 0, depth / 2] },
    note,
    required,
  });
}

const sideX = D.width / 2 - 0.02; // 側面安裝面（車殼外面 1.38）
const Y_WINDOW = 2.115;

// ---- 車頭 ----
mp('front', 'WindshieldMount', 'MegaRV_Windshield', [0, 2.262, 5.3325], WS_DIR, [1.86, 0.8, 0], 0.08, true, '傾斜面中心；玻璃 1.86×≈0.72，預留橡膠條與中柱');
mp('front', 'HeadlightMount_L', 'MegaRV_Headlight_L', [-0.755, 0.94, SHELL_Z], PZ, [0.35, 0.32, 0], 0.12);
mp('front', 'HeadlightMount_R', 'MegaRV_Headlight_R', [0.755, 0.94, SHELL_Z], PZ, [0.35, 0.32, 0], 0.12);
mp('front', 'FrontIndicatorMount_L', 'MegaRV_Indicator_FL', [-0.76, 0.615, SHELL_Z], PZ, [0.32, 0.13, 0], 0.1);
mp('front', 'FrontIndicatorMount_R', 'MegaRV_Indicator_FR', [0.76, 0.615, SHELL_Z], PZ, [0.32, 0.13, 0], 0.1);
mp('front', 'FrontGrilleMount', 'MegaRV_Grille', [0, 0.85, SHELL_Z], PZ, [0.9, 0.54, 0], 0.18);
mp('front', 'FrontBumperMount', 'MegaRV_BumperFront', [0, 0.5, SHELL_Z], PZ, [2.8, 0.4, 0], D.bumperBay, true, '前保險桿包絡：延伸到 z=6.00');
mp('front', 'FrontWinchMount', 'MegaRV_WinchFront', [0, 0.46, SHELL_Z], PZ, [0.6, 0.35, 0], D.bumperBay);
mp('front', 'FrontTowHookMount_L', 'MegaRV_TowHook_FL', [-0.55, 0.42, SHELL_Z], PZ, [0.15, 0.15, 0], 0.15);
mp('front', 'FrontTowHookMount_R', 'MegaRV_TowHook_FR', [0.55, 0.42, SHELL_Z], PZ, [0.15, 0.15, 0], 0.15);
mp('front', 'WiperMount_L', 'MegaRV_Wiper_L', [-0.45, 1.956, 5.559], WS_DIR, [0.1, 0.1, 0], 0.1);
mp('front', 'WiperMount_R', 'MegaRV_Wiper_R', [0.45, 1.956, 5.559], WS_DIR, [0.1, 0.1, 0], 0.1);
mp('front', 'MirrorMount_L', 'MegaRV_Mirror_L', [-D.width / 2 + 0.02, 2.0, 5.1], NX, [0.2, 0.3, 0], 0.45);
mp('front', 'MirrorMount_R', 'MegaRV_Mirror_R', [D.width / 2 - 0.02, 2.0, 5.1], PX, [0.2, 0.3, 0], 0.45);
mp('front', 'FrontPlateMount', 'MegaRV_Plate_Front', [0, 0.52, SHELL_Z + 0.05], PZ, [0.36, 0.18, 0], 0.03);

// ---- 車身 ----
mp('body', 'DriverWindowMount', 'MegaRV_Window_Driver', [-sideX, 2.12, 4.4], NX, [1.9, 0.86, 0], 0.07);
mp('body', 'PassengerWindowMount', 'MegaRV_Window_Passenger', [sideX, 2.12, 4.4], PX, [1.9, 0.86, 0], 0.07);
mp('body', 'LivingWindowMount_L', 'MegaRV_Window_Living_L', [-sideX, Y_WINDOW, 1.623], NX, [2.13, 0.73, 0], 0.07);
mp('body', 'LivingWindowMount_R', 'MegaRV_Window_Living_R', [sideX, Y_WINDOW, 0.65], PX, [2.2, 0.73, 0], 0.07);
mp('body', 'KitchenWindowMount', 'MegaRV_Window_Kitchen', [-sideX, Y_WINDOW, -1.0], NX, [1.5, 0.73, 0], 0.07);
mp('body', 'CargoWindowMount_L', 'MegaRV_Window_Cargo_L', [-sideX, 2.155, -3.885], NX, [2.03, 0.63, 0], 0.07, false, '後段貨艙側窗（任務書 §10 要求開口；錨點為相容性新增）');
mp('body', 'CargoWindowMount_R', 'MegaRV_Window_Cargo_R', [sideX, 2.155, -3.885], PX, [2.03, 0.63, 0], 0.07, false);
mp('body', 'SideDoorMount', 'MegaRV_Door_Side', [sideX, 1.625, 2.45], PX, [0.9, 1.95, 0], 0.08, true, '門洞淨寬 0.90、淨高 1.95（y 0.65–2.60）');
mp('body', 'SideDoorHingeMount', 'MegaRV_Door_Hinge', [sideX, 1.625, 2.9], PX, [0.06, 1.95, 0], 0.06, true, '鉸鏈在前緣（門向前開）；開門運動空間向 +X');
mp('body', 'SideStepMount', 'MegaRV_Step_Side', [sideX + 0.02, 0.52, 2.45], PX, [0.9, 0.12, 0], 0.4);
mp('body', 'StorageHatchMount_L', 'MegaRV_StorageHatch_L', [-sideX, 0.93, -4.1], NX, [1.6, 0.38, 0], 0.05);
mp('body', 'StorageHatchMount_R', 'MegaRV_StorageHatch_R', [sideX, 0.93, -4.1], PX, [1.6, 0.38, 0], 0.05);

// ---- 底盤 ----
mp('chassis', 'ChassisMount', 'MegaRV_Chassis', [0, 0.53, 0], NY, [2.6, 11.4, 0], 0.15, true, '地板底面 y=0.53；底盤包絡向下到離地 0.38 以下');
mp('chassis', 'FrontAxleMount', 'MegaRV_Axle_Front', [0, D.tireRadius, D.frontAxleZ], NY, [2.35, 0.2, 0], 0.2);
mp('chassis', 'RearAxleMount', 'MegaRV_Axle_Rear', [0, D.tireRadius, D.rearAxleZ], NY, [2.35, 0.2, 0], 0.2);
mp('chassis', 'FrontWheelMount_L', 'MegaRV_Wheel_FL', [-D.trackWidth / 2, D.tireRadius, D.frontAxleZ], NX, [1.04, 1.04, 0], D.tireWidth, true, `輪半徑 ${D.tireRadius}；轉向/懸吊相容性待整車整合驗證`);
mp('chassis', 'FrontWheelMount_R', 'MegaRV_Wheel_FR', [D.trackWidth / 2, D.tireRadius, D.frontAxleZ], PX, [1.04, 1.04, 0], D.tireWidth, true);
mp('chassis', 'RearWheelMount_L', 'MegaRV_Wheel_RL', [-D.trackWidth / 2, D.tireRadius, D.rearAxleZ], NX, [1.04, 1.04, 0], D.tireWidth, true);
mp('chassis', 'RearWheelMount_R', 'MegaRV_Wheel_RR', [D.trackWidth / 2, D.tireRadius, D.rearAxleZ], PX, [1.04, 1.04, 0], D.tireWidth, true);
mp('chassis', 'EngineMount', 'MegaRV_Engine', [0, 0.46, 4.7], NY, [1.4, 1.2, 0], 0.4);
mp('chassis', 'FuelTankMount', 'MegaRV_FuelTank', [0, 0.46, -0.6], NY, [1.2, 1.6, 0], 0.3);

// ---- 車尾 ----
mp('rear', 'RearWindowMount', 'MegaRV_Window_Rear', [0.28, 2.05, -SHELL_Z], NZ, [0.84, 0.8, 0], 0.07);
mp('rear', 'TaillightMount_L', 'MegaRV_Taillight_L', [-0.69, 0.725, -SHELL_Z], NZ, [0.34, 0.35, 0], 0.1);
mp('rear', 'TaillightMount_R', 'MegaRV_Taillight_R', [0.69, 0.725, -SHELL_Z], NZ, [0.34, 0.35, 0], 0.1);
mp('rear', 'RearBumperMount', 'MegaRV_BumperRear', [0, 0.5, -SHELL_Z], NZ, [2.8, 0.4, 0], D.bumperBay, true, '後保險桿包絡：延伸到 z=-6.00');
mp('rear', 'RearWinchMount', 'MegaRV_WinchRear', [0, 0.46, -SHELL_Z], NZ, [0.6, 0.35, 0], D.bumperBay);
mp('rear', 'RearLadderMount', 'MegaRV_Ladder_Rear', [-0.55, 1.95, -SHELL_Z], NZ, [D.ladderWidth, 2.1, 0], 0.15, true, '外掛爬梯，寬 0.65，由 y≈0.9 到車頂 3.0');
mp('rear', 'RearPlateMount', 'MegaRV_Plate_Rear', [0, 0.52, -SHELL_Z - 0.05], NZ, [0.36, 0.18, 0], 0.03);
mp('rear', 'RearTowHookMount_L', 'MegaRV_TowHook_RL', [-0.55, 0.42, -SHELL_Z], NZ, [0.15, 0.15, 0], 0.15);
mp('rear', 'RearTowHookMount_R', 'MegaRV_TowHook_RR', [0.55, 0.42, -SHELL_Z], NZ, [0.15, 0.15, 0], 0.15);

// ---- 車頂 ----
mp('roof', 'InteriorLadderMount', 'MegaRV_Ladder_Interior', [-0.62, D.roofDeckHeight, 2.45], PY, [D.ladderWidth, 0.9, 0], 1.0, true, '梯口 0.80×0.90，梯寬 0.65');
mp('roof', 'RoofRailingMount', 'MegaRV_Railing', [0, D.roofDeckHeight, 0], PY, [2.3, 10.4, 0], 0.9);
mp('roof', 'SpotlightMount', 'MegaRV_Spotlight', [0, D.roofDeckHeight, 4.1], PY, [0.5, 0.5, 0], 0.5);
mp('roof', 'PlankRackMount', 'MegaRV_PlankRack', [0.55, D.roofDeckHeight, -2.0], PY, [0.9, 3.0, 0], 0.4);
mp('roof', 'RoofWinchControlMount', 'MegaRV_WinchControl', [0.75, D.roofDeckHeight, -4.0], PY, [0.45, 0.45, 0], 0.45);
mp('roof', 'RoofStorageMount', 'MegaRV_RoofStorage', [0.2, D.roofDeckHeight, -0.6], PY, [1.0, 1.6, 0], 0.5);
mp('roof', 'SafetyRopeMount_Front', 'MegaRV_RopeAnchor_F', [0, D.roofDeckHeight, 4.4], PY, [0.12, 0.12, 0], 0.12);
mp('roof', 'SafetyRopeMount_Rear', 'MegaRV_RopeAnchor_R', [0, D.roofDeckHeight, -5.2], PY, [0.12, 0.12, 0], 0.12);

export const MOUNT_SPECS: readonly MountSpec[] = Object.freeze(specs);

/** 任務書指定的必要錨點名稱（不含相容性新增者）。 */
export const REQUIRED_MOUNT_NAMES: readonly string[] = Object.freeze(
  specs.filter((s) => s.required).map((s) => s.name),
);
