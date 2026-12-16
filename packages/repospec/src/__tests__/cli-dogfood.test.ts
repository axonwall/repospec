import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeCodebase } from '../analyzer/codebase.js';
import { gradeSpecDocument } from '../analyzer/spec-grader.js';
import {
  handleExtractCommand,
  handleInitCommand,
  handleLintCommand,
  handleModeCommand,
  handleVerifyCommand,
} from '../cli/handlers.js';
import { setTreePermissions } from '../utils/fs.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      setTreePermissions(dir, true);
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
});

describe('CLI End-to-End & RepoSpec Self-Hosting Dogfood', () => {
  it('runs init -> extract -> mode spec -> mode code -> verify -> lint end-to-end', async () => {
    const root = makeTempDir('repospec-e2e-');
    const appDir = path.join(root, 'demo-cli');
    fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, 'package.json'),
      JSON.stringify({ name: 'demo-cli', bin: { 'demo-cli': './dist/cli.js' } }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(appDir, 'src', 'cli.ts'),
      `export function main(arg: string): string {\n  if (!arg) throw new Error('missing');\n  return arg;\n}\n`,
      'utf8'
    );

    await handleInitCommand({
      cwd: appDir,
      strategy: 'submodule',
      speckit: true,
      agent: 'generic',
      eluvixUrl: 'http://127.0.0.1:3588',
      extract: true,
      provider: 'static',
      tier: 'auto',
      lock: true,
      hooks: true,
    });

    expect(await handleVerifyCommand({ cwd: appDir })).toBe(0);

    await handleModeCommand('spec', { cwd: appDir, feature: '002-new-endpoint' });
    expect(await handleVerifyCommand({ cwd: appDir })).toBe(1);

    await handleExtractCommand({
      cwd: appDir,
      source: '.',
      provider: 'static',
      tier: 'auto',
      scrub: true,
      memory: false,
      dryRun: false,
      lock: true,
    });
    expect(await handleVerifyCommand({ cwd: appDir })).toBe(0);

    const lintExit = await handleLintCommand(['SPEC.md'], {
      cwd: appDir,
      checkErosion: 'src',
      maxErosion: 0.55,
      strict: true,
    });
    expect(lintExit).toBe(0);
  });

  it('self-hosts RepoSpec SPEC.md at Grade A (slopCodeReady) with low src/ erosion', async () => {
    const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..', '..');
    const specContent = fs.readFileSync(path.join(repoRoot, 'SPEC.md'), 'utf8');
    const report = gradeSpecDocument(specContent, 'SPEC.md');

    expect(report.grade).toBe('A');
    expect(report.slopCodeReady).toBe(true);
    expect(report.workedExamplesCount).toBeGreaterThanOrEqual(3);
    expect(report.ambiguityMarkers).toEqual([]);

    const analysis = await analyzeCodebase(path.join(repoRoot, 'packages', 'repospec', 'src'));
    expect(analysis.erosion.erosionScore).toBeLessThan(0.55);
  });
});
