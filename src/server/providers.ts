import fs from 'node:fs';
import path from 'node:path';
import type {
  ProviderId,
  ProviderPublicConfig,
  ProviderTestResult,
  RouterSettingsSnapshot,
  RoutingTarget,
  TaskRouteId,
  TaskRoutingConfig,
} from '../types.ts';
import { newId } from './store.ts';

export interface ProviderDefinition {
  id: ProviderId;
  name: string;
  protocol: 'gemini' | 'openai_compatible' | 'anthropic';
  default_base_url: string;
  custom_base_url_allowed: boolean;
  docs_url: string;
  env_var: string;
  default_model: string;
  suggested_models: string[];
  supports_web_search?: boolean;
  notes?: string;
}

export const PROVIDER_CATALOG: ProviderDefinition[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    protocol: 'gemini',
    default_base_url: 'https://generativelanguage.googleapis.com',
    custom_base_url_allowed: false,
    docs_url: 'https://aistudio.google.com/apikey',
    env_var: 'GEMINI_API_KEY',
    default_model: 'gemini-helium',
    suggested_models: ['gemini-helium', 'gemini-2.5-pro', 'gemini-2.5-flash'],
    supports_web_search: true,
    notes: 'Supports built-in Google Search & URL context grounding. Server secret GEMINI_API_KEY is used automatically.',
  },
  {
    id: 'groq',
    name: 'Groq',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.groq.com/openai/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://console.groq.com/keys',
    env_var: 'GROQ_API_KEY',
    default_model: 'openai/gpt-oss-120b',
    suggested_models: [
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'llama-3.1-8b-instant',
      'qwen/qwen3-32b',
      'moonshotai/kimi-k2-instruct',
    ],
    notes: 'Ultra-low-latency inference. Great as a primary strategist or fast backup.',
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    protocol: 'openai_compatible',
    default_base_url: 'https://integrate.api.nvidia.com/v1',
    custom_base_url_allowed: true,
    docs_url: 'https://build.nvidia.com/',
    env_var: 'NVIDIA_API_KEY',
    default_model: 'meta/llama-3.3-70b-instruct',
    suggested_models: [
      'meta/llama-3.3-70b-instruct',
      'nvidia/llama-3.1-nemotron-70b-instruct',
      'nvidia/llama-3.1-nemotron-ultra-253b-v1',
      'deepseek-ai/deepseek-r1',
      'qwen/qwen2.5-72b-instruct',
      'mistralai/mistral-large-2-instruct',
    ],
    notes: 'OpenAI-compatible NVIDIA NIM endpoint (build.nvidia.com or self-hosted HTTPS NIM URL).',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.openai.com/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://platform.openai.com/api-keys',
    env_var: 'OPENAI_API_KEY',
    default_model: 'gpt-4o-mini',
    suggested_models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    notes: 'Reliable structured JSON outputs for strategy synthesis and red-teaming.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    default_base_url: 'https://api.anthropic.com/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://console.anthropic.com/settings/keys',
    env_var: 'ANTHROPIC_API_KEY',
    default_model: 'claude-sonnet-4-20250514',
    suggested_models: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    notes: 'Strong adversarial critique and nuanced competitive reasoning.',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai_compatible',
    default_base_url: 'https://openrouter.ai/api/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://openrouter.ai/keys',
    env_var: 'OPENROUTER_API_KEY',
    default_model: 'meta-llama/llama-3.3-70b-instruct:free',
    suggested_models: [
      'meta-llama/llama-3.3-70b-instruct:free',
      'deepseek/deepseek-chat-v3-0324:free',
      'anthropic/claude-sonnet-4',
      'openai/gpt-4o-mini',
      'google/gemini-2.5-flash',
    ],
    notes: 'Single key routing to hundreds of free and paid models as a deep backup pool.',
  },
  {
    id: 'together',
    name: 'Together AI',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.together.xyz/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://api.together.xyz/settings/api-keys',
    env_var: 'TOGETHER_API_KEY',
    default_model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    suggested_models: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'deepseek-ai/DeepSeek-V3',
      'Qwen/Qwen2.5-72B-Instruct-Turbo',
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.deepseek.com/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://platform.deepseek.com/api_keys',
    env_var: 'DEEPSEEK_API_KEY',
    default_model: 'deepseek-chat',
    suggested_models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.mistral.ai/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://console.mistral.ai/api-keys',
    env_var: 'MISTRAL_API_KEY',
    default_model: 'mistral-small-latest',
    suggested_models: [
      'mistral-large-latest',
      'mistral-medium-latest',
      'mistral-small-latest',
      'open-mistral-nemo',
    ],
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.fireworks.ai/inference/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://fireworks.ai/account/api-keys',
    env_var: 'FIREWORKS_API_KEY',
    default_model: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    suggested_models: [
      'accounts/fireworks/models/llama-v3p3-70b-instruct',
      'accounts/fireworks/models/deepseek-v3',
      'accounts/fireworks/models/qwen2p5-72b-instruct',
    ],
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.x.ai/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://console.x.ai/',
    env_var: 'XAI_API_KEY',
    default_model: 'grok-3-mini',
    suggested_models: ['grok-3', 'grok-3-mini', 'grok-2-latest'],
  },
  {
    id: 'cohere',
    name: 'Cohere',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.cohere.ai/compatibility/v1',
    custom_base_url_allowed: false,
    docs_url: 'https://dashboard.cohere.com/api-keys',
    env_var: 'COHERE_API_KEY',
    default_model: 'command-a-03-2025',
    suggested_models: ['command-a-03-2025', 'command-r-plus-08-2024', 'command-r-08-2024'],
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    protocol: 'openai_compatible',
    default_base_url: 'https://api.perplexity.ai',
    custom_base_url_allowed: false,
    docs_url: 'https://www.perplexity.ai/settings/api',
    env_var: 'PERPLEXITY_API_KEY',
    default_model: 'sonar-pro',
    suggested_models: ['sonar-pro', 'sonar', 'sonar-reasoning-pro'],
    supports_web_search: true,
    notes: 'Built-in live web search citations — ideal backup or primary for Research Scout.',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    protocol: 'openai_compatible',
    default_base_url: '',
    custom_base_url_allowed: true,
    docs_url: 'https://platform.openai.com/docs/api-reference/chat',
    env_var: 'CUSTOM_LLM_API_KEY',
    default_model: '',
    suggested_models: [],
    notes: 'Any public HTTPS OpenAI-compatible gateway (e.g. LiteLLM, vLLM, SiliconFlow, Cerebras, SambaNova).',
  },
];

