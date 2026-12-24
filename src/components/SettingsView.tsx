import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { PromptsSettingsPanel } from './PromptsSettingsPanel.tsx';
import type {
  PromptId,
  PromptsSnapshot,
  ProviderId,
  ProviderPublicConfig,
  RouterSettingsSnapshot,
  RoutingTarget,
  TaskRouteId,
  TaskRoutingConfig,
} from '../types.ts';

interface SettingsViewProps {
  settings: RouterSettingsSnapshot | null;
  promptsSnapshot: PromptsSnapshot | null;
  onRefresh: () => Promise<void>;
  onSaveProvider: (
    providerId: ProviderId,
    payload: {
      api_key?: string;
      clear_key?: boolean;
      enabled?: boolean;
      default_model?: string;
      base_url?: string;
    }
  ) => Promise<void>;
  onTestProvider: (providerId: ProviderId, modelName?: string) => Promise<void>;
  onSaveRouting: (payload: {
    task_routes: Record<TaskRouteId, RoutingTarget[]>;
    constant_backups: RoutingTarget[];
  }) => Promise<void>;
  onSavePrompt: (promptId: PromptId, text: string) => Promise<void>;
  onResetPrompt: (promptId: PromptId) => Promise<void>;
  onRequestResetAllPrompts: () => void;
}

interface ProviderDraft {
  apiKey: string;
  defaultModel: string;
  baseUrl: string;
  enabled: boolean;
  showKey: boolean;
}

const INPUT_CLASS =
  'rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[var(--border-strong)]';

