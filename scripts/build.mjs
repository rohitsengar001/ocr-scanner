// Builds the core package first, then the packages that depend on it.
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { fileURLToPath, URL } from 'node:url';

const DEPENDANTS = ['nestjs', 'nextjs', 'angular'];

async function build(name) {
  // File names change with their content, and old files must not be published.
  const output = fileURLToPath(new URL(`../packages/${name}/dist`, import.meta.url));
  await rm(output, { recursive: true, force: true });
  return new Promise((resolve, reject) => {
    const child = spawn(`npm run build -w @rohitsengar001/ocr-scanner-${name}`, {
      shell: true,
      stdio: 'inherit',
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Building ${name} failed.`));
    });
  });
}

await build('core');
await Promise.all(DEPENDANTS.map(build));
