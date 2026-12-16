export type MountStrategy = 'submodule' | 'meta';
export type WorkflowMode = 'code' | 'spec';

export type EluvixTier =
  | 'auto'
  | 'eluvix/fast-local'
  | 'eluvix/code-specialist'
  | 'eluvix/heavy-reasoning'
  | 'eluvix/frontier-verified';

export type EluvixSubtask =
  | 'module-digest'
  | 'worked-examples'
  | 'architecture-spec'
  | 'constitution';

export type SynthesisProvider =
  | 'auto'
  | 'eluvix'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'static';

export interface RepospecConfig {
  version: 1;
  projectName: string;
  strategy: MountStrategy;
  specRepoPath: string;
  specRemoteUrl?: string;
  codeRepoPath: string;
  speckit: {
    enabled: boolean;
    specsLink: string;
    constitutionLink: string;
    rootSpecLink: string;
    agentIntegration: string;
  };
  lock: {
    readOnlyInCodeMode: boolean;
    manifestFile: string;
  };
  eluvix: {
    enabled: boolean;
    baseUrl: string;
    defaultTier: EluvixTier;
    scrubBeforeCloud: boolean;
    useMemory: boolean;
  };
}

export interface SpecFileEntry {
  sha256: string;
  bytes: number;
}

export interface SpecManifest {
  version: 1;
  generatedAt: string;
  mode: WorkflowMode;
  specCommitSha: string | null;
  files: Record<string, SpecFileEntry>;
  symlinks: Record<string, string>;
}

export interface ModuleSlice {
  name: string;
  directory: string;
  files: string[];
  totalLines: number;
  exports: string[];
  cliCommands: string[];
  httpRoutes: string[];
}

export interface MinedTestExample {
  testFile: string;
  title: string;
  snippet: string;
  kind: 'cli' | 'http' | 'unit';
}

export interface FunctionMetric {
  file: string;
  name: string;
  lines: number;
  startLine: number;
}

export interface ErosionMetrics {
  totalFiles: number;
  totalLines: number;
  totalFunctions: number;
  maxFunctionLines: number;
  p95FunctionLines: number;
  topHotspotFiles: Array<{ file: string; maxFunctionLines: number; totalLines: number }>;
  largestFunctions: FunctionMetric[];
  erosionScore: number;
}

export interface CodebaseAnalysis {
  rootDir: string;
  projectName: string;
  description: string;
  languages: Record<string, number>;
  manifests: string[];
  entryPoints: string[];
  cliBinaries: string[];
  cliCommands: string[];
  httpRoutes: string[];
  exportedSymbols: string[];
  modules: ModuleSlice[];
  minedExamples: MinedTestExample[];
  erosion: ErosionMetrics;
  sharedRepoContextPrefix: string;
}

export interface SpecQualityReport {
  filePath?: string;
  wordCount: number;
  sectionCount: number;
  workedExamplesCount: number;
  hasEdgeCases: boolean;
  hasModuleBoundaries: boolean;
  ambiguityMarkers: string[];
  overallScore: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  slopCodeReady: boolean;
  recommendations: string[];
}

export interface RoutingReceipt {
  subtask: EluvixSubtask;
  requestedModel: EluvixTier;
  chosenUpstreamId: string;
  resolvedModel: string;
  isLocal: boolean;
  complexityLabel?: string;
  egressPolicy?: string;
  scrubbedForCloud: boolean;
  injectionBlocked: boolean;
  ettcMs?: number;
  kvRadixHitRatio?: number;
  neuralGuard?: string;
  usedFallback?: boolean;
  dryRunOnly?: boolean;
}

export type VerificationIssueKind =
  | 'unlocked_mode'
  | 'dirty_spec_repo'
  | 'commit_mismatch'
  | 'hash_mismatch'
  | 'missing_file'
  | 'unexpected_file'
  | 'symlink_tampered'
  | 'missing_manifest';

export interface VerificationIssue {
  kind: VerificationIssueKind;
  path?: string;
  message: string;
}

export interface VerificationResult {
  ok: boolean;
  mode: WorkflowMode | 'unknown';
  specRepoPath: string;
  specCommitSha: string | null;
  checkedFiles: number;
  checkedSymlinks: number;
  issues: VerificationIssue[];
}

export interface SynthesisResult {
  providerUsed: SynthesisProvider;
  specMd: string;
  constitutionMd: string;
  featureSpecMd: string;
  receipts: RoutingReceipt[];
  grades: {
    spec: SpecQualityReport;
    constitution: SpecQualityReport;
    featureSpec: SpecQualityReport;
  };
  warnings: string[];
}
