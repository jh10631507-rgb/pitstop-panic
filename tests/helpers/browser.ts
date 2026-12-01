/** 端對端測試用的瀏覽器啟動設定 */
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import type { Browser } from 'playwright';

export async function launchBrowser(extraArgs: string[] = []): Promise<Browser> {
  const exe = process.env.PW_CHROME ?? (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
  // 沒有 GPU 的環境（CI、容器）用 SwiftShader 軟體繪製；有 GPU 的電腦可設 PW_GPU=1
  const args = process.env.PW_GPU === '1' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  return chromium.launch({ executablePath: exe, headless: process.env.PW_HEADED !== '1', args: [...args, '--autoplay-policy=no-user-gesture-required', ...extraArgs] });
}
