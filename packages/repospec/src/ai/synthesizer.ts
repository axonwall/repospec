import type {
  CodebaseAnalysis,
  EluvixSubtask,
  EluvixTier,
  RoutingReceipt,
  SynthesisProvider,
  SynthesisResult,
} from '../types.js';
import { gradeSpecDocument } from '../analyzer/spec-grader.js';
import {
  discoverEluvixClient,
  EluvixClient,
  selectTierForSubtask,
} from './eluvix.js';

function formatWorkedExamplesFromAnalysis(analysis: CodebaseAnalysis): string {
  const examples: string[] = [];
  const primaryBin = analysis.cliBinaries[0] || analysis.projectName || 'app';

  if (analysis.cliCommands.length > 0) {
    const cmd = analysis.cliCommands[0];
    examples.push(`### Example 1: Primary CLI Invocation (\`${primaryBin} ${cmd}\`)
**Input / Command:**
\`\`\`bash
${primaryBin} ${cmd} --help
\`\`\`
**Expected Output:**
\`\`\`text
Usage: ${primaryBin} ${cmd} [options]
\`\`\`
Exit code: \`0\`.`);
  } else if (analysis.httpRoutes.length > 0) {
    const route = analysis.httpRoutes[0];
    const [method, routePath] = route.split(' ');
    examples.push(`### Example 1: Primary API Endpoint (\`${route}\`)
**Input / Request:**
\`\`\`bash
curl -sS -X ${method} http://127.0.0.1:3000${routePath}
\`\`\`
**Expected Output:**
\`\`\`json
{"ok":true}
\`\`\`
HTTP status \`200\`.`);
  } else {
    const firstExport = analysis.exportedSymbols[0]?.split(':')[1] || 'main';
    examples.push(`### Example 1: Primary Entrypoint Execution (\`${firstExport}\`)
**Input / Command:**
\`\`\`bash
# Run the primary entrypoint (${analysis.entryPoints[0] || 'src/index'})
node -e "console.log('ok')"
\`\`\`
**Expected Output:**
\`\`\`text
ok
\`\`\`
Exit code: \`0\`.`);
  }

  if (analysis.minedExamples.length > 0) {
    const mined = analysis.minedExamples[0];
    examples.push(`### Example 2: Verified Behavior Mined from \`${mined.testFile}\`
**Input / Command:**
\`\`\`text
# Behavior under test: ${mined.title}
${mined.snippet.slice(0, 260)}
\`\`\`
**Expected Output:**
Assertion succeeds with exit code \`0\`, while malformed or missing inputs fail cleanly with exit code \`1\` (non-zero).`);
  } else {
    examples.push(`### Example 2: Invalid Input Rejection
**Input / Command:**
\`\`\`bash
${primaryBin} --invalid-flag-or-missing-arg
\`\`\`
**Expected Output:**
Exit code: \`1\` (non-zero) with an explicit validation error printed to \`stderr\`.`);
  }

  return examples.join('\n\n');
}

export function synthesizeStaticSpecMd(analysis: CodebaseAnalysis): string {
  const langs = Object.entries(analysis.languages)
    .map(([l, c]) => `${l} (${c} files)`)
    .join(', ');
  const moduleBullets = analysis.modules
    .slice(0, 10)
    .map(
      (m) =>
        `- **\`${m.directory}\`** (${m.files.length} files, ${m.totalLines} lines): exports ${
          m.exports.slice(0, 6).map((e) => `\`${e}\``).join(', ') || 'internal modules'
        }.`
    )
    .join('\n');

  return `# ${analysis.projectName} — System Specification

> **Governance:** Extracted by \`repospec\` from existing code (${analysis.erosion.totalFiles} source files, ${analysis.erosion.totalLines} lines).
> Governed in a tamper-isolated specification repository. In Code Mode, agents MUST NOT alter this file.

## 1. System Overview

${analysis.description || `\`${analysis.projectName}\` is a software system implemented across ${langs || 'multiple modules'}.`}

- **Detected Languages:** ${langs || 'Unknown'}
- **Manifests:** ${analysis.manifests.map((m) => `\`${m}\``).join(', ') || 'None'}
- **Entrypoints:** ${analysis.entryPoints.map((e) => `\`${e}\``).join(', ') || 'See module inventory'}
- **CLI Commands:** ${analysis.cliCommands.map((c) => `\`${c}\``).join(', ') || 'None detected'}
- **HTTP Routes:** ${analysis.httpRoutes.map((r) => `\`${r}\``).join(', ') || 'None detected'}

