import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import net from 'node:net';

// Test-only cluster: loopback, a fresh directory and a filtered environment.
// Never reads DATABASE_URL, Neon credentials, existing PostgreSQL data or services.
const root = resolve('../..');
const folder = join(root, 'generated-artifacts', `demo-postgres-${Date.now()}`);
const data = join(folder, 'cluster');
const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8' };
const listener = net.createServer();
await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
await mkdir(folder, { recursive: true });
let started = false;
try {
  execFileSync('initdb', ['-D', data, '-U', 'recruitflow_test_owner', '-A', 'trust', '--no-locale', '-E', 'UTF8'], { env, stdio: 'pipe' });
  execFileSync('pg_ctl', ['-D', data, '-l', join(folder, 'server.log'), '-o', `-h 127.0.0.1 -p ${port} -k ${folder} -c max_connections=12`, '-w', 'start'], { env, stdio: 'pipe' });
  started = true;
  const result = spawnSync(process.execPath, ['--test', join(root, 'generated-artifacts/demo-postgres-tests.cjs')], {
    env: { ...env, NODE_ENV: 'test', RECRUITFLOW_ISOLATED_TEST_PORT: String(port), RECRUITFLOW_ISOLATED_CLUSTER: data, RECRUITFLOW_TEST_ROOT: root },
    encoding: 'utf8', timeout: 120000,
  });
  const report = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  await writeFile(join(root, 'generated-artifacts/postgres-results.txt'), report);
  process.stdout.write(report);
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], { env, stdio: 'pipe' });
  const log = await readFile(join(folder, 'server.log'), 'utf8').catch(() => '');
  await writeFile(join(root, 'generated-artifacts/postgres-test-server.log'), log);
  await rm(folder, { recursive: true, force: true });
}
