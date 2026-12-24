import { GoogleGenAI } from '@google/genai';
import type {
  EndpointSnapshot,
  ProviderId,
  ProviderTestResult,
  ReasoningProfile,
  TaskRouteId,
} from '../types.ts';
import {
  PROVIDER_CATALOG,
  ProviderVault,
  getProviderDefinition,
  isSafeProviderBaseUrl,
} from './providers.ts';
import { KnowledgeStore, newId } from './store.ts';

export interface RouteConfig {
  endpoint_id: TaskRouteId;
  label: string;
  model_name: string;
  thinking_level: 'minimal' | 'low' | 'medium' | 'high';
  capability_tier: number;
}

interface ProviderCircuitState {
  failures: number;
  open_until: number;
  reason: 'permanent_config' | 'hard_quota' | 'transient';
  last_error?: string;
}

interface RouteHealth {
  latencies_ms: number[];
  total_requests: number;
  failures: number;
  consecutive_failures: number;
  rate_limits: number;
  circuit_open_until: number;
  last_provider_model?: string;
}

export interface GroundedSource {
  url: string;
  title?: string;
}

export interface RouterResult {
  text: string;
  endpoint_id: string;
  provider_id: ProviderId;
  model_name: string;
  latency_ms: number;
  sources: GroundedSource[];
  fallback_used: boolean;
}

export interface RouterProgressEvent {
  endpoint_id: string;
  model?: string;
  status: 'attempt' | 'success' | 'fallback' | 'error';
  message: string;
  is_fallback?: boolean;
}

const ROUTES: RouteConfig[] = [
  {
    endpoint_id: 'research-scout',
    label: 'Research Scout (Grounded Web)',
    model_name: 'gemini-helium',
    thinking_level: 'low',
    capability_tier: 2,
  },
  {
    endpoint_id: 'strategy-architect',
    label: 'Strategy Architect',
    model_name: 'gemini-helium',
    thinking_level: 'medium',
    capability_tier: 4,
  },
  {
    endpoint_id: 'red-team-critic',
    label: 'Adversarial Red-Team Critic',
    model_name: 'gemini-helium',
    thinking_level: 'medium',
    capability_tier: 4,
  },
  {
    endpoint_id: 'master-arbitrator',
    label: 'Master Strategy Arbitrator',
    model_name: 'gemini-helium',
    thinking_level: 'low',
    capability_tier: 3,
  },
];

const PROFILE_TO_LEVEL: Record<ReasoningProfile, 'low' | 'medium' | 'high'> = {
  standard: 'low',
  deep: 'low',
  extended: 'medium',
  maximum: 'high',
};

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length));
  return sorted[idx];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractGeminiSources(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): GroundedSource[] {
  const seen = new Set<string>();
  const out: GroundedSource[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
              seen.add(ann.url);
              out.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return out;
}

function formatHttpError(
  status: number,
  rawBody: string,
  retryAfterHeader?: string | null
): string {
  let detail = rawBody.trim().slice(0, 320);
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: string | { message?: string };
      message?: string;
      detail?: string;
    };
    if (typeof parsed.error === 'string') detail = parsed.error;
    else if (typeof parsed.error?.message === 'string') detail = parsed.error.message;
    else if (typeof parsed.message === 'string') detail = parsed.message;
    else if (typeof parsed.detail === 'string') detail = parsed.detail;
  } catch {
    // Keep trimmed text
  }
  const suffix = retryAfterHeader ? ` [Retry-After: ${retryAfterHeader}]` : '';
  return `HTTP ${status}: ${detail.slice(0, 300)}${suffix}`;
}

function parseRetryAfterMs(message: string): number | null {
  const headerMatch = message.match(/\[Retry-After:\s*([^\]]+)\]/i);
  if (headerMatch) {
    const raw = headerMatch[1].trim();
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && numeric >= 0) {
      return Math.round(numeric * 1000);
    }
    const parsedDate = Date.parse(raw);
    if (Number.isFinite(parsedDate)) {
      return Math.max(0, parsedDate - Date.now());
    }
  }
  const textMatch = message.match(/try again in\s+([\d.]+)\s*(ms|s|sec|seconds|m|min|minutes)\b/i);
  if (textMatch) {
    const value = Number(textMatch[1]);
    const unit = textMatch[2].toLowerCase();
    if (Number.isFinite(value) && value >= 0) {
      if (unit === 'ms') return Math.round(value);
      if (unit.startsWith('m')) return Math.round(value * 60_000);
      return Math.round(value * 1000);
    }
  }
  return null;
}