## 2. Module Inventory & Architecture

${moduleBullets || '- Root module files'}

## 3. Core Functional Contract

1. Public entrypoints and exported APIs MUST preserve deterministic behavior for documented inputs.
2. Configuration, file paths, and external inputs MUST be validated before executing side effects.
3. Subprocesses and external requests MUST enforce safe argument arrays and URL validation.

## 4. Worked Input/Output Examples

${formatWorkedExamplesFromAnalysis(analysis)}

## 5. Edge & Error Cases

- Missing configuration or invalid arguments MUST return non-zero exit status (\`1\`) with actionable diagnostics on \`stderr\`.
- Boundary conditions (empty directories, malformed payloads, read-only files) MUST fail closed without partial state corruption.

## 6. Anti-Erosion & Module Boundaries

- Current baseline metrics: \`maxFunctionLines=${analysis.erosion.maxFunctionLines}\`, \`p95FunctionLines=${analysis.erosion.p95FunctionLines}\`, \`erosionScore=${analysis.erosion.erosionScore}\`.
- Keep new functions focused (\`<= 80\` lines) and avoid concentrating logic into hotspot files${
    analysis.erosion.topHotspotFiles[0]
      ? ` (current largest: \`${analysis.erosion.topHotspotFiles[0].file}\` at ${analysis.erosion.topHotspotFiles[0].maxFunctionLines} lines)`
      : ''
  }.
`;
}

export function synthesizeStaticConstitutionMd(analysis: CodebaseAnalysis): string {
  return `# ${analysis.projectName} — Engineering & Spec Constitution

## 1. Immutable Specification Governance

1. All specifications (\`SPEC.md\`, \`specs/\`, \`constitution.md\`) live in an isolated specification repository.
2. In **Code Mode**, coding agents MUST treat specs as read-only truth and MUST NEVER edit spec files, unlink symlinks, or relax worked examples.
3. When requirements must evolve, switch to **Spec Mode** (\`repospec mode spec\`), author changes via Spec Kit (\`/speckit.specify\`, \`/speckit.clarify\`, \`/speckit.plan\`), and re-lock (\`repospec mode code\`).

## 2. Architectural & Anti-Erosion Rules

- **Baseline Codebase Health**: ${analysis.erosion.totalFiles} source files, ${analysis.erosion.totalFunctions} measured functions, \`erosionScore=${analysis.erosion.erosionScore}\`.
- Keep functions small and single-purpose (\`<= 80\` lines) to prevent erosion across sequential changes.
- Preserve clear module boundaries between core domain logic (${analysis.modules.slice(0, 3).map((m) => `\`${m.directory}\``).join(', ') || 'core'}) and CLI/HTTP transport layers.

## 3. Verification Standard (Vigil SOC / SlopCodeBench)

- Every feature spec MUST include at least two concrete **Worked Input/Output Examples** with exact commands and expected outputs.
- Agents MUST verify real entrypoints against worked examples before claiming completion.
`;
}

export function synthesizeStaticFeatureSpecMd(analysis: CodebaseAnalysis): string {
  return `# Feature 001: ${analysis.projectName} Extracted Baseline

## Overview

Baseline feature specification synthesized from existing implementation in \`${analysis.projectName}\`. It freezes current verified behavior so future changes proceed spec-first via Spec Kit.

## User Stories

- As a maintainer of \`${analysis.projectName}\`, I want existing entrypoints and invariants captured in a verifiable Spec Kit contract so AI agents implement new features without breaking existing behavior or tampering with requirements.

## Functional Requirements

- **FR-001**: Entrypoints (${analysis.entryPoints.slice(0, 4).map((e) => `\`${e}\``).join(', ') || 'primary binary'}) MUST preserve documented signatures and deterministic outputs.
- **FR-002**: Invalid inputs and boundary failures MUST fail cleanly with non-zero exit codes or structured error responses.
- **FR-003**: Public symbols (${analysis.exportedSymbols.slice(0, 6).map((s) => `\`${s.split(':')[1] || s}\``).join(', ') || 'module exports'}) MUST remain modular and documented.

## Worked Input/Output Examples

${formatWorkedExamplesFromAnalysis(analysis)}

## Edge & Error Cases

