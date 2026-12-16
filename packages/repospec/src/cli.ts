#!/usr/bin/env node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Command } from 'commander';
import type { EluvixTier, MountStrategy, SynthesisProvider } from './types.js';
import {
  handleDoctorCommand,
  handleExtractCommand,
  handleInitCommand,
  handleLintCommand,
  handleModeCommand,
  handleVerifyCommand,
} from './cli/handlers.js';

function registerInitCommand(program: Command): void {
  program
    .command('init')
    .description('Create and mount an isolated spec repository with Spec Kit links and tamper locking')
    .option('--strategy <strategy>', 'Mount strategy: submodule or meta', 'submodule')
    .option('--spec-repo <urlOrPath>', 'Spec repository URL or local path')
    .option('--spec-path <dir>', 'Local path for the mounted spec repository')
    .option('--code-path <dir>', 'Local path for the code repository (meta strategy)')
    .option('--no-speckit', 'Disable Spec Kit (.specify) symlink scaffolding')
    .option('--run-specify', 'Invoke external specify CLI if installed')
    .option('--agent <agent>', 'Spec Kit agent integration key', 'generic')
    .option('--hooks', 'Install Git pre-commit verification hook')
    .option('--ci', 'Generate .github/workflows/repospec-verify.yml')
    .option('--claude', 'Also write guardrail block to CLAUDE.md')
    .option('--eluvix-url <url>', 'Eluvix gateway URL', 'http://127.0.0.1:3588')
    .option('--extract', 'Analyze existing codebase and synthesize initial specs during init')
    .option('--provider <provider>', 'Synthesis provider: auto|eluvix|openai|anthropic|gemini|static', 'auto')
    .option('--tier <tier>', 'Eluvix Switchyard tier override', 'auto')
    .option('--no-lock', 'Leave specs unlocked in Spec Mode after init')
    .option('--json', 'Emit JSON output')
    .action(async (opts) => {
      await handleInitCommand({
        strategy: opts.strategy as MountStrategy,
        specRepo: opts.specRepo,
        specPath: opts.specPath,
        codePath: opts.codePath,
        speckit: Boolean(opts.speckit),
        runSpecify: Boolean(opts.runSpecify),
        agent: String(opts.agent),
        hooks: Boolean(opts.hooks),
        ci: Boolean(opts.ci),
        claude: Boolean(opts.claude),
        eluvixUrl: String(opts.eluvixUrl),
        extract: Boolean(opts.extract),
        provider: opts.provider as SynthesisProvider,
        tier: opts.tier as EluvixTier,
        lock: Boolean(opts.lock),
        json: Boolean(opts.json),
      });
    });
}

function registerExtractCommand(program: Command): void {
  program
    .command('extract')
    .alias('bootstrap')
    .description('Analyze an existing codebase and synthesize Vigil-grade specs via Eluvix or static fallback')
    .option('--source <dir>', 'Source directory to analyze', '.')
    .option('--out <specDir>', 'Output specification repository directory')
    .option('--provider <provider>', 'Synthesis provider: auto|eluvix|openai|anthropic|gemini|static', 'auto')
    .option('--tier <tier>', 'Eluvix tier override', 'auto')
    .option('--eluvix-url <url>', 'Eluvix gateway URL')
    .option('--base-url <url>', 'OpenAI-compatible endpoint URL (Ollama, vLLM, LM Studio, etc.)')
    .option('--model <model>', 'Model name override for direct/OpenAI-compatible providers')
    .option('--api-key <key>', 'API key override for direct/OpenAI-compatible providers')
    .option('--no-scrub', 'Disable PrivacyGuard scrubbing before cloud egress')
    .option('--memory', 'Query and store T5-gated Eluvix sovereign memories', false)
    .option('--dry-run', 'Perform $0.00 Eluvix route explanation without calling LLMs', false)
    .option('--lock', 'Lock and commit extracted specs when workspace is initialized', false)
    .option('--json', 'Emit JSON output')
    .action(async (opts) => {
      await handleExtractCommand({
        source: String(opts.source),
        out: opts.out,
        provider: opts.provider as SynthesisProvider,
        tier: opts.tier as EluvixTier,
        eluvixUrl: opts.eluvixUrl,
        baseUrl: opts.baseUrl,
        model: opts.model,
        apiKey: opts.apiKey,
        scrub: Boolean(opts.scrub),
        memory: Boolean(opts.memory),
        dryRun: Boolean(opts.dryRun),
        lock: Boolean(opts.lock),
        json: Boolean(opts.json),
      });
    });
}