function isModelNotFoundError(message: string): boolean {
  return (
    /\bHTTP\s+404\b/i.test(message) ||
    /model\b.*\b(does not exist|not found|not have access|unavailable|decommissioned|deprecated)/i.test(
      message
    ) ||
    /model_not_found/i.test(message)
  );
}

function isAuthError(message: string): boolean {
  return (
    /\bHTTP\s+40[13]\b/i.test(message) ||
    /invalid[_ ]api[_ ]key|incorrect api key|unauthorized|authentication failed|permission denied/i.test(
      message
    )
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export class IntelligenceRouter {
  private readonly store: KnowledgeStore;
  public readonly vault: ProviderVault;
  private readonly health: Map<string, RouteHealth>;
  private readonly providerCircuits: Map<string, ProviderCircuitState>;
  private readonly progressListeners: Map<string, (ev: RouterProgressEvent) => void>;
  private readonly circuitFailureThreshold = 3;
  private readonly circuitCooldownMs = 15_000;
  private readonly hardQuotaCooldownMs = 60_000;
  private readonly permanentConfigCooldownMs = 5 * 60_000;
  private cachedGeminiKey: string | null = null;
  private geminiClient: GoogleGenAI | null = null;

  constructor(store: KnowledgeStore, vault?: ProviderVault) {
    this.store = store;
    this.vault = vault ?? new ProviderVault();
    this.health = new Map();
    this.providerCircuits = new Map();
    this.progressListeners = new Map();

    for (const r of ROUTES) {
      this.health.set(r.endpoint_id, {
        latencies_ms: [],
        total_requests: 0,
        failures: 0,
        consecutive_failures: 0,
        rate_limits: 0,
        circuit_open_until: 0,
      });
    }

    // Hydrate historical stats from persisted attempt ledger so System Health survives restarts
    const historical = [...this.store.listAttempts(150)].reverse();
    for (const att of historical) {
      const h = this.health.get(att.endpoint_id);
      if (!h) continue;
      h.total_requests += 1;
      if (att.status.startsWith('success')) {
        h.latencies_ms.push(att.latency_ms);
        if (h.latencies_ms.length > 50) h.latencies_ms.shift();
        h.consecutive_failures = 0;
      } else {
        h.failures += 1;
        h.consecutive_failures += 1;
        if (att.status === 'rate_limited') h.rate_limits += 1;
      }
    }
  }

  isConfigured(): boolean {
    const hasGemini = Boolean(this.vault.resolveCredentials('gemini').api_key);
    if (hasGemini) return true;
    return this.vault
      .getPublicSnapshot()
      .providers.some((p) => p.enabled && p.has_key);
  }

  private getGeminiClient(apiKey: string): GoogleGenAI {
    if (!this.geminiClient || this.cachedGeminiKey !== apiKey) {
      this.cachedGeminiKey = apiKey;
      this.geminiClient = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    return this.geminiClient;
  }

  setProgressListener(
    projectId: string,
    listener: (ev: RouterProgressEvent) => void
  ): void {
    this.progressListeners.set(projectId, listener);
  }

  clearProgressListener(projectId: string): void {
    this.progressListeners.delete(projectId);
  }

  private emitProgress(projectId: string | undefined, ev: RouterProgressEvent): void {
    if (!projectId) return;
    const fn = this.progressListeners.get(projectId);
    if (!fn) return;
    try {
      fn(ev);
    } catch {
      // Never let UI listener errors break routing
    }
  }

  resetCircuit(endpointId: string): boolean {
    const h = this.health.get(endpointId);
    if (!h) return false;
    h.circuit_open_until = 0;
    h.consecutive_failures = 0;
    // Also clear any open provider-level circuits so manual reset gives a clean slate
    this.providerCircuits.clear();
    this.store.addAlert({
      severity: 'info',
      category: 'circuit_breaker',
      message: `Circuit breaker manually reset for route '${endpointId}' (and provider circuits cleared).`,
    });
    return true;
  }

  clearProviderCircuits(providerId?: ProviderId): void {
    if (!providerId) {
      this.providerCircuits.clear();
      for (const h of this.health.values()) {
        h.circuit_open_until = 0;
        h.consecutive_failures = 0;
      }
      return;
    }
    const prefix = `${providerId}::`;
    for (const key of Array.from(this.providerCircuits.keys())) {
      if (key.startsWith(prefix)) {
        this.providerCircuits.delete(key);
      }
    }
  }

  resetTransientCircuits(): number {
    let cleared = 0;
    for (const [key, state] of Array.from(this.providerCircuits.entries())) {
      if (state.reason !== 'permanent_config') {
        this.providerCircuits.delete(key);
        cleared += 1;
      }
    }
    for (const h of this.health.values()) {
      h.circuit_open_until = 0;
      h.consecutive_failures = 0;
    }
    return cleared;
  }

  private async callGemini(params: {
    api_key: string;
    model_name: string;
    system_instruction: string;
    input: string;
    thinking_level: 'low' | 'medium' | 'high';
    json_schema?: Record<string, unknown>;
    tools?: Array<{ type: 'google_search' } | { type: 'url_context' }>;
  }): Promise<{ text: string; sources: GroundedSource[] }> {
    const ai = this.getGeminiClient(params.api_key);
    const request: Record<string, unknown> = {
      model: params.model_name || 'gemini-helium',
      input: params.input,
      system_instruction: params.system_instruction,
      generation_config: { thinking_level: params.thinking_level },
      store: false,
    };
    if (params.tools && params.tools.length > 0) {
      request.tools = params.tools;
    }
    if (params.json_schema && (!params.tools || params.tools.length === 0)) {
      request.response_format = {
        type: 'text',
        mime_type: 'application/json',
        schema: params.json_schema,
      };
    }

    const interaction = await ai.interactions.create({
      ...(request as Parameters<typeof ai.interactions.create>[0]),
      stream: false,
    });
    const text =
      'output_text' in interaction && typeof interaction.output_text === 'string'
        ? interaction.output_text.trim()
        : '';
    const sources =
      'steps' in interaction
        ? extractGeminiSources(interaction as Parameters<typeof extractGeminiSources>[0])
        : [];
    return { text, sources };
  }

  private async callOpenAICompatible(params: {
    provider_id: ProviderId;
    base_url: string;
    api_key: string;
    model_name: string;
    system_instruction: string;
    input: string;
    json_schema?: Record<string, unknown>;
    timeout_ms?: number;
    max_tokens?: number;
  }): Promise<{ text: string; sources: GroundedSource[]; status_code: number }> {
    const cleanBase = params.base_url.replace(/\/+$/, '');
    if (!cleanBase || !isSafeProviderBaseUrl(cleanBase)) {
      throw new Error(`Unsafe or missing HTTPS base URL for provider '${params.provider_id}'.`);
    }
    const endpoint = cleanBase.endsWith('/chat/completions')
      ? cleanBase
      : `${cleanBase}/chat/completions`;

    const sysPrompt = params.json_schema
      ? `${params.system_instruction}\n\nIMPORTANT: Return ONLY valid JSON matching this schema (no markdown commentary):\n${JSON.stringify(params.json_schema)}`
      : params.system_instruction;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.api_key}`,
    };
    if (params.provider_id === 'openrouter') {
      headers['X-Title'] = 'WIN//ENGINE';
    }

    const basePayload: Record<string, unknown> = {
      model: params.model_name,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: params.input },
      ],
      temperature: 0.4,
    };
    if (params.max_tokens) {
      basePayload.max_tokens = params.max_tokens;
    }

    const attemptFetch = async (withJsonMode: boolean) => {
      const payload = withJsonMode
        ? { ...basePayload, response_format: { type: 'json_object' } }
        : basePayload;
      return fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        },
        params.timeout_ms ?? 45_000
      );
    };

    let res = await attemptFetch(
      Boolean(params.json_schema && params.provider_id !== 'perplexity')
    );

    // Some models (e.g. reasoning models / older gateways) reject response_format: json_object
    if (!res.ok && res.status === 400 && params.json_schema && params.provider_id !== 'perplexity') {
      const errText = await res.text();
      if (/response_format|json_object|unsupported/i.test(errText)) {
        res = await attemptFetch(false);
      } else {
        throw new Error(formatHttpError(res.status, errText, res.headers.get('retry-after')));
      }
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(formatHttpError(res.status, errText, res.headers.get('retry-after')));
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string | Array<{ type?: string; text?: string }> };
      }>;
      citations?: string[];
    };
    const content = data.choices?.[0]?.message?.content;
    const text =
      typeof content === 'string'
        ? content.trim()
        : Array.isArray(content)
          ? content.map((p) => p.text ?? '').join('').trim()
          : '';
    const sources: GroundedSource[] = Array.isArray(data.citations)
      ? data.citations
          .filter((u): u is string => typeof u === 'string' && u.startsWith('http'))
          .map((url) => ({ url }))
      : [];

    return { text, sources, status_code: res.status };
  }

  private async callAnthropic(params: {
    base_url: string;
    api_key: string;
    model_name: string;
    system_instruction: string;
    input: string;
    json_schema?: Record<string, unknown>;
    timeout_ms?: number;
    max_tokens?: number;
  }): Promise<{ text: string; sources: GroundedSource[]; status_code: number }> {
    const cleanBase = params.base_url.replace(/\/+$/, '');
    if (!isSafeProviderBaseUrl(cleanBase)) {
      throw new Error('Unsafe HTTPS base URL for Anthropic.');
    }
    const sysPrompt = params.json_schema
      ? `${params.system_instruction}\n\nIMPORTANT: Return ONLY valid JSON matching this schema:\n${JSON.stringify(params.json_schema)}`
      : params.system_instruction;

    const res = await fetchWithTimeout(
      `${cleanBase}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': params.api_key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: params.model_name,
          max_tokens: params.max_tokens ?? 4096,
          system: sysPrompt,
          messages: [{ role: 'user', content: params.input }],
        }),
      },
      params.timeout_ms ?? 45_000
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(formatHttpError(res.status, errText, res.headers.get('retry-after')));
    }

    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = (data.content ?? [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text!)
      .join('\n')
      .trim();

    return { text, sources: [], status_code: res.status };
  }

  async testProvider(providerId: ProviderId, modelOverride?: string): Promise<ProviderTestResult> {
    if (!PROVIDER_CATALOG.some((p) => p.id === providerId)) {
      return {
        ok: false,
        provider_id: providerId,
        model_name: modelOverride ?? '',
        latency_ms: 0,
        status_code: 400,
        message: `Unknown provider '${providerId}'.`,
        tested_at: new Date().toISOString(),
      };
    }
    const def = getProviderDefinition(providerId);
    const creds = this.vault.resolveCredentials(providerId);
    const modelName = (modelOverride || creds.default_model || def.default_model).trim();
    const testedAt = new Date().toISOString();
    const start = performance.now();

    if (!creds.api_key) {
      const res: ProviderTestResult = {
        ok: false,
        provider_id: providerId,
        model_name: modelName,
        latency_ms: 0,
        message: `No API key configured. Enter a key or set ${def.env_var} on the server.`,
        tested_at: testedAt,
      };
      this.vault.recordTestResult(providerId, res);
      return res;
    }

    if (!modelName) {
      const res: ProviderTestResult = {
        ok: false,
        provider_id: providerId,
        model_name: '',
        latency_ms: 0,
        message: 'Specify a model ID to test.',
        tested_at: testedAt,
      };
      this.vault.recordTestResult(providerId, res);
      return res;
    }

    try {
      let text = '';
      let statusCode = 200;

      if (creds.protocol === 'gemini') {
        const out = await this.callGemini({
          api_key: creds.api_key,
          model_name: modelName,
          system_instruction: 'Reply with exactly: OK',
          input: 'Ping test. Reply with OK.',
          thinking_level: 'low',
        });
        text = out.text;
      } else if (creds.protocol === 'anthropic') {
        const out = await this.callAnthropic({
          base_url: creds.base_url,
          api_key: creds.api_key,
          model_name: modelName,
          system_instruction: 'Reply with exactly: OK',
          input: 'Ping test. Reply with OK.',
          timeout_ms: 20_000,
          max_tokens: 32,
        });
        text = out.text;
        statusCode = out.status_code;
      } else {
        const out = await this.callOpenAICompatible({
          provider_id: providerId,
          base_url: creds.base_url,
          api_key: creds.api_key,
          model_name: modelName,
          system_instruction: 'Reply with exactly: OK',
          input: 'Ping test. Reply with OK.',
          timeout_ms: 20_000,
          max_tokens: 32,
        });
        text = out.text;
        statusCode = out.status_code;
      }

      const latency = Math.round(performance.now() - start);
      this.providerCircuits.delete(`${providerId}::${modelName}`);
      this.providerCircuits.delete(`${providerId}::${modelName}::tools`);
      const result: ProviderTestResult = {
        ok: true,
        provider_id: providerId,
        model_name: modelName,
        latency_ms: latency,
        status_code: statusCode,
        message: `Connected successfully in ${latency}ms.`,
        preview: text.slice(0, 80) || '(empty response)',
        tested_at: testedAt,
      };
      this.vault.recordTestResult(providerId, result);
      return result;
    } catch (err) {
      const latency = Math.round(performance.now() - start);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const hint = isModelNotFoundError(rawMsg)
        ? ' — Model ID unavailable or restricted for this key; choose another model in Settings.'
        : isAuthError(rawMsg)
          ? ' — Check that your API key is valid and has access.'
          : '';
      const statusMatch = rawMsg.match(/HTTP\s+(\d{3})/);
      const result: ProviderTestResult = {
        ok: false,
        provider_id: providerId,
        model_name: modelName,
        latency_ms: latency,
        status_code: statusMatch ? Number(statusMatch[1]) : undefined,
        message: `${rawMsg}${hint}`.slice(0, 320),
        tested_at: testedAt,
      };
      this.vault.recordTestResult(providerId, result);
      return result;
    }
  }

  async invoke(params: {
    task_id: string;
    project_id?: string;
    endpoint_id: TaskRouteId;
    profile: ReasoningProfile;
    system_instruction: string;
    input: string;
    json_schema?: Record<string, unknown>;
    tools?: Array<{ type: 'google_search' } | { type: 'url_context' }>;
    max_retries?: number;
  }): Promise<RouterResult> {
    const route = ROUTES.find((r) => r.endpoint_id === params.endpoint_id) ?? ROUTES[1];
    const h = this.health.get(route.endpoint_id)!;

    const orderedChain = this.vault.getOrderedChain(route.endpoint_id);
    const candidates = orderedChain.filter((entry) => {
      const creds = this.vault.resolveCredentials(entry.provider_id);
      return creds.enabled && Boolean(creds.api_key) && Boolean(entry.model_name);
    });

    if (candidates.length === 0) {
      throw new Error(
        `No enabled API key configured for route '${route.endpoint_id}'. Open Settings to add a key (Gemini, Groq, NVIDIA NIM, OpenAI, Anthropic, etc.) and assign it to this task or Constant Backups.`
      );
    }

    const thinkingLevel = PROFILE_TO_LEVEL[params.profile] ?? route.thinking_level;
    const hasTools = Boolean(params.tools && params.tools.length > 0);
    const failureNotes: string[] = [];
    const transientSkipped: Array<{
      target: (typeof candidates)[number];
      circuitKey: string;
    }> = [];
    let attemptIndex = 0;

    const runTarget = async (
      target: (typeof candidates)[number],
      circuitKey: string,
      isHalfOpenProbe = false
    ): Promise<RouterResult | null> => {
      const creds = this.vault.resolveCredentials(target.provider_id);
      if (!creds.api_key) return null;

      const maxRetries =
        isHalfOpenProbe
          ? 0
          : params.max_retries !== undefined
            ? Math.min(1, params.max_retries)
            : 1;

      for (let retry = 0; retry <= maxRetries; retry++) {
        const attemptId = newId('att');
        const start = performance.now();
        h.total_requests += 1;
        attemptIndex += 1;
        const modelLabel = `${target.provider_id}/${target.model_name}`;
        this.emitProgress(params.project_id, {
          endpoint_id: route.endpoint_id,
          model: modelLabel,
          status: 'attempt',
          message: `${route.endpoint_id}: calling ${modelLabel}${isHalfOpenProbe ? ' (recovery probe)' : retry > 0 ? ` (retry ${retry})` : ''}`,
          is_fallback: attemptIndex > 1 || target.source === 'constant_backup',
        });

        try {
          let text = '';
          let sources: GroundedSource[] = [];

          if (creds.protocol === 'gemini') {
            const out = await this.callGemini({
              api_key: creds.api_key,
              model_name: target.model_name,
              system_instruction: params.system_instruction,
              input: params.input,
              thinking_level: thinkingLevel,
              json_schema: params.json_schema,
              tools: params.tools,
            });
            text = out.text;
            sources = out.sources;
          } else if (creds.protocol === 'anthropic') {
            const out = await this.callAnthropic({
              base_url: creds.base_url,
              api_key: creds.api_key,
              model_name: target.model_name,
              system_instruction: params.system_instruction,
              input: params.input,
              json_schema: params.json_schema,
            });
            text = out.text;
            sources = out.sources;
          } else {
            const out = await this.callOpenAICompatible({
              provider_id: target.provider_id,
              base_url: creds.base_url,
              api_key: creds.api_key,
              model_name: target.model_name,
              system_instruction: params.system_instruction,
              input: params.input,
              json_schema: params.json_schema,
            });
            text = out.text;
            sources = out.sources;
          }

          if (!text) {
            throw new Error(`Provider '${modelLabel}' returned empty output.`);
          }

          const latencyMs = performance.now() - start;
          const fallbackUsed = attemptIndex > 1 || target.source === 'constant_backup';

          h.latencies_ms.push(latencyMs);
          if (h.latencies_ms.length > 50) h.latencies_ms.shift();
          h.consecutive_failures = 0;
          h.circuit_open_until = 0;
          h.last_provider_model = modelLabel;
          this.providerCircuits.delete(circuitKey);

          this.store.recordAttempt({
            attempt_id: attemptId,
            task_id: params.task_id,
            project_id: params.project_id,
            endpoint_id: route.endpoint_id,
            status: fallbackUsed ? 'success_fallback' : 'success',
            latency_ms: latencyMs,
            commit_winner: true,
          });

          if (fallbackUsed) {
            this.store.logActivity({
              project_id: params.project_id,
              category: 'router_failover',
              severity: 'info',
              actor: 'system',
              message: `Task '${route.endpoint_id}' succeeded via ${target.source === 'constant_backup' ? 'constant backup' : 'backup'} ${modelLabel} (${Math.round(latencyMs)}ms).`,
            });
          }

          this.emitProgress(params.project_id, {
            endpoint_id: route.endpoint_id,
            model: modelLabel,
            status: fallbackUsed ? 'fallback' : 'success',
            message: `${route.endpoint_id}: ${fallbackUsed ? 'backup succeeded via ' : 'completed via '}${modelLabel} (${Math.round(latencyMs)}ms)`,
            is_fallback: fallbackUsed,
          });

          return {
            text,
            endpoint_id: route.endpoint_id,
            provider_id: target.provider_id,
            model_name: modelLabel,
            latency_ms: Math.round(latencyMs),
            sources,
            fallback_used: fallbackUsed,
          };
        } catch (err) {
          const latencyMs = performance.now() - start;
          const message = err instanceof Error ? err.message : String(err);
          const isModelMissing = isModelNotFoundError(message);
          const isAuth = isAuthError(message);
          const isPermanentConfig = isModelMissing || isAuth;
          const isRateLimit =
            !isPermanentConfig &&
            (message.includes('429') ||
              message.includes('RESOURCE_EXHAUSTED') ||
              /rate limit/i.test(message));
          const isHardQuota =
            isRateLimit && /exceeded your current quota|plan and billing|quota/i.test(message);

          h.failures += 1;
          h.consecutive_failures += 1;
          if (isRateLimit) h.rate_limits += 1;

          const cur = this.providerCircuits.get(circuitKey) ?? {
            failures: 0,
            open_until: 0,
            reason: 'transient' as const,
          };
          cur.failures += 1;
          cur.last_error = message.slice(0, 220);

          if (isPermanentConfig) {
            cur.reason = 'permanent_config';
            cur.open_until = Date.now() + this.permanentConfigCooldownMs;
          } else if (isHardQuota) {
            cur.reason = 'hard_quota';
            cur.open_until = Date.now() + this.hardQuotaCooldownMs;
          } else if (cur.failures >= this.circuitFailureThreshold) {
            cur.reason = 'transient';
            cur.open_until = Date.now() + this.circuitCooldownMs;
          }
          this.providerCircuits.set(circuitKey, cur);

          this.store.recordAttempt({
            attempt_id: attemptId,
            task_id: params.task_id,
            project_id: params.project_id,
            endpoint_id: route.endpoint_id,
            status: isRateLimit ? 'rate_limited' : 'failed',
            latency_ms: latencyMs,
            error: `[${modelLabel}] ${message}`.slice(0, 260),
            commit_winner: false,
          });

          const noteSuffix = isModelMissing
            ? ' (update model ID in Settings)'
            : isAuth
              ? ' (check API key in Settings)'
              : '';
          failureNotes.push(`${modelLabel}: ${message.slice(0, 240)}${noteSuffix}`);

          this.emitProgress(params.project_id, {
            endpoint_id: route.endpoint_id,
            model: modelLabel,
            status: 'error',
            message: `${route.endpoint_id}: ${modelLabel} failed (${isModelMissing ? 'model unavailable — check Settings' : isAuth ? 'auth error — check API key' : isRateLimit ? 'rate limit' : message.slice(0, 90)}) — trying backup if available`,
            is_fallback: false,
          });

          if (isPermanentConfig) {
            this.store.addAlert({
              project_id: params.project_id,
              severity: 'warning',
              category: 'model_config',
              message: `${modelLabel} returned ${isModelMissing ? 'model-not-found (404)' : 'an auth error'} for '${route.endpoint_id}'. Update it in Settings — skipped for 5 min.`,
            });
            break;
          }

          if (isHardQuota) {
            this.store.addAlert({
              project_id: params.project_id,
              severity: 'warning',
              category: 'quota_limit',
              message: `Quota reached on ${modelLabel} for '${route.endpoint_id}'. Failing over to next ranked backup.`,
            });
            break;
          }

          if (retry < maxRetries) {
            const parsedWait = isRateLimit ? parseRetryAfterMs(message) : null;
            if (isRateLimit && parsedWait !== null && parsedWait > 8_000) {
              // Don't stall the pipeline for a long retry window when backups exist
              if (candidates.length > 1) break;
            }
            const delayMs = isRateLimit
              ? Math.min(8_000, Math.max(1_200, parsedWait ?? 1_500))
              : 450;
            await sleep(delayMs);
          }
        }
      }
      return null;
    };

    for (const target of candidates) {
      const circuitKey = hasTools
        ? `${target.provider_id}::${target.model_name}::tools`
        : `${target.provider_id}::${target.model_name}`;
      const pCircuit = this.providerCircuits.get(circuitKey);
      if (pCircuit && Date.now() < pCircuit.open_until) {
        const waitSec = Math.ceil((pCircuit.open_until - Date.now()) / 1000);
        const tag =
          pCircuit.reason === 'permanent_config' ? 'disabled after 404/auth' : 'circuit open';
        failureNotes.push(`${circuitKey} skipped (${tag} ${waitSec}s)`);
        if (pCircuit.reason !== 'permanent_config') {
          transientSkipped.push({ target, circuitKey });
        }
        continue;
      }

      const result = await runTarget(target, circuitKey);
      if (result) return result;
    }

    // Half-open recovery probe: if every attempt failed/skipped and we have non-permanent
    // circuit-open targets (e.g. cooldown triggered by an earlier stage), try the highest-ranked one once.
    if (transientSkipped.length > 0) {
      const probe = transientSkipped[0];
      const probeResult = await runTarget(probe.target, probe.circuitKey, true);
      if (probeResult) return probeResult;
    }

    h.circuit_open_until = Date.now() + this.circuitCooldownMs;
    throw new Error(
      `Route '${route.endpoint_id}' failed across all configured providers/backups: ${failureNotes.join(' | ')}`
    );
  }

  getSnapshots(): EndpointSnapshot[] {
    const now = Date.now();
    return ROUTES.map((route) => {
      const h = this.health.get(route.endpoint_id)!;
      const open = now < h.circuit_open_until;
      const chain = this.vault.getOrderedChain(route.endpoint_id);
      const activePrimary = chain.find((entry) => {
        const c = this.vault.resolveCredentials(entry.provider_id);
        return c.enabled && Boolean(c.api_key);
      });
      return {
        endpoint_id: route.endpoint_id,
        label: route.label,
        model_name:
          h.last_provider_model ??
          (activePrimary ? `${activePrimary.provider_id}/${activePrimary.model_name}` : route.model_name),
        thinking_level: route.thinking_level,
        capability_tier: route.capability_tier,
        circuit_open: open,
        circuit_open_until_iso: open ? new Date(h.circuit_open_until).toISOString() : undefined,
        avg_latency_ms: Math.round(mean(h.latencies_ms)),
        p95_latency_ms: Math.round(p95(h.latencies_ms)),
        success_rate:
          h.total_requests === 0
            ? 1
            : Number(((h.total_requests - h.failures) / h.total_requests).toFixed(3)),
        total_requests: h.total_requests,
        failures: h.failures,
        consecutive_failures: h.consecutive_failures,
        rate_limits: h.rate_limits,
      };
    });
  }
}
