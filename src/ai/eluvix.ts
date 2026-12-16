import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  CodebaseAnalysis,
  EluvixSubtask,
  EluvixTier,
  RoutingReceipt,
} from '../types.js';

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  '100.100.100.200',
  'fd00:ec2::254',
  'metadata.google.internal',
  'metadata.goog',
  '0.0.0.0',
]);

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export interface ValidatedEluvixUrl {
  url: string;
  isLoopback: boolean;
  isDesktopDaemon: boolean;
}

/**
 * Validates an Eluvix gateway URL, blocks SSRF/cloud-metadata targets, and rewrites
 * `localhost` to `127.0.0.1` so Next.js `server.mjs` never issues a 301 redirect
 * that drops `POST` bodies or `Authorization` headers.
 */
export function normalizeAndValidateEluvixUrl(rawUrl: string): ValidatedEluvixUrl {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch (err: any) {
    throw new Error(`Invalid Eluvix URL "${rawUrl}": ${err?.message ?? String(err)}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported Eluvix URL protocol "${parsed.protocol}" (expected http: or https:)`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Eluvix URL must not contain embedded username or password credentials');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host)) {
    throw new Error(`Blocked unsafe metadata/wildcard host "${host}" for Eluvix URL`);
  }

  if (host === 'localhost') {
    parsed.hostname = '127.0.0.1';
  }

  const normalizedHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(normalizedHost);
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  const isDesktopDaemon = isLoopback && port === '3001';

  return {
    url: parsed.toString().replace(/\/$/, ''),
    isLoopback,
    isDesktopDaemon,
  };
}

export function resolveEluvixApiKey(explicitKey?: string, isDesktopDaemon = false): string {
  if (explicitKey && explicitKey.trim().length > 0) {
    return explicitKey.trim();
  }
  const envKey = process.env.ELUVIX_API_KEY?.trim();
  if (envKey) return envKey;

  if (isDesktopDaemon) {
    const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    const desktopTokenPath = path.join(configHome, 'eluvix', 'desktop-token');
    try {
      if (fs.existsSync(desktopTokenPath)) {
        const tok = fs.readFileSync(desktopTokenPath, 'utf8').trim();
        if (tok) return tok;
      }
    } catch {
      // Ignore unreadable token
    }
  }
  return '';
}

export function getIncomingEluvixHops(): number {
  const raw = Number(process.env.ELUVIX_HOPS ?? '0');
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 0;
}

/**
 * Selects the optimal Eluvix Switchyard virtual tier for a spec-generation subtask
 * based on subtask requirements and codebase complexity/erosion.
 */
export function selectTierForSubtask(
  subtask: EluvixSubtask,
  analysis: CodebaseAnalysis,
  overrideTier: EluvixTier = 'auto'
): EluvixTier {
  if (overrideTier && overrideTier !== 'auto') {
    return overrideTier;
  }

  const languageCount = Object.keys(analysis.languages).length;
  const highComplexity =
    analysis.erosion.totalFiles > 40 ||
    languageCount > 4 ||
    analysis.erosion.erosionScore > 0.65;

  switch (subtask) {
    case 'module-digest':
      return 'eluvix/fast-local';
    case 'worked-examples':
      return 'eluvix/code-specialist';
    case 'architecture-spec':
      return highComplexity ? 'eluvix/frontier-verified' : 'eluvix/heavy-reasoning';
    case 'constitution':
      return 'eluvix/heavy-reasoning';
  }
}

export interface ExplainRouteOutcome {
  chosenUpstreamId: string;
  resolvedModel: string;
  isLocal: boolean;
  complexityLabel?: string;
  egressPolicy?: string;
}

export interface PrivacyScrubOutcome {
  safeForCloud: boolean;
  injectionDetected: boolean;
  scrubbedText: string;
  piiTypes: string[];
}

export interface RouteChatOutcome {
  content: string;
  upstreamId: string;
  model: string;
  ettcMs?: number;
  kvRadixHitRatio?: number;
  neuralGuard?: string;
}

export interface EluvixClientOptions {
  baseUrl?: string;
  apiKey?: string;
  fetchImpl?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export class EluvixClient {
  readonly baseUrl: string;
  readonly isLoopback: boolean;
  readonly isDesktopDaemon: boolean;
  private readonly apiKey: string;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  constructor(options: EluvixClientOptions = {}) {
    const rawUrl = options.baseUrl || process.env.ELUVIX_BASE_URL || 'http://127.0.0.1:3588';
    const validated = normalizeAndValidateEluvixUrl(rawUrl);
    this.baseUrl = validated.url;
    this.isLoopback = validated.isLoopback;
    this.isDesktopDaemon = validated.isDesktopDaemon;
    this.apiKey = resolveEluvixApiKey(options.apiKey, this.isDesktopDaemon);
    this.fetchFn = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  private assertCanSendAuthHeader(): void {
    if (this.apiKey && this.baseUrl.startsWith('http://') && !this.isLoopback) {
      throw new Error(
        `Refusing to send Bearer token over plaintext HTTP to non-loopback host (${this.baseUrl}). Use HTTPS.`
      );
    }
  }

  private assertHopsAllowed(): number {
    const hops = getIncomingEluvixHops();
    if (hops >= 2) {
      throw new Error(
        `Eluvix recursion firewall blocked dispatch (ELUVIX_HOPS=${hops} >= 2).`
      );
    }
    return hops;
  }

  private buildHeaders(includeJson = true): Record<string, string> {
    this.assertCanSendAuthHeader();
    const hops = this.assertHopsAllowed();
    const headers: Record<string, string> = {
      'x-eluvix-hops': String(hops + 1),
    };
    if (includeJson) {
      headers['content-type'] = 'application/json';
    }
    if (this.apiKey) {
      headers['authorization'] = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  private mcpEndpoint(): string {
    return this.isDesktopDaemon ? `${this.baseUrl}/v1/mcp` : `${this.baseUrl}/api/v1/mcp`;
  }

  private chatEndpoint(): string {
    return this.isDesktopDaemon
      ? `${this.baseUrl}/v1/chat/completions`
      : `${this.baseUrl}/api/v1/chat/completions`;
  }

  private routeExplainEndpoint(): string {
    return this.isDesktopDaemon
      ? `${this.baseUrl}/v1/route-explain`
      : `${this.baseUrl}/api/v1/route-explain`;
  }

  async probeHealth(): Promise<{ reachable: boolean; status?: number; error?: string }> {
    const healthUrl = this.isDesktopDaemon
      ? `${this.baseUrl}/v1/models`
      : `${this.baseUrl}/api/health`;
    try {
      const res = await this.fetchFn(healthUrl, {
        method: 'GET',
        headers: this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {},
        signal: AbortSignal.timeout(Math.min(this.timeoutMs, 4_000)),
      });
      return { reachable: res.ok || res.status === 401, status: res.status };
    } catch (err: any) {
      return { reachable: false, error: err?.message ?? String(err) };
    }
  }

  async callMcpTool<T = Record<string, unknown>>(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<T> {
    const res = await this.fetchFn(this.mcpEndpoint(), {
      method: 'POST',
      headers: this.buildHeaders(true),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `${toolName}-${Date.now()}`,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: args,
        },
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Eluvix MCP "${toolName}" HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      error?: { message?: string };
      result?: {
        isError?: boolean;
        structuredContent?: T;
        content?: Array<{ type: string; text?: string }>;
      };
    };

    if (json.error) {
      throw new Error(`Eluvix MCP "${toolName}" error: ${json.error.message ?? 'unknown'}`);
    }
    if (json.result?.structuredContent) {
      return json.result.structuredContent;
    }
    const textBlock = json.result?.content?.find((c) => typeof c.text === 'string')?.text;
    if (textBlock) {
      try {
        return JSON.parse(textBlock) as T;
      } catch {
        return { text: textBlock } as unknown as T;
      }
    }
    return {} as T;
  }

  /**
   * Performs a $0.00 deterministic Switchyard dry-run to inspect which upstream,
   * cost tier, and egress policy Eluvix selects for a prompt before dispatching inference.
   */
  async explainRoute(prompt: string, model: EluvixTier = 'auto'): Promise<ExplainRouteOutcome> {
    try {
      const mcpRes = await this.callMcpTool<Record<string, unknown>>('eluvix_explain_route', {
        prompt,
        model,
      });
      if (mcpRes && (mcpRes.chosenUpstreamId || mcpRes.upstreamId || mcpRes.chosenUpstream)) {
        const chosen = String(
          mcpRes.chosenUpstreamId ?? mcpRes.upstreamId ?? mcpRes.chosenUpstream ?? 'local'
        );
        return {
          chosenUpstreamId: chosen,
          resolvedModel: String(mcpRes.resolvedModel ?? mcpRes.model ?? model),
          isLocal:
            typeof mcpRes.isLocal === 'boolean'
              ? mcpRes.isLocal
              : Boolean(mcpRes.egressPolicy === 'local-only' || /local|ollama|vllm|llama/i.test(chosen)),
          complexityLabel:
            typeof mcpRes.complexityLabel === 'string' ? mcpRes.complexityLabel : undefined,
          egressPolicy: typeof mcpRes.egressPolicy === 'string' ? mcpRes.egressPolicy : undefined,
        };
      }
    } catch {
      // Fall back to REST /api/v1/route-explain
    }

    const res = await this.fetchFn(this.routeExplainEndpoint(), {
      method: 'POST',
      headers: this.buildHeaders(true),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Eluvix route-explain HTTP ${res.status}`);
    }

    const data = (await res.json()) as Record<string, any>;
    const chosen = String(
      data.chosenUpstreamId ?? data.chosenUpstream?.id ?? data.upstreamId ?? 'local'
    );
    return {
      chosenUpstreamId: chosen,
      resolvedModel: String(data.resolvedModel ?? data.model ?? model),
      isLocal:
        typeof data.isLocal === 'boolean'
          ? data.isLocal
          : Boolean(data.chosenUpstream?.isLocal ?? /local|ollama|vllm|llama/i.test(chosen)),
      complexityLabel:
        typeof data.complexity?.label === 'string'
          ? data.complexity.label
          : typeof data.complexityLabel === 'string'
            ? data.complexityLabel
            : undefined,
      egressPolicy: typeof data.egressPolicy === 'string' ? data.egressPolicy : undefined,
    };
  }

  /**
   * Runs Eluvix PrivacyGuard + PromptGuard DLP scrubbing before sending workspace
   * content to an external/cloud upstream.
   */
  async scrubForEgress(text: string): Promise<PrivacyScrubOutcome> {
    const res = await this.callMcpTool<Record<string, unknown>>('eluvix_privacy_scrub', {
      text,
      redaction_style: 'token',
      check_injection: true,
    });
    return {
      safeForCloud: Boolean(res.safe_for_cloud ?? true),
      injectionDetected: Boolean(res.injection_detected ?? false),
      scrubbedText: typeof res.scrubbed_text === 'string' ? res.scrubbed_text : text,
      piiTypes: Array.isArray(res.pii_types) ? res.pii_types.map(String) : [],
    };
  }

  async recallMemories(query: string, topK = 5): Promise<string[]> {
    try {
      const res = await this.callMcpTool<Record<string, unknown>>('eluvix_memory_query', {
        query,
        top_k: topK,
      });
      if (Array.isArray(res.memories)) {
        return res.memories
          .map((m: any) => (typeof m === 'string' ? m : String(m?.content ?? '')))
          .filter(Boolean);
      }
      if (typeof res.text === 'string' && res.text.trim()) {
        return [res.text.trim()];
      }
    } catch {
      // Optional memory recall
    }
    return [];
  }

  async storeMemory(content: string, level: 'L0' | 'L1' | 'L2' = 'L1'): Promise<boolean> {
    try {
      await this.callMcpTool('eluvix_memory_store', { content, level });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Executes a chat completion through Eluvix Switchyard, pinning the shared repository
   * prefix in the leading `system` message for `PrefixRadixTree` KV-cache hits.
   */
  async routeChat(input: {
    model: EluvixTier;
    system: string;
    prompt: string;
    temperature?: number;
    maxTokens?: number;
    reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  }): Promise<RouteChatOutcome> {
    const payload: Record<string, unknown> = {
      model: input.model,
      messages: [
        { role: 'system', content: input.system },
        { role: 'user', content: input.prompt },
      ],
      temperature: input.temperature ?? 0.2,
      max_tokens: input.maxTokens ?? 4096,
    };
    if (input.reasoningEffort) {
      payload.reasoning_effort = input.reasoningEffort;
    }

    const res = await this.fetchFn(this.chatEndpoint(), {
      method: 'POST',
      headers: this.buildHeaders(true),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Eluvix chat completions HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content ?? '';
    const rawEtt = res.headers.get('x-eluvix-ettc-ms');
    const rawKv = res.headers.get('x-eluvix-kv-radix-hit-ratio');

    return {
      content,
      upstreamId: res.headers.get('x-eluvix-upstream') || 'eluvix',
      model: res.headers.get('x-eluvix-model') || json.model || input.model,
      ettcMs: rawEtt !== null ? Number(rawEtt) : undefined,
      kvRadixHitRatio: rawKv !== null ? Number(rawKv) : undefined,
      neuralGuard: res.headers.get('x-eluvix-neural-guard') || undefined,
    };
  }
}

/**
 * Probes `127.0.0.1:3588` then `127.0.0.1:3001` (or explicit `preferredUrl`) and returns
 * the first reachable `EluvixClient`, or `null` if no Eluvix gateway is running.
 */
export async function discoverEluvixClient(options: {
  preferredUrl?: string;
  apiKey?: string;
  fetchImpl?: typeof globalThis.fetch;
} = {}): Promise<EluvixClient | null> {
  const candidates = options.preferredUrl
    ? [options.preferredUrl]
    : [
        process.env.ELUVIX_BASE_URL,
        'http://127.0.0.1:3588',
        'http://127.0.0.1:3001',
      ].filter((u): u is string => Boolean(u));

  for (const url of candidates) {
    try {
      const client = new EluvixClient({
        baseUrl: url,
        apiKey: options.apiKey,
        fetchImpl: options.fetchImpl,
      });
      const probe = await client.probeHealth();
      if (probe.reachable) {
        return client;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function formatRoutingReceiptsTable(receipts: RoutingReceipt[]): string {
  if (receipts.length === 0) return 'No Eluvix routing receipts recorded.';
  const lines = [
    'Subtask            | Requested Tier           | Upstream        | Local | Scrub | KV Hit',
    '-------------------+--------------------------+-----------------+-------+-------+-------',
  ];
  for (const r of receipts) {
    const sub = r.subtask.padEnd(18);
    const req = r.requestedModel.padEnd(24);
    const up = r.chosenUpstreamId.slice(0, 15).padEnd(15);
    const loc = (r.isLocal ? 'yes' : 'no').padEnd(5);
    const scr = (r.injectionBlocked ? 'BLOCK' : r.scrubbedForCloud ? 'yes' : 'no').padEnd(5);
    const kv =
      typeof r.kvRadixHitRatio === 'number'
        ? `${Math.round(r.kvRadixHitRatio * 100)}%`
        : r.dryRunOnly
          ? 'dry'
          : '-';
    lines.push(`${sub} | ${req} | ${up} | ${loc} | ${scr} | ${kv}`);
  }
  return lines.join('\n');
}
