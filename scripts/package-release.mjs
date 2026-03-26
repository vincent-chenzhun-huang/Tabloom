import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');
const distDir = resolve(rootDir, 'dist');
const releaseDir = resolve(rootDir, 'release');

const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(resolve(rootDir, 'manifest.json'), 'utf8'));

if (pkg.version !== manifest.version) {
  console.error(
    `Version mismatch: package.json=${pkg.version}, manifest.json=${manifest.version}. ` +
    'Update both files before packaging a release.',
  );
  process.exit(1);
}

const version = manifest.version;
const archivePath = resolve(releaseDir, `tabloom-v${version}.zip`);

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const pythonCmd = ['python3', 'python'].find((cmd) => {
  const result = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
  return result.status === 0;
});

if (!pythonCmd) {
  console.error('Python 3 is required to create the release ZIP archive.');
  process.exit(1);
}

run(npmCmd, ['run', 'typecheck'], rootDir);
run(npmCmd, ['run', 'build'], rootDir);

if (!existsSync(distDir)) {
  console.error('Build succeeded but dist/ was not created.');
  process.exit(1);
}

const distEntries = readdirSync(distDir);
if (distEntries.length === 0) {
  console.error('dist/ is empty; refusing to create an empty release archive.');
  process.exit(1);
}

rmSync(releaseDir, { recursive: true, force: true });
mkdirSync(releaseDir, { recursive: true });

run(pythonCmd, ['-m', 'zipfile', '-c', archivePath, ...distEntries], distDir);

console.log(`Created ${relative(rootDir, archivePath)}`);

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