function makeTargetId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function SettingsView({
  settings,
  promptsSnapshot,
  onRefresh,
  onSaveProvider,
  onTestProvider,
  onSaveRouting,
  onSavePrompt,
  onResetPrompt,
  onRequestResetAllPrompts,
}: SettingsViewProps) {
  const [subTab, setSubTab] = useState<'providers' | 'routing' | 'prompts'>('providers');
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [search, setSearch] = useState('');
  const [addSearch, setAddSearch] = useState('');

  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, ProviderDraft>>>({});
  const [savingId, setSavingId] = useState<ProviderId | null>(null);
  const [testingId, setTestingId] = useState<ProviderId | null>(null);
  const [providerNotice, setProviderNotice] = useState<string | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);

  const [routeDrafts, setRouteDrafts] = useState<TaskRoutingConfig[]>([]);
  const [backupDrafts, setBackupDrafts] = useState<RoutingTarget[]>([]);
  const [routingDirty, setRoutingDirty] = useState(false);
  const [savingRouting, setSavingRouting] = useState(false);
  const [routingNotice, setRoutingNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setDrafts((prev) => {
      const next: Partial<Record<ProviderId, ProviderDraft>> = {};
      for (const p of settings.providers) {
        const existing = prev[p.id];
        next[p.id] = {
          apiKey: existing?.apiKey ?? '',
          defaultModel: p.default_model,
          baseUrl: p.base_url,
          enabled: p.enabled,
          showKey: existing?.showKey ?? false,
        };
      }
      return next;
    });
    if (!routingDirty) {
      setRouteDrafts(settings.task_routes.map((r) => ({ ...r, targets: [...r.targets] })));
      setBackupDrafts([...settings.constant_backups]);
    }
  }, [settings, routingDirty]);

  if (!settings) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-xs text-[var(--text-muted)]">
        Loading provider configuration...
      </div>
    );
  }

  const providerMap = new Map<ProviderId, ProviderPublicConfig>(
    settings.providers.map((p) => [p.id, p])
  );

  const configuredCount = settings.providers.filter((p) => p.has_key && p.enabled).length;
  const testedOkCount = settings.providers.filter((p) => p.last_test?.ok).length;

  const configuredProvidersAll = settings.providers.filter((p) => p.has_key);
  const unconfiguredProvidersAll = settings.providers.filter((p) => !p.has_key);

  const matchesSearch = (p: ProviderPublicConfig, query: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q) ||
      p.default_model.toLowerCase().includes(q)
    );
  };

  const configuredProviders = configuredProvidersAll.filter((p) => matchesSearch(p, search));
  const unconfiguredProviders = unconfiguredProvidersAll.filter((p) => matchesSearch(p, addSearch));

  const patchDraft = (id: ProviderId, patch: Partial<ProviderDraft>) => {
    setDrafts((prev) => {
      const base = prev[id] ?? {
        apiKey: '',
        defaultModel: providerMap.get(id)?.default_model ?? '',
        baseUrl: providerMap.get(id)?.base_url ?? '',
        enabled: providerMap.get(id)?.enabled ?? true,
        showKey: false,
      };
      return { ...prev, [id]: { ...base, ...patch } };
    });
  };

  const handleSaveProvider = async (p: ProviderPublicConfig) => {
    const d = drafts[p.id];
    if (!d) return;
    setSavingId(p.id);
    setProviderError(null);
    setProviderNotice(null);
    try {
      const addedNewKey = !p.has_key && Boolean(d.apiKey.trim());
      await onSaveProvider(p.id, {
        api_key: d.apiKey.trim() || undefined,
        default_model: d.defaultModel.trim(),
        base_url: p.custom_base_url_allowed ? d.baseUrl.trim() : undefined,
        enabled: d.enabled,
      });
      patchDraft(p.id, { apiKey: '' });
      setProviderNotice(
        addedNewKey
          ? `Added ${p.name} to your configured providers.`
          : `Saved settings for ${p.name}.`
      );
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const handleClearKey = async (p: ProviderPublicConfig) => {
    setSavingId(p.id);
    setProviderError(null);
    setProviderNotice(null);
    try {
      await onSaveProvider(p.id, { clear_key: true });
      patchDraft(p.id, { apiKey: '' });
      setProviderNotice(
        `Cleared saved key for ${p.name}${p.env_var ? ` (server env ${p.env_var} still applies if configured)` : ''}.`
      );
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleEnabled = async (p: ProviderPublicConfig) => {
    const nextEnabled = !p.enabled;
    setSavingId(p.id);
    setProviderError(null);
    try {
      await onSaveProvider(p.id, { enabled: nextEnabled });
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const handleTest = async (p: ProviderPublicConfig) => {
    const d = drafts[p.id];
    setTestingId(p.id);
    setProviderError(null);
    setProviderNotice(null);
    try {
      if (
        d &&
        (d.apiKey.trim() ||
          d.defaultModel.trim() !== p.default_model ||
          (p.custom_base_url_allowed && d.baseUrl.trim() !== p.base_url))
      ) {
        await onSaveProvider(p.id, {
          api_key: d.apiKey.trim() || undefined,
          default_model: d.defaultModel.trim(),
          base_url: p.custom_base_url_allowed ? d.baseUrl.trim() : undefined,
        });
        patchDraft(p.id, { apiKey: '' });
      }
      await onTestProvider(p.id, d?.defaultModel.trim() || p.default_model);
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingId(null);
    }
  };

  // --- Routing Helpers ---
  const moveItem = <T,>(list: T[], idx: number, dir: -1 | 1): T[] => {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return list;
    const copy = [...list];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    return copy;
  };

  const updateRouteTargets = (
    taskId: TaskRouteId,
    updater: (prev: RoutingTarget[]) => RoutingTarget[]
  ) => {
    setRouteDrafts((prev) =>
      prev.map((r) => (r.task_id === taskId ? { ...r, targets: updater(r.targets) } : r))
    );
    setRoutingDirty(true);
    setRoutingNotice(null);
  };

  const updateBackups = (updater: (prev: RoutingTarget[]) => RoutingTarget[]) => {
    setBackupDrafts((prev) => updater(prev));
    setRoutingDirty(true);
    setRoutingNotice(null);
  };

  const buildDefaultTarget = (): RoutingTarget => {
    const preferred =
      settings.providers.find((p) => p.has_key && p.enabled) ??
      configuredProvidersAll[0] ??
      settings.providers[0];
    return {
      id: makeTargetId('rt'),
      provider_id: preferred.id,
      model_name: preferred.default_model || preferred.suggested_models[0] || '',
      enabled: true,
    };
  };

  const handleSaveRouting = async () => {
    setSavingRouting(true);
    setRoutingNotice(null);
    setProviderError(null);
    try {
      const taskRoutesRecord = {} as Record<TaskRouteId, RoutingTarget[]>;
      for (const r of routeDrafts) {
        taskRoutesRecord[r.task_id] = r.targets;
      }
      await onSaveRouting({
        task_routes: taskRoutesRecord,
        constant_backups: backupDrafts,
      });
      setRoutingDirty(false);
      setRoutingNotice('Routing rankings and constant backups saved.');
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingRouting(false);
    }
  };

  const computeEffectiveChain = (taskTargets: RoutingTarget[]) => {
    const seen = new Set<string>();
    const out: Array<{ label: string; ready: boolean; source: 'task' | 'backup' }> = [];
    const add = (t: RoutingTarget, source: 'task' | 'backup') => {
      if (!t.enabled) return;
      const p = providerMap.get(t.provider_id);
      const model = t.model_name || p?.default_model || '';
      const key = `${t.provider_id}::${model}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        label: `${t.provider_id}/${model}`,
        ready: Boolean(p?.enabled && p?.has_key && model),
        source,
      });
    };
    taskTargets.forEach((t) => add(t, 'task'));
    backupDrafts.forEach((t) => add(t, 'backup'));
    return out;
  };

  const renderTargetRow = (
    item: RoutingTarget,
    idx: number,
    total: number,
    rankPrefix: string,
    onChange: (next: RoutingTarget) => void,
    onMove: (dir: -1 | 1) => void,
    onRemove: () => void
  ) => {
    const p = providerMap.get(item.provider_id);
    const listId = `models-${item.id}`;
    const ready = Boolean(p?.enabled && p?.has_key && item.model_name.trim());
    return (
      <div
        key={item.id}
        className="flex flex-wrap items-center gap-3 px-6 py-3"
      >
        <span className="w-20 shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
          {rankPrefix} {idx + 1}
        </span>

        <input
          type="checkbox"
          checked={item.enabled}
          onChange={(e) => onChange({ ...item, enabled: e.target.checked })}
          aria-label="Enable routing target"
          className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)] cursor-pointer"
        />

        <select
          value={item.provider_id}
          onChange={(e) => {
            const nextId = e.target.value as ProviderId;
            const nextProv = providerMap.get(nextId);
            onChange({
              ...item,
              provider_id: nextId,
              model_name: nextProv?.default_model || nextProv?.suggested_models[0] || '',
            });
          }}
          className="w-44 rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          {p && !p.has_key && (
            <option value={p.id} disabled>
              {p.name} (no key)
            </option>
          )}
          {configuredProvidersAll.map((prov) => (
            <option key={prov.id} value={prov.id}>
              {prov.name}
            </option>
          ))}
        </select>

        <div className="min-w-[200px] flex-1">
          <input
            type="text"
            list={listId}
            value={item.model_name}
            onChange={(e) => onChange({ ...item, model_name: e.target.value })}
            placeholder="Model ID (e.g. llama-3.3-70b-versatile)"
            className={`${INPUT_CLASS} w-full`}
          />
          {p && p.suggested_models.length > 0 && (
            <datalist id={listId}>
              {p.suggested_models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          )}
        </div>

        <span
          className={`w-16 shrink-0 text-right font-mono text-[11px] ${
            !item.enabled
              ? 'text-[var(--text-faint)]'
              : ready
                ? 'text-[var(--status-ok)]'
                : 'text-[var(--status-warn)]'
          }`}
        >
          {!item.enabled ? 'off' : ready ? 'ready' : 'no key'}
        </span>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={idx === 0}
            onClick={() => onMove(-1)}
            aria-label="Move up"
            className="rounded border border-[var(--border)] p-1 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={idx === total - 1}
            onClick={() => onMove(1)}
            aria-label="Move down"
            className="rounded border border-[var(--border)] p-1 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove target"
            className="rounded border border-[var(--border)] p-1 text-[var(--text-faint)] hover:border-[var(--status-danger)]/50 hover:text-[var(--status-danger)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const renderProviderRow = (p: ProviderPublicConfig) => {
    const d = drafts[p.id] ?? {
      apiKey: '',
      defaultModel: p.default_model,
      baseUrl: p.base_url,
      enabled: p.enabled,
      showKey: false,
    };
    const listId = `prov-models-${p.id}`;
    const isSaving = savingId === p.id;
    const isTesting = testingId === p.id;

    return (
      <div key={p.id} className="space-y-3 px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{p.name}</h3>
              <a
                href={p.docs_url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${p.name} API key docs`}
                className="text-[var(--text-faint)] hover:text-[var(--accent-secondary)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              <span
                className={
                  p.has_key ? 'font-medium text-[var(--status-ok)]' : 'text-[var(--text-muted)]'
                }
              >
                {p.key_source === 'vault'
                  ? `Saved key (${p.masked_key})`
                  : p.key_source === 'env'
                    ? `Server env ${p.env_var} (${p.masked_key})`
                    : `Not configured (${p.env_var})`}
              </span>
              {p.supports_web_search && (
                <>
                  <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
                  <span className="text-[var(--accent-secondary)]">Web search capable</span>
                </>
              )}
              {p.notes && (
                <>
                  <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
                  <span>{p.notes}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {p.last_test ? (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  p.last_test.ok ? 'text-[var(--status-ok)]' : 'text-[var(--status-danger)]'
                }`}
              >
                {p.last_test.ok
                  ? `PASS · ${p.last_test.latency_ms}ms`
                  : `FAIL · ${p.last_test.message.slice(0, 40)}`}
              </span>
            ) : (
              <span className="text-[11px] text-[var(--text-faint)]">Untested</span>
            )}

            {p.has_key && (
              <button
                type="button"
                onClick={() => void handleToggleEnabled(p)}
                disabled={isSaving}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  p.enabled
                    ? 'border-[var(--status-ok)]/40 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                    : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {p.enabled ? 'Enabled' : 'Disabled'}
              </button>
            )}
          </div>
        </div>

        <div className={`grid gap-3 ${p.custom_base_url_allowed ? 'lg:grid-cols-12' : 'lg:grid-cols-12'}`}>
          <div className={p.custom_base_url_allowed ? 'lg:col-span-4' : 'lg:col-span-5'}>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              API Key {p.has_key ? '(leave blank to keep)' : ''}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type={d.showKey ? 'text' : 'password'}
                value={d.apiKey}
                autoComplete="off"
                onChange={(e) => patchDraft(p.id, { apiKey: e.target.value })}
                placeholder={p.masked_key ? `Replace ${p.masked_key}` : `Paste ${p.name} API key`}
                className={`${INPUT_CLASS} flex-1`}
              />
              <button
                type="button"
                onClick={() => patchDraft(p.id, { showKey: !d.showKey })}
                aria-label={d.showKey ? 'Hide key' : 'Show key'}
                className="rounded-md border border-[var(--border)] bg-[var(--surface-input)] p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {d.showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              {p.key_source === 'vault' && (
                <button
                  type="button"
                  onClick={() => void handleClearKey(p)}
                  disabled={isSaving}
                  aria-label={`Clear saved key for ${p.name}`}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface-input)] p-1.5 text-[var(--text-faint)] hover:border-[var(--status-danger)]/50 hover:text-[var(--status-danger)] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className={p.custom_base_url_allowed ? 'lg:col-span-3' : 'lg:col-span-4'}>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              Default Model ID
            </label>
            <input
              type="text"
              list={listId}
              value={d.defaultModel}
              onChange={(e) => patchDraft(p.id, { defaultModel: e.target.value })}
              placeholder="e.g. llama-3.3-70b-versatile"
              className={`${INPUT_CLASS} w-full`}
            />
            {p.suggested_models.length > 0 && (
              <datalist id={listId}>
                {p.suggested_models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            )}
          </div>

          {p.custom_base_url_allowed && (
            <div className="lg:col-span-2">
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                HTTPS Base URL
              </label>
              <input
                type="url"
                value={d.baseUrl}
                onChange={(e) => patchDraft(p.id, { baseUrl: e.target.value })}
                placeholder="https://api.example.com/v1"
                className={`${INPUT_CLASS} w-full`}
              />
            </div>
          )}

          <div className="flex items-end justify-end gap-2 lg:col-span-3">
            <button
              type="button"
              onClick={() => void handleSaveProvider(p)}
              disabled={isSaving || isTesting}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Save className="h-3 w-3" />
              {isSaving ? 'Saving...' : p.has_key ? 'Save' : 'Save & Add'}
            </button>
            <button
              type="button"
              onClick={() => void handleTest(p)}
              disabled={isTesting || isSaving}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Check className="h-3 w-3" />
              {isTesting ? 'Testing...' : 'Test Key'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Model Providers & Routing Settings
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Configure and test API keys, then rank primary models, task backups, and constant
            global fallbacks.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {configuredCount}/{settings.providers.length} active
            <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
            {testedOkCount} verified
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Sub-tab Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('providers')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'providers'
                ? 'bg-[var(--surface)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            API Keys & Testing
          </button>
          <button
            type="button"
            onClick={() => setSubTab('routing')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'routing'
                ? 'bg-[var(--surface)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Task Ranking & Constant Backups
          </button>
          <button
            type="button"
            onClick={() => setSubTab('prompts')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'prompts'
                ? 'bg-[var(--surface)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            AI Prompts
          </button>
        </div>

        <p className="text-[11px] text-[var(--text-muted)]">
          {subTab === 'prompts'
            ? 'Structured JSON output schemas are still enforced automatically after your prompt.'
            : 'Keys stay on the server (masked previews only) and are excluded from exported project files.'}
        </p>
      </div>

      {providerError && (
        <div className="rounded-lg border border-[var(--status-danger)]/35 bg-[var(--status-danger-bg)] px-4 py-2.5 text-xs text-[var(--status-danger)]">
          {providerError}
        </div>
      )}
      {providerNotice && subTab === 'providers' && (
        <div className="rounded-lg border border-[var(--status-ok)]/35 bg-[var(--status-ok-bg)] px-4 py-2.5 text-xs text-[var(--status-ok)]">
          {providerNotice}
        </div>
      )}
      {routingNotice && subTab === 'routing' && (
        <div className="rounded-lg border border-[var(--status-ok)]/35 bg-[var(--status-ok-bg)] px-4 py-2.5 text-xs text-[var(--status-ok)]">
          {routingNotice}
        </div>
      )}

      {subTab === 'providers' && (
        <div className="space-y-6">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Configured Providers
              </h2>
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                {configuredProvidersAll.length} saved
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {configuredProvidersAll.length > 1 && (
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter configured..."
                  className="w-52 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)]"
                />
              )}
              <button
                type="button"
                onClick={() => setShowAddProvider((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  showAddProvider
                    ? 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
                }`}
              >
                {showAddProvider ? (
                  <>
                    <X className="h-3.5 w-3.5" />
                    Close Add Provider
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Add Provider ({unconfiguredProvidersAll.length})
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Collapsible Add Provider Ledger (No nested cards — pure divide-y rows) */}
          {showAddProvider && (
            <section className="overflow-hidden rounded-lg border border-[var(--accent-secondary)]/35 bg-[var(--surface)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Add Provider</h3>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Providers without a saved key stay here. Paste a key and click Save &amp; Add or
                    Test Key to activate.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={addSearch}
                    onChange={(e) => setAddSearch(e.target.value)}
                    placeholder="Search providers..."
                    className="w-52 rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddProvider(false)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>

              {unconfiguredProvidersAll.length === 0 ? (
                <div className="px-6 py-8 text-center text-xs text-[var(--text-muted)]">
                  All supported providers already have API keys configured.
                </div>
              ) : unconfiguredProviders.length === 0 ? (
                <div className="px-6 py-8 text-center text-xs text-[var(--text-muted)]">
                  No unconfigured providers match &ldquo;{addSearch}&rdquo;.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {unconfiguredProviders.map((p) => renderProviderRow(p))}
                </div>
              )}
            </section>
          )}

          {/* Configured Providers Ledger */}
          {configuredProvidersAll.length === 0 ? (
            <div className="space-y-3 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-10 text-center">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                No API keys configured yet
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Add a key for Groq, NVIDIA NIM, Gemini, OpenAI, Anthropic, or another provider to
                start routing models.
              </p>
              <button
                type="button"
                onClick={() => setShowAddProvider(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Provider
              </button>
            </div>
          ) : configuredProviders.length === 0 ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--text-muted)]">
              No configured providers match &ldquo;{search}&rdquo;.
            </div>
          ) : (
            <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <div className="divide-y divide-[var(--border)]">
                {configuredProviders.map((p) => renderProviderRow(p))}
              </div>
            </section>
          )}
        </div>
      )}

      {subTab === 'routing' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-6 py-4">
            <div className="text-xs text-[var(--text-secondary)]">
              Each task tries its ranked models in order (#1 Primary → #2 Backup → ...). If all fail,
              rate-limit, or lack keys, the router continues down your{' '}
              <span className="font-semibold text-[var(--accent-secondary)]">Constant Backups</span>{' '}
              list.
            </div>
            <button
              type="button"
              onClick={() => void handleSaveRouting()}
              disabled={savingRouting}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingRouting ? 'Saving...' : routingDirty ? 'Save Routing Changes' : 'Save Routing'}
            </button>
          </div>

          {/* Constant Backups */}
          <section className="overflow-hidden rounded-lg border border-[var(--accent-secondary)]/35 bg-[var(--surface)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Constant Backups (Always-On Global Fallback Chain)
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Appended automatically after every task&apos;s ranked list so pipelines stay running
                  through 429 rate limits, outages, or quota exhaustion.
                </p>
              </div>
              <button
                type="button"
                disabled={configuredProvidersAll.length === 0}
                onClick={() => updateBackups((prev) => [...prev, buildDefaultTarget()])}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Constant Backup
              </button>
            </div>

            {backupDrafts.length === 0 ? (
              <div className="px-6 py-6 text-center text-xs text-[var(--text-muted)]">
                No constant backups configured. Add configured providers here as a safety net for
                every task.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {backupDrafts.map((item, idx) =>
                  renderTargetRow(
                    item,
                    idx,
                    backupDrafts.length,
                    'Backup',
                    (next) =>
                      updateBackups((prev) => prev.map((t, i) => (i === idx ? next : t))),
                    (dir) => updateBackups((prev) => moveItem(prev, idx, dir)),
                    () => updateBackups((prev) => prev.filter((_, i) => i !== idx))
                  )
                )}
              </div>
            )}
          </section>

          {/* Per-Task Ranked Routing Chains */}
          <div className="space-y-4">
            {routeDrafts.map((route) => {
              const effective = computeEffectiveChain(route.targets);
              return (
                <section
                  key={route.task_id}
                  className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-6 py-3.5">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {route.label}
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {route.description}
                        <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
                        <span className="font-mono text-[11px]">{route.task_id}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={configuredProvidersAll.length === 0}
                      onClick={() =>
                        updateRouteTargets(route.task_id, (prev) => [...prev, buildDefaultTarget()])
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Ranked Model
                    </button>
                  </div>

                  {route.targets.length === 0 ? (
                    <div className="px-6 py-4 text-xs text-[var(--text-muted)]">
                      No task-specific models — will jump directly to Constant Backups.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border)]">
                      {route.targets.map((item, idx) =>
                        renderTargetRow(
                          item,
                          idx,
                          route.targets.length,
                          idx === 0 ? 'Primary' : 'Backup',
                          (next) =>
                            updateRouteTargets(route.task_id, (prev) =>
                              prev.map((t, i) => (i === idx ? next : t))
                            ),
                          (dir) =>
                            updateRouteTargets(route.task_id, (prev) => moveItem(prev, idx, dir)),
                          () =>
                            updateRouteTargets(route.task_id, (prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                        )
                      )}
                    </div>
                  )}

                  {/* Effective Deduplicated Failover Preview */}
                  <div className="border-t border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-2.5 text-[11px] text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      Runtime failover order:{' '}
                    </span>
                    {effective.length === 0 ? (
                      <span className="text-[var(--status-danger)]">None enabled</span>
                    ) : (
                      effective.map((e, i) => (
                        <React.Fragment key={`${e.label}-${i}`}>
                          {i > 0 && (
                            <span className="mx-1.5 text-[var(--text-faint)]">→</span>
                          )}
                          <span
                            className={`font-mono ${
                              e.ready
                                ? e.source === 'task'
                                  ? 'text-[var(--text-primary)]'
                                  : 'text-[var(--accent-secondary)]'
                                : 'text-[var(--text-faint)] line-through'
                            }`}
                          >
                            {i + 1}. {e.label}
                          </span>
                        </React.Fragment>
                      ))
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'prompts' && (
        <PromptsSettingsPanel
          promptsSnapshot={promptsSnapshot}
          onSavePrompt={onSavePrompt}
          onResetPrompt={onResetPrompt}
          onRequestResetAllPrompts={onRequestResetAllPrompts}
        />
      )}
    </div>
  );
}