- Invalid flags, unreadable paths, or malformed inputs fail closed with non-zero exit code \`1\` and clear error output.

## Anti-Erosion & Module Boundaries

- Maintain modular separation across ${analysis.modules.slice(0, 4).map((m) => `\`${m.directory}\``).join(', ') || 'project modules'} with target max function length \`<= 80\` lines.
`;
}

export interface SynthesizeOptions {
  provider?: SynthesisProvider;
  tier?: EluvixTier;
  eluvixUrl?: string;
  eluvixApiKey?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  scrubBeforeCloud?: boolean;
  useMemory?: boolean;
  dryRun?: boolean;
  fetchImpl?: typeof globalThis.fetch;
}

function resolveOpenAiCompatibleConfig(options: SynthesizeOptions): {
  baseUrl: string;
  apiKey: string;
  model: string;
} | null {
  const explicitBase =
    options.baseUrl?.trim() ||
    process.env.OPENAI_BASE_URL?.trim() ||
    process.env.LLM_BASE_URL?.trim() ||
    process.env.VLLM_BASE_URL?.trim() ||
    (process.env.OLLAMA_HOST?.trim() ? `${process.env.OLLAMA_HOST.trim().replace(/\/$/, '')}/v1` : '');

  if (explicitBase) {
    return {
      baseUrl: explicitBase.replace(/\/$/, ''),
      apiKey: options.apiKey?.trim() || process.env.OPENAI_API_KEY?.trim() || '',
      model: options.model?.trim() || process.env.OPENAI_MODEL?.trim() || 'llama3.2',
    };
  }

  const keyPresets: Array<[string | undefined, string, string]> = [
    [options.apiKey || process.env.OPENAI_API_KEY, 'https://api.openai.com/v1', 'gpt-4o-mini'],
    [process.env.OPENROUTER_API_KEY, 'https://openrouter.ai/api/v1', 'anthropic/claude-3.5-sonnet'],
    [process.env.DEEPSEEK_API_KEY, 'https://api.deepseek.com/v1', 'deepseek-chat'],
    [process.env.GROQ_API_KEY, 'https://api.groq.com/openai/v1', 'llama-3.3-70b-versatile'],
    [process.env.MISTRAL_API_KEY, 'https://api.mistral.ai/v1', 'mistral-large-latest'],
  ];

  for (const [key, defaultBase, defaultModel] of keyPresets) {
    if (key && key.trim()) {
      return {
        baseUrl: defaultBase,
        apiKey: key.trim(),
        model: options.model?.trim() || process.env.OPENAI_MODEL?.trim() || defaultModel,
      };
    }
  }
  return null;
}

