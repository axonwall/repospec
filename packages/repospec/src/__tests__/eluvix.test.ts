import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EluvixClient,
  normalizeAndValidateEluvixUrl,
  selectTierForSubtask,
} from '../ai/eluvix.js';
import { synthesizeSpecsFromCodebase } from '../ai/synthesizer.js';
import type { CodebaseAnalysis } from '../types.js';

const tempDirs: string[] = [];
const originalEnv = { ...process.env };

function makeSampleAnalysis(overrides?: Partial<CodebaseAnalysis>): CodebaseAnalysis {
  return {
    rootDir: '/tmp/sample',
    projectName: 'sample-app',
    description: 'Sample application for Eluvix tests',
    languages: { TypeScript: 4 },
    manifests: ['package.json'],
    entryPoints: ['src/cli.ts'],
    cliBinaries: ['sample-app'],
    cliCommands: ['run'],
    httpRoutes: ['GET /health'],
    exportedSymbols: ['src/index.ts:run'],
    modules: [
      {
        name: 'src',
        directory: 'src',
        files: ['src/cli.ts', 'src/index.ts'],
        totalLines: 120,
        exports: ['run'],
        cliCommands: ['run'],
        httpRoutes: ['GET /health'],
      },
    ],
    minedExamples: [],
    erosion: {
      totalFiles: 4,
      totalLines: 120,
      totalFunctions: 6,
      maxFunctionLines: 30,
      p95FunctionLines: 30,
      topHotspotFiles: [{ file: 'src/cli.ts', maxFunctionLines: 30, totalLines: 60 }],
      largestFunctions: [{ file: 'src/cli.ts', name: 'main', lines: 30, startLine: 1 }],
      erosionScore: 0.2,
    },
    sharedRepoContextPrefix:
      '[REPOSPEC_CONTEXT_HEADER v1]\nProject: sample-app\n' + 'x'.repeat(520),
    ...overrides,
  };
}

