import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const MANIFEST = 'https://sicko778.github.io/mycelium/desktop/update.json';
const SOURCE_ZIP = 'https://codeload.github.com/Sicko778/mycelium/zip/refs/heads/main';
/** Which deployed version this downloaded copy is. Not in the repo (gitignored), so only downloads have one. */
const VERSION_FILE = '.mycelium-version';

/**
 * Copies downloaded with GitHub's "Download ZIP" (no .git folder) update themselves through the dev server:
 *   GET  /__update  → { enabled, current, latest }
 *   POST /__update  → download the latest source, copy it over this folder, npm install if dependencies changed.
 * A git checkout is someone's working copy, so it's never touched.
 */
function sourceUpdates(): Plugin {
  const root = process.cwd();
  const versionPath = join(root, VERSION_FILE);
  const latest = async () => ((await (await fetch(MANIFEST, { cache: 'no-store' })).json()) as { version: string }).version;
  const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

  async function apply() {
    const version = await latest();
    const tmp = mkdtempSync(join(tmpdir(), 'mycelium-update-'));
    try {
      writeFileSync(join(tmp, 'source.zip'), Buffer.from(await (await fetch(SOURCE_ZIP)).arrayBuffer()));
      execFileSync('tar', ['-xf', 'source.zip'], { cwd: tmp }); // Windows 10+ ships tar, which reads zips
      const top = readdirSync(tmp, { withFileTypes: true }).find((e) => e.isDirectory())!.name;
      const oldLock = read(join(root, 'package-lock.json'));
      rmSync(join(root, 'src'), { recursive: true, force: true }); // so files deleted upstream go too
      // The running .bat can't be replaced safely: cmd reads it line by line while it runs.
      cpSync(join(tmp, top), root, { recursive: true, filter: (from) => !from.endsWith('Start Mycelium.bat') });
      if (read(join(root, 'package-lock.json')) !== oldLock) {
        execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: true });
      }
      writeFileSync(versionPath, version);
      return version;
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  return {
    name: 'mycelium-source-updates',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__update', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        try {
          if (existsSync(join(root, '.git'))) return res.end(JSON.stringify({ enabled: false }));
          if (req.method === 'POST') return res.end(JSON.stringify({ version: await apply() }));
          const newest = await latest();
          if (!read(versionPath)) writeFileSync(versionPath, newest); // a fresh download is the latest version
          res.end(JSON.stringify({ enabled: true, current: read(versionPath).trim(), latest: newest }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [sourceUpdates()],
  server: { port: 5174 },
  test: { environment: 'node' },
});
