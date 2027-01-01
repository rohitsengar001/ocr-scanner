// Packs every package as npm would and checks the result: manifest, module
// formats, type declarations and files that must never be published.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TARGETS = [
  { path: 'packages/core', attw: [] },
  { path: 'packages/nestjs', attw: [] },
  { path: 'packages/nextjs', attw: [] },
  // The Angular Package Format consists of ES modules only.
  { path: 'packages/angular/dist', attw: ['--profile', 'esm-only'] },
];
const FORBIDDEN = /(^|\/)(\.env|\.npmrc|test|node_modules)(\/|$)|\.(pem|key|traineddata)$/;
const REQUIRED = ['package.json', 'README.md', 'LICENSE'];

const run = (command) => execFileSync(command, { shell: true, encoding: 'utf8' });

const output = mkdtempSync(join(tmpdir(), 'ocr-scanner-pack-'));
let failed = false;
try {
  for (const { path, attw } of TARGETS) {
    const [result] = Object.values(
      JSON.parse(
        run(`npm pack "./${path}" --json --ignore-scripts --pack-destination "${output}"`),
      ),
    );
    const files = result.files.map((file) => file.path);
    const problems = [
      ...files.filter((file) => FORBIDDEN.test(file)).map((file) => `must not contain ${file}`),
      ...REQUIRED.filter((file) => !files.includes(file)).map((file) => `lacks ${file}`),
    ];
    const tarball = join(output, result.filename);
    for (const command of [
      `npx publint "${tarball}" --strict`,
      `npx attw "${tarball}" --no-emoji ${attw.join(' ')}`,
    ]) {
      try {
        run(command);
      } catch (error) {
        problems.push(`${command}\n${error.stdout}`);
      }
    }
    failed ||= problems.length > 0;
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${result.name}, ${files.length} files`);
    problems.forEach((problem) => console.log(`     ${problem}`));
  }
} finally {
  rmSync(output, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