function registerLifecycleCommands(program: Command): void {
  program
    .command('mode <mode>')
    .description('Switch between "spec" (unlocked for Spec Kit editing) and "code" (read-only locked)')
    .option('--branch <name>', 'Create or checkout branch in spec repo (spec mode)')
    .option('--feature <slug>', 'Scaffold specs/<slug>/spec.md for Spec Kit (spec mode)')
    .option('--commit', 'Commit pending spec edits before locking (code mode)')
    .option('-m, --message <msg>', 'Commit message when locking spec edits')
    .option('--json', 'Emit JSON output')
    .action(async (mode: string, opts) => {
      await handleModeCommand(mode, opts);
    });

  program
    .command('lock')
    .description('Seal spec repository for Code Mode (alias for "repospec mode code")')
    .option('--commit', 'Commit pending spec edits before locking')
    .option('-m, --message <msg>', 'Commit message when committing spec edits')
    .option('--json', 'Emit JSON output')
    .action(async (opts) => {
      await handleModeCommand('code', opts);
    });

  program
    .command('unlock')
    .description('Unlock spec repository for Spec Mode (alias for "repospec mode spec")')
    .option('--branch <name>', 'Create or checkout branch in spec repo')
    .option('--feature <slug>', 'Scaffold specs/<slug>/spec.md for Spec Kit')
    .option('--json', 'Emit JSON output')
    .action(async (opts) => {
      await handleModeCommand('spec', opts);
    });
}

function registerQualityCommands(program: Command): void {
  program
    .command('verify')
    .description('Verify spec hashes, Git commit pin, clean tree, and Spec Kit symlink integrity')
    .option('--allow-spec-mode', 'Allow verification to pass while unlocked in spec mode')
    .option('--json', 'Emit JSON output')
    .action(async (opts) => {
      const code = await handleVerifyCommand(opts);
      if (code !== 0) process.exitCode = code;
    });

  program
    .command('lint')
    .alias('score')
    .description('Grade spec readiness (Vigil SOC / SlopCodeBench criteria) and optional codebase erosion')
    .argument('[paths...]', 'Specification Markdown files to grade', [])
    .option('--check-erosion [codeDir]', 'Also measure SlopCodeBench-style codebase erosion')
    .option('--max-erosion <num>', 'Maximum allowed codebase erosion score (0..1)', '0.55')
    .option('--strict', 'Exit non-zero unless specs are slopCodeReady and erosion is within limit')
    .option('--json', 'Emit JSON output')
    .action(async (paths: string[], opts) => {
      const code = await handleLintCommand(paths, {
        checkErosion: opts.checkErosion,
        maxErosion: Number(opts.maxErosion),
        strict: Boolean(opts.strict),
        json: Boolean(opts.json),
      });
      if (code !== 0) process.exitCode = code;
    });

  program
    .command('doctor')
    .description('Check git, meta, specify CLI, Eluvix Switchyard connectivity, and workspace lock health')
    .option('--eluvix-url <url>', 'Eluvix gateway URL')
    .option('--json', 'Emit JSON output')
    .action(async (opts) => {
      await handleDoctorCommand(opts);
    });
}

export function createProgram(): Command {
  const program = new Command();
  program
    .name('repospec')
    .description(
      'Tamper-proof spec repository isolation (submodule or gitkb/meta), brownfield code-to-spec synthesis via Eluvix, and Spec Kit integration'
    )
    .version('0.1.0');

  registerInitCommand(program);
  registerExtractCommand(program);
  registerLifecycleCommands(program);
  registerQualityCommands(program);
  return program;
}

export async function runCli(argv: string[] = process.argv): Promise<void> {
  const program = createProgram();
  await program.parseAsync(argv);
}

function isExecutedDirectly(): boolean {
  if (!process.argv[1]) return false;
  try {
    const resolvedArgv = fs.realpathSync(process.argv[1]);
    return import.meta.url === pathToFileURL(resolvedArgv).href;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  runCli().catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${msg}`);
    process.exitCode = 1;
  });
}