beforeEach(() => {
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'repospec-xdg-'));
  tempDirs.push(xdg);
  process.env.XDG_CONFIG_HOME = path.join(xdg, 'config');
  process.env.XDG_DATA_HOME = path.join(xdg, 'data');
  delete process.env.ELUVIX_HOPS;
  delete process.env.ELUVIX_API_KEY;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Eluvix Switchyard Integration & Security Guards', () => {
  it('rewrites localhost to 127.0.0.1 and blocks SSRF/metadata/plaintext-token hazards', async () => {
    const normalized = normalizeAndValidateEluvixUrl('http://localhost:3588/');
    expect(normalized.url).toBe('http://127.0.0.1:3588');
    expect(normalized.isLoopback).toBe(true);

    expect(() => normalizeAndValidateEluvixUrl('http://169.254.169.254/latest')).toThrow(
      /Blocked unsafe/
    );
    expect(() => normalizeAndValidateEluvixUrl('http://user:pass@127.0.0.1:3588')).toThrow(
      /credentials/
    );

    const remotePlaintext = new EluvixClient({
      baseUrl: 'http://192.168.1.50:3588',
      apiKey: 'elx_secret_key',
    });
    await expect(remotePlaintext.explainRoute('test', 'auto')).rejects.toThrow(
      /Refusing to send Bearer token over plaintext HTTP/
    );
  });

  it('enforces x-eluvix-hops >= 2 recursion firewall', async () => {
    process.env.ELUVIX_HOPS = '2';
    const client = new EluvixClient({ baseUrl: 'http://127.0.0.1:3588' });
    await expect(client.explainRoute('loop', 'auto')).rejects.toThrow(/recursion firewall/);
  });

  it('intelligently selects Switchyard tiers based on subtask and codebase complexity', () => {
    const small = makeSampleAnalysis();
    expect(selectTierForSubtask('module-digest', small)).toBe('eluvix/fast-local');
    expect(selectTierForSubtask('worked-examples', small)).toBe('eluvix/code-specialist');
    expect(selectTierForSubtask('architecture-spec', small)).toBe('eluvix/heavy-reasoning');

    const complex = makeSampleAnalysis({
      erosion: { ...small.erosion, totalFiles: 65, erosionScore: 0.72 },
    });
    expect(selectTierForSubtask('architecture-spec', complex)).toBe('eluvix/frontier-verified');
  });

  it('runs $0.00 explainRoute, PrivacyGuard scrub on cloud egress, PromptGuard injection downgrade, and telemetry capture', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/health')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith('/api/v1/mcp')) {
        const rpc = JSON.parse(String(init?.body ?? '{}'));
        const toolName = rpc?.params?.name;
        if (toolName === 'eluvix_explain_route') {
          const requestedModel = rpc.params.arguments.model;
          const isCloud = requestedModel === 'eluvix/heavy-reasoning';
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              result: {
                structuredContent: {
                  chosenUpstreamId: isCloud ? 'anthropic-cloud' : 'ollama-local',
                  resolvedModel: requestedModel,
                  isLocal: !isCloud,
                  egressPolicy: isCloud ? 'cloud-verified' : 'local-only',
                },
              },
            }),
            { status: 200 }
          );
        }
        if (toolName === 'eluvix_privacy_scrub') {
          const text = String(rpc.params.arguments.text ?? '');
          const isConst = text.includes('constitution.md');
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              result: {
                structuredContent: {
                  safe_for_cloud: !isConst,
                  injection_detected: isConst,
                  scrubbed_text: text.replace('sample-app', '[REDACTED_APP]'),
                  pii_types: [],
                },
              },
            }),
            { status: 200 }
          );
        }
      }
      if (url.endsWith('/api/v1/chat/completions')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.model === 'eluvix/fast-local') {
          expect(body.reasoning_effort).toBe('none');
        }
        const headers = new Headers({
          'x-eluvix-upstream': body.model === 'eluvix/heavy-reasoning' ? 'anthropic-cloud' : 'ollama-local',
          'x-eluvix-model': body.model,
          'x-eluvix-ettc-ms': '180',
          'x-eluvix-kv-radix-hit-ratio': '0.75',
          'x-eluvix-neural-guard': 'safe',
        });
        const sampleMarkdown =
          '# sample-app — System Specification\n\n' +
          '## Overview\n\nValidates inputs cleanly. '.repeat(25) +
          '\n\n## Worked Input/Output Examples\n\n### Example 1: CLI\n**Input:**\n```bash\nsample-app run\n```\n**Expected Output:**\n```text\nok\n```\nExit code: `0`.\n\n### Example 2: Error\n**Input:**\n```bash\nsample-app bad\n```\n**Expected Output:**\nExit code: `1`.\n\n## Edge & Error Cases\nInvalid flags fail closed.\n\n## Anti-Erosion & Module Boundaries\nMax 80 lines per function.\n';
        return new Response(
          JSON.stringify({
            model: body.model,
            choices: [{ message: { content: sampleMarkdown } }],
          }),
          { status: 200, headers }
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const result = await synthesizeSpecsFromCodebase(makeSampleAnalysis(), {
      provider: 'eluvix',
      eluvixUrl: 'http://localhost:3588',
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch,
    });

    expect(result.providerUsed).toBe('eluvix');
    expect(result.receipts).toHaveLength(4);

    // Module digest stayed $0.00 local without cloud scrub
    expect(result.receipts[0].requestedModel).toBe('eluvix/fast-local');
    expect(result.receipts[0].scrubbedForCloud).toBe(false);

    // Architecture spec hit cloud -> scrubbed via PrivacyGuard and captured KV hit ratio
    expect(result.receipts[2].scrubbedForCloud).toBe(true);
    expect(result.receipts[2].kvRadixHitRatio).toBe(0.75);

    // Constitution detected injection -> blocked cloud egress and downgraded to fast-local
    expect(result.receipts[3].injectionBlocked).toBe(true);
    expect(result.receipts[3].requestedModel).toBe('eluvix/fast-local');
    expect(result.warnings.some((w) => w.includes('PromptGuard'))).toBe(true);
  });

  it('falls back cleanly to static synthesis when Eluvix is unreachable and provider is auto', async () => {
    const offlineFetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });

    const result = await synthesizeSpecsFromCodebase(makeSampleAnalysis(), {
      provider: 'auto',
      eluvixUrl: 'http://127.0.0.1:3588',
      fetchImpl: offlineFetch as unknown as typeof globalThis.fetch,
    });

    expect(result.providerUsed).toBe('static');
    expect(result.grades.spec.grade).toBe('A');
    expect(result.grades.spec.slopCodeReady).toBe(true);
  });
});
