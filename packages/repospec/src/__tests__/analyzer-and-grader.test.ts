import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeCodebase } from '../analyzer/codebase.js';
import { gradeSpecDocument } from '../analyzer/spec-grader.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Codebase Analyzer, Erosion Metrics & Vigil Spec Grader', () => {
  it('extracts multi-language inventory, mined tests, stable KV prefix, and distinguishes clean vs bloated codebases', async () => {
    const cleanDir = makeTempDir('repospec-clean-');
    fs.writeFileSync(
      path.join(cleanDir, 'package.json'),
      JSON.stringify({
        name: 'sample-svc',
        description: 'Sample modular service',
        bin: { 'sample-svc': './dist/cli.js' },
      }),
      'utf8'
    );
    fs.mkdirSync(path.join(cleanDir, 'src'), { recursive: true });

    const modularCode = Array.from({ length: 10 }, (_, idx) =>
      [
        `export function helper${idx}(input: string): string {`,
        `  if (!input) throw new Error('empty');`,
        `  return input.trim() + '_${idx}';`,
        `}`,
      ].join('\n')
    ).join('\n\n');

    fs.writeFileSync(
      path.join(cleanDir, 'src', 'index.ts'),
      `${modularCode}\n\napp.get('/api/health', () => ({ ok: true }));\nprogram.command('status');\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(cleanDir, 'src', 'worker.py'),
      `def run_job(payload):\n    if not payload:\n        return False\n    return True\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(cleanDir, 'src', 'index.test.ts'),
      `it('returns health status ok', () => {\n  expect(helper0('a')).toBe('a_0');\n});\n`,
      'utf8'
    );

    const cleanAnalysis = await analyzeCodebase(cleanDir);
    expect(cleanAnalysis.projectName).toBe('sample-svc');
    expect(cleanAnalysis.languages.TypeScript).toBe(1);
    expect(cleanAnalysis.languages.Python).toBe(1);
    expect(cleanAnalysis.cliCommands).toContain('status');
    expect(cleanAnalysis.httpRoutes).toContain('GET /api/health');
    expect(cleanAnalysis.minedExamples.length).toBe(1);
    expect(cleanAnalysis.sharedRepoContextPrefix.length).toBeGreaterThanOrEqual(512);
    expect(cleanAnalysis.erosion.erosionScore).toBeLessThan(0.35);

    // Now test a bloated 350-line god-function repo
    const bloatedDir = makeTempDir('repospec-bloated-');
    fs.mkdirSync(path.join(bloatedDir, 'src'), { recursive: true });
    const bodyLines = Array.from({ length: 340 }, (_, i) => `  acc += ${i};`).join('\n');
    fs.writeFileSync(
      path.join(bloatedDir, 'src', 'monolith.ts'),
      `export function smallHelper(): number { return 1; }\nexport function megaGodFunction(): number {\n  let acc = 0;\n${bodyLines}\n  return acc;\n}\n`,
      'utf8'
    );
    const bloatedAnalysis = await analyzeCodebase(bloatedDir);
    expect(bloatedAnalysis.erosion.maxFunctionLines).toBeGreaterThan(300);
    expect(bloatedAnalysis.erosion.erosionScore).toBeGreaterThan(0.65);
  });

  it('grades Vigil-ready specs as Grade A and penalizes vague specs with TBD/missing examples', () => {
    const greatSpec = `# Feature 001: Token Validator

## Overview
Validates signed API keys deterministically across CLI and HTTP boundaries so services never accept malformed or expired tokens. Every entrypoint enforces strict input checking, explicit error reporting, and zero partial state writes across concurrent requests.

## Functional Requirements
- **FR-001**: Accept valid \`elx_\` tokens and emit structured JSON identity metadata.
- **FR-002**: Reject malformed tokens with exit code 1 and clear diagnostics.

## Worked Input/Output Examples

### Example 1: Valid Token
**Input / Command:**
\`\`\`bash
validator check elx_valid_token
\`\`\`
**Expected Output:**
\`\`\`json
{"valid":true}
\`\`\`
Exit code: \`0\`.

### Example 2: Invalid Token
**Input / Command:**
\`\`\`bash
validator check bad
\`\`\`
**Expected Output:**
Exit code: \`1\` with error on \`stderr\`.

## Edge & Error Cases
- Empty strings, expired tokens, and missing arguments fail closed with exit code 1.

## Anti-Erosion & Module Boundaries
- Keep parser helpers under 80 lines and separate crypto verification from CLI formatting.
`;
    const greatReport = gradeSpecDocument(greatSpec, 'great.md');
    expect(greatReport.grade).toBe('A');
    expect(greatReport.overallScore).toBeGreaterThanOrEqual(90);
    expect(greatReport.slopCodeReady).toBe(true);
    expect(greatReport.workedExamplesCount).toBe(2);

    const vagueSpec = `# Rough Notes\n\nBuild an auth thing. TODO: figure out error codes [NEEDS CLARIFICATION].\n`;
    const vagueReport = gradeSpecDocument(vagueSpec, 'vague.md');
    expect(vagueReport.slopCodeReady).toBe(false);
    expect(vagueReport.overallScore).toBeLessThan(50);
    expect(vagueReport.ambiguityMarkers.length).toBeGreaterThanOrEqual(2);
  });
});