export const TASK_ROUTE_META: Array<{
  task_id: TaskRouteId;
  label: string;
  description: string;
}> = [
  {
    task_id: 'research-scout',
    label: 'Research Scout',
    description: 'Web-grounded fact gathering, rule lookups, and gap verification.',
  },
  {
    task_id: 'strategy-architect',
    label: 'Strategy Architect',
    description: 'Generates the 3 independent candidate strategies (minimax, EV, asymmetric).',
  },
  {
    task_id: 'red-team-critic',
    label: 'Adversarial Red-Team Critic',
    description: 'Finds exploitable weaknesses, spoiler scenarios, and proxy-gaming risks.',
  },
  {
    task_id: 'master-arbitrator',
    label: 'Master Strategy Arbitrator',
    description: 'Synthesizes the final versioned execution playbook and decision tree.',
  },
];

const VALID_PROVIDER_IDS = new Set<string>(PROVIDER_CATALOG.map((p) => p.id));
const VALID_TASK_IDS = new Set<string>(TASK_ROUTE_META.map((t) => t.task_id));

interface VaultProviderEntry {
  api_key?: string;
  enabled?: boolean;
  default_model?: string;
  base_url?: string;
  last_test?: ProviderTestResult;
}

interface VaultData {
  providers: Partial<Record<ProviderId, VaultProviderEntry>>;
  task_routes: Partial<Record<TaskRouteId, RoutingTarget[]>>;
  constant_backups: RoutingTarget[];
  updated_at: string;
}

function defaultTaskRoutes(): Record<TaskRouteId, RoutingTarget[]> {
  return {
    'research-scout': [
      { id: 'rt_scout_1', provider_id: 'gemini', model_name: 'gemini-helium', enabled: true },
      { id: 'rt_scout_2', provider_id: 'perplexity', model_name: 'sonar-pro', enabled: true },
    ],
    'strategy-architect': [
      { id: 'rt_arch_1', provider_id: 'gemini', model_name: 'gemini-helium', enabled: true },
      { id: 'rt_arch_2', provider_id: 'groq', model_name: 'openai/gpt-oss-120b', enabled: true },
    ],
    'red-team-critic': [
      { id: 'rt_crit_1', provider_id: 'gemini', model_name: 'gemini-helium', enabled: true },
      {
        id: 'rt_crit_2',
        provider_id: 'nvidia',
        model_name: 'meta/llama-3.3-70b-instruct',
        enabled: true,
      },
    ],
    'master-arbitrator': [
      { id: 'rt_mast_1', provider_id: 'gemini', model_name: 'gemini-helium', enabled: true },
      { id: 'rt_mast_2', provider_id: 'openai', model_name: 'gpt-4o-mini', enabled: true },
    ],
  };
}

