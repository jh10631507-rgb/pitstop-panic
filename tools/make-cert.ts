/**
 * 產生區域網路測試用的自簽 HTTPS 憑證（certs/key.pem、certs/cert.pem），包含 localhost 與本機所有區網 IP。
 * 需要系統有 openssl。手機第一次連線時要在瀏覽器裡同意「不安全的憑證」。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'certs');
mkdirSync(dir, { recursive: true });
const ips: string[] = [];
for (const list of Object.values(networkInterfaces())) {
  for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
}
const san = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((ip) => `IP:${ip}`)].join(',');
try {
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '365',
    '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
    '-subj', '/CN=pitstop-panic-dev', '-addext', `subjectAltName=${san}`,
  ], { stdio: 'ignore' });
} catch {
  console.error('找不到 openssl。可以改用 mkcert（https://github.com/FiloSottile/mkcert）或 README 中的 tunnel 方式。');
  process.exit(1);
}
console.log(`已產生 certs/key.pem 與 certs/cert.pem（${san}）`);
console.log('啟動 HTTPS：');
console.log('  macOS / Linux：HTTPS_KEY=certs/key.pem HTTPS_CERT=certs/cert.pem npm run dev');
console.log('  Windows PowerShell：$env:HTTPS_KEY="certs/key.pem"; $env:HTTPS_CERT="certs/cert.pem"; npm run dev');
