/** 啟動真正的伺服器子程序（隨機埠），測試結束時關閉 */
import { fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface RunningServer {
  port: number;
  url: string;
  wsUrl: string;
  proc: ChildProcess;
  stop(): Promise<void>;
}

export function startServer(extraArgs: string[] = ['--dev', '--quiet'], env: Record<string, string> = {}): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    const proc = fork(join(root, 'server', 'main.ts'), ['--port=0', ...extraArgs], {
      execArgv: ['--disable-warning=ExperimentalWarning'],
      env: { ...process.env, PITSTOP_MATCH_DIR: join(root, 'test-results', 'matches'), ...env },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let stderr = '';
    proc.stderr?.on('data', (d: unknown) => { stderr += String(d); });
    const timer = setTimeout(() => reject(new Error('server start timeout\n' + stderr)), 15000);
    proc.on('message', (m: unknown) => {
      const msg = m as { type?: string; port?: number };
      if (msg.type === 'listening' && msg.port) {
        clearTimeout(timer);
        const port = msg.port;
        resolve({
          port,
          url: `http://127.0.0.1:${port}`,
          wsUrl: `ws://127.0.0.1:${port}/ws`,
          proc,
          stop: () => new Promise<void>((res) => {
            if (proc.exitCode !== null) { res(); return; }
            proc.once('exit', () => res());
            proc.kill('SIGTERM');
            (setTimeout(() => proc.kill('SIGKILL'), 2000) as unknown as { unref?: () => void }).unref?.();
          }),
        });
      }
    });
    proc.on('exit', (code: number | null) => {
      clearTimeout(timer);
      if (code !== 0 && code !== null) reject(new Error(`server exited ${code}\n${stderr}`));
    });
  });
}