function defaultConstantBackups(): RoutingTarget[] {
  return [
    { id: 'cb_1', provider_id: 'groq', model_name: 'openai/gpt-oss-120b', enabled: true },
    { id: 'cb_2', provider_id: 'nvidia', model_name: 'meta/llama-3.3-70b-instruct', enabled: true },
    {
      id: 'cb_3',
      provider_id: 'openrouter',
      model_name: 'meta-llama/llama-3.3-70b-instruct:free',
      enabled: true,
    },
    { id: 'cb_4', provider_id: 'gemini', model_name: 'gemini-helium', enabled: true },
  ];
}

export function maskApiKey(key?: string): string | null {
  if (!key) return null;
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}••••`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

// Strict HTTPS public-URL validation to prevent SSRF when invoking custom provider endpoints
export function isSafeProviderBaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getProviderDefinition(id: ProviderId): ProviderDefinition {
  return PROVIDER_CATALOG.find((p) => p.id === id) ?? PROVIDER_CATALOG[0];
}

function sanitizeTargets(raw: unknown): RoutingTarget[] {
  if (!Array.isArray(raw)) return [];
  const out: RoutingTarget[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<RoutingTarget>;
    if (!obj.provider_id || !VALID_PROVIDER_IDS.has(obj.provider_id)) continue;
    const model = typeof obj.model_name === 'string' ? obj.model_name.trim() : '';
    const def = getProviderDefinition(obj.provider_id as ProviderId);
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : newId('rt'),
      provider_id: obj.provider_id as ProviderId,
      model_name: (model || def.default_model).slice(0, 160),
      enabled: obj.enabled !== false,
    });
  }
  return out;
}

export class ProviderVault {
  private readonly filePath: string;
  private data: VaultData;

  constructor(filePath?: string) {
    this.filePath = filePath ?? path.resolve(process.cwd(), '.data', 'provider_vault.json');
    this.data = this.load();
  }

  private load(): VaultData {
    try {
      if (!fs.existsSync(this.filePath)) {
        return {
          providers: {},
          task_routes: defaultTaskRoutes(),
          constant_backups: defaultConstantBackups(),
          updated_at: new Date().toISOString(),
        };
      }
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<VaultData>;
      const defaults = defaultTaskRoutes();
      const loadedRoutes: Partial<Record<TaskRouteId, RoutingTarget[]>> = {};
      for (const meta of TASK_ROUTE_META) {
        const list = raw.task_routes?.[meta.task_id];
        loadedRoutes[meta.task_id] = Array.isArray(list)
          ? sanitizeTargets(list)
          : defaults[meta.task_id];
      }
      return {
        providers: raw.providers && typeof raw.providers === 'object' ? raw.providers : {},
        task_routes: loadedRoutes,
        constant_backups: Array.isArray(raw.constant_backups)
          ? sanitizeTargets(raw.constant_backups)
          : defaultConstantBackups(),
        updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
      };
    } catch {
      return {
        providers: {},
        task_routes: defaultTaskRoutes(),
        constant_backups: defaultConstantBackups(),
        updated_at: new Date().toISOString(),
      };
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    this.data.updated_at = new Date().toISOString();
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  // Server-side only key lookup (never returned over HTTP)
  resolveCredentials(providerId: ProviderId): {
    api_key: string | null;
    key_source: 'env' | 'vault' | 'none';
    base_url: string;
    default_model: string;
    enabled: boolean;
    protocol: ProviderDefinition['protocol'];
    name: string;
    supports_web_search: boolean;
  } {
    const def = getProviderDefinition(providerId);
    const entry = this.data.providers[providerId] ?? {};
    const vaultKey = typeof entry.api_key === 'string' ? entry.api_key.trim() : '';
    const envRaw = process.env[def.env_var];
    const envKey = typeof envRaw === 'string' ? envRaw.trim() : '';

    // Vault override wins if explicitly saved; otherwise fall back to server environment secret
    const api_key = vaultKey || envKey || null;
    const key_source: 'env' | 'vault' | 'none' = vaultKey ? 'vault' : envKey ? 'env' : 'none';
    const rawBase =
      def.custom_base_url_allowed && typeof entry.base_url === 'string' && entry.base_url.trim()
        ? entry.base_url.trim().replace(/\/+$/, '')
        : def.default_base_url;

    return {
      api_key,
      key_source,
      base_url: rawBase,
      default_model:
        typeof entry.default_model === 'string' && entry.default_model.trim()
          ? entry.default_model.trim()
          : def.default_model,
      enabled: entry.enabled !== false,
      protocol: def.protocol,
      name: def.name,
      supports_web_search: Boolean(def.supports_web_search),
    };
  }

  updateProvider(
    providerId: ProviderId,
    patch: {
      api_key?: string | null;
      clear_key?: boolean;
      enabled?: boolean;
      default_model?: string;
      base_url?: string;
    }
  ): ProviderPublicConfig {
    if (!VALID_PROVIDER_IDS.has(providerId)) {
      throw new Error(`Unknown provider '${providerId}'.`);
    }
    const def = getProviderDefinition(providerId);
    const current: VaultProviderEntry = { ...(this.data.providers[providerId] ?? {}) };

    if (patch.clear_key) {
      delete current.api_key;
    } else if (typeof patch.api_key === 'string' && patch.api_key.trim().length > 0) {
      const clean = patch.api_key.trim();
      if (clean.length > 512) throw new Error('API key exceeds maximum allowed length.');
      current.api_key = clean;
    }

    if (typeof patch.enabled === 'boolean') {
      current.enabled = patch.enabled;
    }

    if (typeof patch.default_model === 'string') {
      current.default_model = patch.default_model.trim().slice(0, 160);
    }

    if (def.custom_base_url_allowed && typeof patch.base_url === 'string') {
      const trimmed = patch.base_url.trim().replace(/\/+$/, '');
      if (trimmed && !isSafeProviderBaseUrl(trimmed)) {
        throw new Error(
          'Custom base URL must be a public HTTPS URL (loopback, private, and link-local addresses are blocked).'
        );
      }
      current.base_url = trimmed;
    }

    this.data.providers[providerId] = current;
    this.persist();
    return this.toPublicProvider(def);
  }

  recordTestResult(providerId: ProviderId, result: ProviderTestResult): void {
    const current: VaultProviderEntry = { ...(this.data.providers[providerId] ?? {}) };
    current.last_test = result;
    this.data.providers[providerId] = current;
    this.persist();
  }

  updateRouting(input: {
    task_routes?: Partial<Record<TaskRouteId, unknown>>;
    constant_backups?: unknown;
  }): RouterSettingsSnapshot {
    if (input.task_routes && typeof input.task_routes === 'object') {
      for (const [taskId, list] of Object.entries(input.task_routes)) {
        if (!VALID_TASK_IDS.has(taskId)) continue;
        this.data.task_routes[taskId as TaskRouteId] = sanitizeTargets(list);
      }
    }
    if (input.constant_backups !== undefined) {
      this.data.constant_backups = sanitizeTargets(input.constant_backups);
    }
    this.persist();
    return this.getPublicSnapshot();
  }

  getOrderedChain(taskId: TaskRouteId): Array<{
    provider_id: ProviderId;
    model_name: string;
    source: 'task' | 'constant_backup';
  }> {
    const taskList = this.data.task_routes[taskId] ?? defaultTaskRoutes()[taskId];
    const backupList = this.data.constant_backups ?? [];
    const seen = new Set<string>();
    const chain: Array<{
      provider_id: ProviderId;
      model_name: string;
      source: 'task' | 'constant_backup';
    }> = [];

    const push = (t: RoutingTarget, source: 'task' | 'constant_backup') => {
      if (!t.enabled) return;
      const def = getProviderDefinition(t.provider_id);
      const model = (t.model_name || def.default_model).trim();
      const key = `${t.provider_id}::${model}`;
      if (seen.has(key)) return;
      seen.add(key);
      chain.push({ provider_id: t.provider_id, model_name: model, source });
    };

    for (const t of taskList) push(t, 'task');
    for (const t of backupList) push(t, 'constant_backup');
    return chain;
  }

  private toPublicProvider(def: ProviderDefinition): ProviderPublicConfig {
    const resolved = this.resolveCredentials(def.id);
    const entry = this.data.providers[def.id] ?? {};
    return {
      id: def.id,
      name: def.name,
      protocol: def.protocol,
      base_url: resolved.base_url,
      custom_base_url_allowed: def.custom_base_url_allowed,
      docs_url: def.docs_url,
      env_var: def.env_var,
      enabled: resolved.enabled,
      has_key: Boolean(resolved.api_key),
      key_source: resolved.key_source,
      masked_key: maskApiKey(resolved.api_key ?? undefined),
      default_model: resolved.default_model,
      suggested_models: def.suggested_models,
      supports_web_search: def.supports_web_search,
      notes: def.notes,
      last_test: entry.last_test,
    };
  }

  getPublicSnapshot(): RouterSettingsSnapshot {
    const defaults = defaultTaskRoutes();
    return {
      providers: PROVIDER_CATALOG.map((def) => this.toPublicProvider(def)),
      task_routes: TASK_ROUTE_META.map((meta) => ({
        task_id: meta.task_id,
        label: meta.label,
        description: meta.description,
        targets: this.data.task_routes[meta.task_id] ?? defaults[meta.task_id],
      })),
      constant_backups: this.data.constant_backups ?? [],
      updated_at: this.data.updated_at,
    };
  }
}
