import { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import type { PromptConfigPublic, PromptId, PromptsSnapshot } from '../types.ts';

interface PromptsSettingsPanelProps {
  promptsSnapshot: PromptsSnapshot | null;
  onSavePrompt: (promptId: PromptId, text: string) => Promise<void>;
  onResetPrompt: (promptId: PromptId) => Promise<void>;
  onRequestResetAllPrompts: () => void;
}

export function PromptsSettingsPanel({
  promptsSnapshot,
  onSavePrompt,
  onResetPrompt,
  onRequestResetAllPrompts,
}: PromptsSettingsPanelProps) {
  const [drafts, setDrafts] = useState<Partial<Record<PromptId, string>>>({});
  const [savingId, setSavingId] = useState<PromptId | null>(null);
  const [resettingId, setResettingId] = useState<PromptId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showDefaultFor, setShowDefaultFor] = useState<Partial<Record<PromptId, boolean>>>({});

  useEffect(() => {
    if (!promptsSnapshot) return;
    setDrafts((prev) => {
      const next: Partial<Record<PromptId, string>> = {};
      for (const p of promptsSnapshot.prompts) {
        next[p.id] = p.current_text;
        // Preserve untouched local unsaved edits if the server value hasn't changed underneath?
        // Resetting on snapshot update keeps UI synced cleanly after save/reset.
        void prev;
      }
      return next;
    });
  }, [promptsSnapshot]);

  if (!promptsSnapshot) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-xs text-[var(--text-muted)]">
        Loading analysis prompts...
      </div>
    );
  }

  const systemPrompts = promptsSnapshot.prompts.filter((p) => p.group === 'system_prompts');
  const lensPrompts = promptsSnapshot.prompts.filter((p) => p.group === 'strategy_lenses');
  const customCount = promptsSnapshot.prompts.filter((p) => p.is_custom).length;

  const handleSave = async (p: PromptConfigPublic) => {
    const value = drafts[p.id] ?? p.current_text;
    setSavingId(p.id);
    setErrorMsg(null);
    try {
      await onSavePrompt(p.id, value);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const handleReset = async (p: PromptConfigPublic) => {
    setResettingId(p.id);
    setErrorMsg(null);
    try {
      await onResetPrompt(p.id);
      setDrafts((prev) => ({ ...prev, [p.id]: p.default_text }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setResettingId(null);
    }
  };

  const handleInsertVariable = (p: PromptConfigPublic, token: string) => {
    setDrafts((prev) => {
      const current = prev[p.id] ?? p.current_text;
      if (current.includes(token)) return prev;
      const sep = current.endsWith(' ') || current.endsWith('\n') ? '' : ' ';
      return { ...prev, [p.id]: `${current}${sep}${token}` };
    });
  };

  const renderPromptRow = (p: PromptConfigPublic) => {
    const draft = drafts[p.id] ?? p.current_text;
    const isDirty = draft.trim() !== p.current_text.trim();
    const isSaving = savingId === p.id;
    const isResetting = resettingId === p.id;
    const showingDefault = Boolean(showDefaultFor[p.id]);
    const missingRequiredLens =
      p.id === 'strategy_architect' && !draft.includes('{{lens}}');

    return (
      <div key={p.id} className="space-y-3 px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{p.label}</h3>
              <span className="text-[11px] text-[var(--text-faint)]">·</span>
              <span className="text-[11px] text-[var(--text-muted)]">{p.stage_label}</span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed">
              {p.description}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 text-xs">
            <span
              className={
                isDirty
                  ? 'font-medium text-[var(--accent-secondary)]'
                  : p.is_custom
                    ? 'font-medium text-[var(--status-ok)]'
                    : 'text-[var(--text-muted)]'
              }
            >
              {isDirty ? 'Unsaved changes' : p.is_custom ? 'Customized' : 'Default'}
            </span>
            {p.is_custom && (
              <button
                type="button"
                onClick={() =>
                  setShowDefaultFor((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                }
                className="text-[11px] font-medium text-[var(--accent-secondary)] hover:underline cursor-pointer whitespace-nowrap"
              >
                {showingDefault ? 'Hide default' : 'View default'}
              </button>
            )}
          </div>
        </div>

        <textarea
          rows={p.group === 'system_prompts' ? 4 : 3}
          value={draft}
          onChange={(e) => setDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
          aria-label={`${p.label} prompt`}
          className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[var(--border-strong)] focus:outline-none"
        />

        {p.variables.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Placeholders:</span>
            {p.variables.map((v) => {
              const present = draft.includes(v.token);
              return (
                <button
                  key={v.token}
                  type="button"
                  title={`${v.description}${present ? '' : ' (click to insert)'}`}
                  onClick={() => handleInsertVariable(p, v.token)}
                  className={`rounded border px-2 py-0.5 font-mono cursor-pointer ${
                    present
                      ? 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                      : 'border-[var(--status-warn)]/50 bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
                  }`}
                >
                  {v.token}
                </button>
              );
            })}
            {missingRequiredLens && (
              <span className="text-[var(--status-warn)]">
                Tip: include {'{{lens}}'} so the 3 strategy perspectives stay distinct.
              </span>
            )}
          </div>
        )}

        {showingDefault && p.is_custom && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px]">
            <div className="mb-1 font-medium text-[var(--text-secondary)]">Built-in default</div>
            <p className="font-mono leading-relaxed text-[var(--text-muted)] whitespace-pre-wrap">
              {p.default_text}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-faint)]">
            {draft.trim().length} / 8,000 chars
            {p.updated_at && (
              <span className="ml-2">
                · updated {new Date(p.updated_at).toLocaleString()}
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            {isDirty && (
              <button
                type="button"
                onClick={() => setDrafts((prev) => ({ ...prev, [p.id]: p.current_text }))}
                className="rounded-md px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
              >
                Discard
              </button>
            )}
            <button
              type="button"
              disabled={(!p.is_custom && !isDirty) || isResetting || isSaving}
              onClick={() => void handleReset(p)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              {isResetting ? 'Resetting...' : 'Reset Default'}
            </button>
            <button
              type="button"
              disabled={!isDirty || isSaving || isResetting}
              onClick={() => void handleSave(p)}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3 w-3" />
              {isSaving ? 'Saving...' : 'Save Prompt'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            AI Analysis Prompts
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Edit the system instructions sent to your models during research, strategy generation,
            red-teaming, and Master Strategy synthesis. Changes apply on the next run.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {customCount}/{promptsSnapshot.prompts.length} customized
          </span>
          <button
            type="button"
            disabled={customCount === 0}
            onClick={onRequestResetAllPrompts}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset All Defaults
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-[var(--status-danger)]/35 bg-[var(--status-danger-bg)] px-4 py-2.5 text-xs text-[var(--status-danger)]">
          {errorMsg}
        </div>
      )}

      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="border-b border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-3">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Core Pipeline System Prompts
          </h3>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {systemPrompts.map(renderPromptRow)}
        </div>
      </section>

      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="border-b border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-3">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Strategy Perspective Lenses
          </h3>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {lensPrompts.map(renderPromptRow)}
        </div>
      </section>
    </div>
  );
}