async function callDirectChatProvider(
  provider: 'openai' | 'anthropic' | 'gemini',
  system: string,
  prompt: string,
  fetchFn: typeof globalThis.fetch,
  options: SynthesizeOptions = {}
): Promise<string | null> {
  if (provider === 'openai') {
    const resolved = resolveOpenAiCompatibleConfig(options);
    if (!resolved) return null;
    const res = await fetchFn(`${resolved.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(resolved.apiKey ? { authorization: `Bearer ${resolved.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: resolved.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`OpenAI-compatible HTTP ${res.status}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content?.trim() || null;
  }

  if (provider === 'anthropic') {
    const apiKey = options.apiKey?.trim() || process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) return null;
    const model = options.model?.trim() || process.env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-sonnet-latest';
    const res = await fetchFn('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    return data.content?.find((c) => c.type === 'text')?.text?.trim() || null;
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) return null;
  const geminiModel = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  const res = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': geminiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
      }),
      signal: AbortSignal.timeout(25_000),
    }
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

async function runEluvixSubtask(
  client: EluvixClient,
  subtask: EluvixSubtask,
  analysis: CodebaseAnalysis,
  tierOverride: EluvixTier,
  rawPrompt: string,
  options: { scrubBeforeCloud: boolean; dryRun: boolean; memoryContext: string }
): Promise<{ text: string | null; receipt: RoutingReceipt }> {
  const requestedModel = selectTierForSubtask(subtask, analysis, tierOverride);
  const explain = await client.explainRoute(rawPrompt, requestedModel);

  let promptToSend = rawPrompt;
  let scrubbedForCloud = false;
  let injectionBlocked = false;
  let effectiveModel = requestedModel;

  if (!explain.isLocal && options.scrubBeforeCloud) {
    const scrub = await client.scrubForEgress(rawPrompt);
    scrubbedForCloud = true;
    if (scrub.injectionDetected) {
      injectionBlocked = true;
      // Fail-closed on cloud egress when injection is detected: downgrade to fast-local
      effectiveModel = 'eluvix/fast-local';
    } else {
      promptToSend = scrub.scrubbedText;
    }
  }

  if (options.dryRun) {
    return {
      text: null,
      receipt: {
        subtask,
        requestedModel,
        chosenUpstreamId: explain.chosenUpstreamId,
        resolvedModel: explain.resolvedModel,
        isLocal: explain.isLocal,
        complexityLabel: explain.complexityLabel,
        egressPolicy: explain.egressPolicy,
        scrubbedForCloud,
        injectionBlocked,
        dryRunOnly: true,
      },
    };
  }

  const systemMessage = [
    analysis.sharedRepoContextPrefix,
    options.memoryContext ? `\n[SOVEREIGN_MEMORY]\n${options.memoryContext}` : '',
    '\nProduce concise, Grade-A Vigil SOC Markdown with concrete Worked Input/Output Examples and zero TODO/TBD placeholders.',
  ].join('\n');

  const res = await client.routeChat({
    model: effectiveModel,
    system: systemMessage,
    prompt: promptToSend,
    temperature: 0.2,
    reasoningEffort: effectiveModel === 'eluvix/fast-local' ? 'none' : undefined,
  });

  return {
    text: res.content.trim() || null,
    receipt: {
      subtask,
      requestedModel: effectiveModel,
      chosenUpstreamId: res.upstreamId || explain.chosenUpstreamId,
      resolvedModel: res.model || explain.resolvedModel,
      isLocal: explain.isLocal,
      complexityLabel: explain.complexityLabel,
      egressPolicy: explain.egressPolicy,
      scrubbedForCloud,
      injectionBlocked,
      ettcMs: res.ettcMs,
      kvRadixHitRatio: res.kvRadixHitRatio,
      neuralGuard: res.neuralGuard,
    },
  };
}

/**
 * Synthesizes `SPEC.md`, `constitution.md`, and `specs/001-baseline/spec.md` from a static
 * `CodebaseAnalysis`, routing through Eluvix Switchyard when available (with PrivacyGuard DLP
 * and KV-cache prefix pinning) or falling back cleanly to configured providers / offline static synthesis.
 */
export async function synthesizeSpecsFromCodebase(
  analysis: CodebaseAnalysis,
  options: SynthesizeOptions = {}
): Promise<SynthesisResult> {
  const provider = options.provider ?? 'auto';
  const tier = options.tier ?? 'auto';
  const scrubBeforeCloud = options.scrubBeforeCloud ?? true;
  const receipts: RoutingReceipt[] = [];
  const warnings: string[] = [];

  let specMd = synthesizeStaticSpecMd(analysis);
  let constitutionMd = synthesizeStaticConstitutionMd(analysis);
  let featureSpecMd = synthesizeStaticFeatureSpecMd(analysis);
  let providerUsed: SynthesisProvider = 'static';

  if (provider === 'auto' || provider === 'eluvix') {
    const client = await discoverEluvixClient({
      preferredUrl: options.eluvixUrl,
      apiKey: options.eluvixApiKey,
      fetchImpl: options.fetchImpl,
    });

    if (client) {
      try {
        let memoryContext = '';
        if (options.useMemory) {
          const memories = await client.recallMemories(
            `${analysis.projectName} specification architecture`,
            5
          );
          memoryContext = memories.join('\n');
        }

        const digestPrompt = `Summarize module boundaries for ${analysis.projectName}: ${analysis.modules
          .slice(0, 8)
          .map((m) => `${m.directory}(${m.files.length} files, exports:${m.exports.slice(0, 4).join(',')})`)
          .join('; ')}`;
        const digestRun = await runEluvixSubtask(
          client,
          'module-digest',
          analysis,
          tier,
          digestPrompt,
          { scrubBeforeCloud, dryRun: Boolean(options.dryRun), memoryContext }
        );
        receipts.push(digestRun.receipt);

        const examplesPrompt = `Generate 2+ concrete Worked Input/Output Examples (exact commands/requests and expected outputs/exit codes) for ${analysis.projectName}. Commands: ${analysis.cliCommands.join(', ')}; Routes: ${analysis.httpRoutes.join(', ')}; Mined tests: ${analysis.minedExamples.map((e) => e.title).join(', ')}.`;
        const examplesRun = await runEluvixSubtask(
          client,
          'worked-examples',
          analysis,
          tier,
          examplesPrompt,
          { scrubBeforeCloud, dryRun: Boolean(options.dryRun), memoryContext }
        );
        receipts.push(examplesRun.receipt);

        const archPrompt = `Synthesize a complete SPEC.md (150-1500 words, Vigil SOC standard, Worked Input/Output Examples, Edge & Error Cases, Anti-Erosion & Module Boundaries) for ${analysis.projectName}.\nModule Digest:\n${digestRun.text || ''}\nWorked Examples:\n${examplesRun.text || ''}`;
        const archRun = await runEluvixSubtask(
          client,
          'architecture-spec',
          analysis,
          tier,
          archPrompt,
          { scrubBeforeCloud, dryRun: Boolean(options.dryRun), memoryContext }
        );
        receipts.push(archRun.receipt);

        const constPrompt = `Synthesize an immutable specification constitution.md for ${analysis.projectName} incorporating anti-erosion threshold (maxFn<=80, baseline erosion=${analysis.erosion.erosionScore}).`;
        const constRun = await runEluvixSubtask(
          client,
          'constitution',
          analysis,
          tier,
          constPrompt,
          { scrubBeforeCloud, dryRun: Boolean(options.dryRun), memoryContext }
        );
        receipts.push(constRun.receipt);

        for (const r of receipts) {
          if (r.injectionBlocked) {
            warnings.push(
              `PromptGuard detected potential injection in ${r.subtask}; blocked cloud egress and downgraded to ${r.requestedModel}.`
            );
          }
        }

        if (!options.dryRun) {
          if (archRun.text && archRun.text.split(/\s+/).length >= 80) {
            specMd = archRun.text;
          }
          if (constRun.text && constRun.text.split(/\s+/).length >= 60) {
            constitutionMd = constRun.text;
          }
          if (examplesRun.text && examplesRun.text.includes('Example')) {
            featureSpecMd = `${synthesizeStaticFeatureSpecMd(analysis)}\n\n## Eluvix Worked Contract Addendum\n\n${examplesRun.text}\n`;
          }
          if (options.useMemory) {
            await client.storeMemory(
              `RepoSpec baseline for ${analysis.projectName}: erosionScore=${analysis.erosion.erosionScore}, modules=${analysis.modules.map((m) => m.directory).join(', ')}`,
              'L1'
            );
          }
        }
        providerUsed = 'eluvix';
      } catch (err: any) {
        if (provider === 'eluvix') {
          throw err;
        }
        warnings.push(
          `Eluvix synthesis fell back to static analyzer (${err?.message ?? String(err)}).`
        );
      }
    } else if (provider === 'eluvix') {
      throw new Error(
        `Eluvix gateway is not reachable at ${options.eluvixUrl || 'http://127.0.0.1:3588 or :3001'}.`
      );
    }
  }

  const directCandidates: Array<'openai' | 'anthropic' | 'gemini'> =
    provider === 'openai' || provider === 'anthropic' || provider === 'gemini'
      ? [provider]
      : provider === 'auto' && providerUsed === 'static' && !options.dryRun
        ? ['openai', 'anthropic', 'gemini']
        : [];

  if (directCandidates.length > 0 && !options.dryRun) {
    const fetchFn = options.fetchImpl ?? globalThis.fetch;
    for (const candidate of directCandidates) {
      try {
        const prompt = `Synthesize a complete SPEC.md (150-1500 words, Vigil SOC standard with Worked Input/Output Examples, Edge & Error Cases, Anti-Erosion & Module Boundaries, zero TBD/TODO) for ${analysis.projectName}.`;
        const text = await callDirectChatProvider(
          candidate,
          analysis.sharedRepoContextPrefix,
          prompt,
          fetchFn,
          options
        );
        if (text && text.split(/\s+/).length >= 80) {
          specMd = text;
          providerUsed = candidate;
          break;
        }
      } catch (err: any) {
        if (provider === candidate) {
          throw err;
        }
        warnings.push(
          `Direct provider "${candidate}" fell back to static analyzer (${err?.message ?? String(err)}).`
        );
      }
    }
  }

  return {
    providerUsed,
    specMd,
    constitutionMd,
    featureSpecMd,
    receipts,
    grades: {
      spec: gradeSpecDocument(specMd, 'SPEC.md'),
      constitution: gradeSpecDocument(constitutionMd, 'constitution.md'),
      featureSpec: gradeSpecDocument(featureSpecMd, 'specs/001-baseline/spec.md'),
    },
    warnings,
  };
}
