import React, { useState } from 'react';
import { Download, FileJson, Play, RotateCcw, ShieldAlert } from 'lucide-react';
import type { AttributionTag, ProjectWorkspace } from '../types.ts';

interface MasterStrategyViewProps {
  workspace: ProjectWorkspace | null;
  onRecordOutcome: (payload: {
    strategy_version: number;
    predicted_outcome: string;
    predicted_prob: number;
    actual_actions: string;
    actual_outcome: string;
    actual_success: boolean;
    attribution_tag: AttributionTag;
    prediction_error_notes: string;
  }) => Promise<void>;
  onOverrideEscalation: (version: number, note: string) => Promise<void>;
  onJumpToEvidence: (evidenceId: string) => void;
  onRunPipeline: () => Promise<void>;
  isRunningPipeline: boolean;
}

const INPUT_CLASS =
  'w-full rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[var(--border-strong)]';

export function MasterStrategyView({
  workspace,
  onRecordOutcome,
  onOverrideEscalation,
  onJumpToEvidence,
  onRunPipeline,
  isRunningPipeline,
}: MasterStrategyViewProps) {
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [overrideNote, setOverrideNote] = useState('');
  const [overriding, setOverriding] = useState(false);

  const [actualActions, setActualActions] = useState('');
  const [actualOutcome, setActualOutcome] = useState('');
  const [actualSuccess, setActualSuccess] = useState<'yes' | 'no'>('yes');
  const [attributionTag, setAttributionTag] = useState<AttributionTag>('stochastic_variance');
  const [errorNotes, setErrorNotes] = useState('');
  const [savingOutcome, setSavingOutcome] = useState(false);

  if (!workspace) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">No project selected</h2>
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          Select or create a competitive project to view its versioned Master Strategy.
        </p>
      </div>
    );
  }

  if (workspace.master_strategies.length === 0) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          Master Strategy not yet synthesized
        </h2>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
          Run the optimization pipeline to evaluate candidates through Quality Gates and publish a
          versioned, execution-level Master Strategy.
        </p>
        <button
          onClick={onRunPipeline}
          disabled={isRunningPipeline}
          className="mt-5 inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="h-3.5 w-3.5" />
          {isRunningPipeline ? 'Running Pipeline...' : 'Run Optimization Pipeline'}
        </button>
      </div>
    );
  }

  const active =
    workspace.master_strategies.find((m) => m.version === selectedVersion) ??
    workspace.master_strategies[0];
  const gateReport = active.quality_gate_report;
  const linkedClaims = workspace.claims.filter((c) => c.parent_id === active.id);
  const cal = workspace.calibration;

  const handleOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideNote.trim()) return;
    setOverriding(true);
    try {
      await onOverrideEscalation(active.version, overrideNote.trim());
      setOverrideNote('');
    } finally {
      setOverriding(false);
    }
  };

  const handleLogOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actualOutcome.trim()) return;
    setSavingOutcome(true);
    try {
      await onRecordOutcome({
        strategy_version: active.version,
        predicted_outcome: `Confidence ${(active.confidence_score * 100).toFixed(1)}% with '${active.winning_candidate_title}'`,
        predicted_prob: active.confidence_score,
        actual_actions: actualActions.trim(),
        actual_outcome: actualOutcome.trim(),
        actual_success: actualSuccess === 'yes',
        attribution_tag: attributionTag,
        prediction_error_notes: errorNotes.trim(),
      });
      setActualActions('');
      setActualOutcome('');
      setErrorNotes('');
    } finally {
      setSavingOutcome(false);
    }
  };

  const readiness = active.readiness_status ?? 'ready';

  return (
    <div className="space-y-8">
      {/* Header & Exports */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <span>{workspace.project.name}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                readiness === 'ready'
                  ? 'font-medium text-[var(--status-ok)]'
                  : readiness === 'escalated'
                    ? 'font-medium text-[var(--status-danger)]'
                    : 'font-medium text-[var(--status-warn)]'
              }
            >
              Readiness: {readiness.replace(/_/g, ' ')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Confidence {(active.confidence_score * 100).toFixed(1)}%
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{active.staleness_status ?? 'fresh'}</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold text-[var(--text-primary)]">
            Master Strategy — Version {active.version}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {workspace.master_strategies.length > 1 && (
            <div className="flex items-center gap-0.5 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
              {workspace.master_strategies.map((ms) => (
                <button
                  key={ms.id}
                  onClick={() => setSelectedVersion(ms.version)}
                  className={`rounded px-2.5 py-1 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                    ms.version === active.version
                      ? 'bg-[var(--surface)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  v{ms.version}
                </button>
              ))}
            </div>
          )}

          <a
            href={`/api/projects/${workspace.project.id}/export/markdown?version=${active.version}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export Markdown
          </a>
          <a
            href={`/api/projects/${workspace.project.id}/export/json`}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            <FileJson className="h-3.5 w-3.5" />
            Export JSON
          </a>
        </div>
      </div>

      {/* Quality Gate Verdict Ledger */}
      {gateReport && (
        <section
          className={`rounded-lg border bg-[var(--surface)] overflow-hidden ${
            gateReport.overall_status === 'escalated'
              ? 'border-[var(--status-warn)]/45'
              : 'border-[var(--border)]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-3.5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[var(--text-muted)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Quality Gate Report ({gateReport.overall_status.replace(/_/g, ' ')})
              </h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {new Date(gateReport.evaluated_at).toLocaleString()}
            </span>
          </div>

          <div className="divide-y divide-[var(--border)]">
            {gateReport.checks.map((chk) => (
              <div
                key={chk.gate}
                className="flex flex-col gap-1 px-6 py-3 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-6"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-[var(--text-primary)]">{chk.label}</span>
                  <p className="mt-0.5 leading-relaxed text-[var(--text-muted)]">{chk.detail}</p>
                  {chk.remediation && (
                    <p className="mt-0.5 text-[var(--accent-secondary)]">
                      Remediation: {chk.remediation}
                    </p>
                  )}
                </div>
                <span
                  className={`w-16 shrink-0 font-mono text-right ${
                    chk.status === 'pass'
                      ? 'text-[var(--status-ok)]'
                      : chk.status === 'warn'
                        ? 'text-[var(--status-warn)]'
                        : 'text-[var(--status-danger)]'
                  }`}
                >
                  {chk.status}
                </span>
              </div>
            ))}
          </div>

          {gateReport.operator_override && (
            <div className="border-t border-[var(--border)] bg-[var(--status-warn-bg)] px-6 py-3 text-xs text-[var(--status-warn)]">
              Operator override recorded ({new Date(gateReport.operator_override.overridden_at).toLocaleString()}):{' '}
              {gateReport.operator_override.note}
            </div>
          )}

          {gateReport.overall_status === 'escalated' && (
            <form
              onSubmit={handleOverride}
              className="flex flex-col gap-2 border-t border-[var(--border)] px-6 py-4 sm:flex-row"
            >
              <input
                type="text"
                required
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="Audit rationale to approve escalated strategy with caveats..."
                className={`${INPUT_CLASS} flex-1`}
              />
              <button
                type="submit"
                disabled={overriding}
                className="rounded-md border border-[var(--status-warn)]/50 bg-[var(--status-warn-bg)] px-3.5 py-2 text-xs font-medium text-[var(--status-warn)] hover:opacity-90 whitespace-nowrap cursor-pointer"
              >
                {overriding ? 'Recording...' : 'Approve with Caveats'}
              </button>
            </form>
          )}
        </section>
      )}

      {/* Unfinished Work Report */}
      {active.unfinished_work_report && active.unfinished_work_report.length > 0 && (
        <section className="rounded-lg border border-[var(--status-warn)]/35 bg-[var(--status-warn-bg)] px-6 py-4 text-xs text-[var(--status-warn)]">
          <div className="font-semibold">Unfinished Work / Deferred Tasks</div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {active.unfinished_work_report.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Main Playbook Content */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-6">
            <div className="py-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Executive Overview
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                {active.executive_overview}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
                {active.confidence_rationale}
              </p>
            </div>

            {active.tradeoff_analysis && (
              <div className="py-5">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Pareto Trade-Off Analysis
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {active.tradeoff_analysis}
                </p>
              </div>
            )}

            <div className="py-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Recommended Approach
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                {active.recommended_approach}
              </p>
            </div>

            <div className="py-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Competition & Opponent Analysis
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
                {active.competition_analysis}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)]">
                {active.opponent_analysis}
              </p>
            </div>

            <div className="py-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Detailed Strategy
              </h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
                {active.detailed_strategy}
              </p>
            </div>
          </section>

          {/* Execution Configuration Table */}
          {active.execution_configuration && active.execution_configuration.length > 0 && (
            <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border)] px-6 py-3.5">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Concrete Execution Configuration
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                      <th className="px-6 py-2.5 font-medium">Parameter</th>
                      <th className="w-40 px-4 py-2.5 font-medium">Value</th>
                      <th className="px-6 py-2.5 font-medium">Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {active.execution_configuration.map((p, i) => (
                      <tr key={i} className="hover:bg-[var(--surface-hover)]">
                        <td className="px-6 py-3 font-medium text-[var(--text-primary)]">{p.key}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[var(--accent-secondary)]">
                          {p.value}
                          {p.unit ? ` ${p.unit}` : ''}
                        </td>
                        <td className="px-6 py-3 text-[var(--text-muted)]">{p.rationale}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Temporal Integrity & Recalculated Timeline */}
          {active.temporal_integrity && (
            <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-6 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Temporal Integrity & Recalculated Timeline
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {active.temporal_integrity.summary}
                  </p>
                </div>
                <span
                  className={`font-mono text-xs tabular-nums ${
                    active.temporal_integrity.status === 'pass'
                      ? 'text-[var(--status-ok)]'
                      : active.temporal_integrity.status === 'fail'
                        ? 'text-[var(--status-danger)]'
                        : 'text-[var(--status-warn)]'
                  }`}
                >
                  ref {active.temporal_integrity.reference_date} · {active.temporal_integrity.status}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                      <th className="w-28 px-6 py-2.5 font-medium">Target Date</th>
                      <th className="w-52 px-4 py-2.5 font-medium">Phase</th>
                      <th className="px-6 py-2.5 font-medium">Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {active.temporal_integrity.recalculated_timeline.map((step, i) => (
                      <tr key={i} className="hover:bg-[var(--surface-hover)]">
                        <td className="px-6 py-3 font-mono tabular-nums text-[var(--accent-secondary)] whitespace-nowrap">
                          {step.target_date}
                        </td>
                        <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                          {step.phase}
                        </td>
                        <td className="px-6 py-3 text-[var(--text-muted)]">{step.rationale}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {active.temporal_integrity.expired_deadlines.length > 0 && (
                <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--status-warn-bg)] px-6">
                  {active.temporal_integrity.expired_deadlines.map((d, i) => (
                    <div key={i} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <span className="text-[var(--status-warn)]">
                        <span className="font-mono tabular-nums font-medium">{d.date}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        {d.label}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {d.action_taken}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Quantitative & Financial Justification */}
          {active.financial_justifications && active.financial_justifications.length > 0 && (
            <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border)] px-6 py-3.5">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Quantitative & Financial Justification
                </h2>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {active.financial_justifications.map((fj, i) => (
                  <div key={i} className="space-y-3 px-6 py-4 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-[var(--text-primary)]">
                          {fj.recommendation}
                        </div>
                        <div className="mt-0.5 font-mono tabular-nums text-[var(--accent-secondary)]">
                          {fj.metric_or_amount}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {fj.source === 'simulation_derived' ? 'simulation-derived' : 'model + simulation'}
                      </span>
                    </div>
                    <div className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                      {fj.calculation}
                    </div>
                    <div>
                      <div className="mb-1 font-medium text-[var(--text-secondary)]">Assumptions</div>
                      <ul className="list-disc space-y-0.5 pl-4 text-[var(--text-muted)]">
                        {fj.assumptions.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    </div>
                    {fj.alternatives_considered.length > 0 && (
                      <div className="overflow-x-auto rounded border border-[var(--border)]">
                        <table className="w-full text-left text-[11px]">
                          <thead>
                            <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                              <th className="px-3 py-2 font-medium">Alternative Considered</th>
                              <th className="px-3 py-2 font-medium">Expected Value</th>
                              <th className="px-3 py-2 font-medium">Why Rejected</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border)]">
                            {fj.alternatives_considered.map((alt, idx) => (
                              <tr key={idx}>
                                <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                                  {alt.option}
                                </td>
                                <td className="px-3 py-2 font-mono tabular-nums text-[var(--text-secondary)]">
                                  {alt.expected_value}
                                </td>
                                <td className="px-3 py-2 text-[var(--text-muted)]">
                                  {alt.why_rejected}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <div className="grid gap-3 border-t border-[var(--border)] pt-3 sm:grid-cols-3 font-mono text-[11px] tabular-nums">
                      <div>
                        <div className="font-sans text-[var(--text-muted)]">Downside Case</div>
                        <div className="mt-0.5 text-[var(--status-danger)]">
                          {fj.sensitivity_analysis.downside_case}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[var(--text-muted)]">Base Case</div>
                        <div className="mt-0.5 text-[var(--text-primary)]">
                          {fj.sensitivity_analysis.base_case}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[var(--text-muted)]">Upside Case</div>
                        <div className="mt-0.5 text-[var(--status-ok)]">
                          {fj.sensitivity_analysis.upside_case}
                        </div>
                      </div>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Key driver: <span className="text-[var(--text-secondary)]">{fj.sensitivity_analysis.key_driver}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Competitor Response Matrix */}
          {active.opponent_responses && active.opponent_responses.length > 0 && (
            <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border)] px-6 py-3.5">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Competitor Response Matrix
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                      <th className="px-6 py-2.5 font-medium">Competitor</th>
                      <th className="px-4 py-2.5 font-medium">Documented Capability</th>
                      <th className="px-4 py-2.5 font-medium">Incentive</th>
                      <th className="px-4 py-2.5 font-medium">Plausible Response</th>
                      <th className="px-6 py-2.5 font-medium">Counter-Move</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {active.opponent_responses.map((row, i) => (
                      <tr key={i} className="hover:bg-[var(--surface-hover)] align-top">
                        <td className="px-6 py-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                          {row.competitor}
                        </td>
                        <td className="px-4 py-3 text-[var(--text-secondary)]">
                          {row.documented_capability}
                        </td>
                        <td className="px-4 py-3 text-[var(--text-muted)]">{row.incentive}</td>
                        <td className="px-4 py-3 text-[var(--text-secondary)]">
                          {row.plausible_response}
                        </td>
                        <td className="px-6 py-3 text-[var(--text-primary)]">{row.counter_move}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Tactical Execution Plan */}
          <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <div className="border-b border-[var(--border)] px-6 py-3.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Tactical Instructions
              </h2>
            </div>
            <ol className="divide-y divide-[var(--border)]">
              {active.tactical_instructions.map((step, i) => (
                <li key={i} className="flex gap-4 px-6 py-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                  <span className="w-5 shrink-0 font-mono text-xs tabular-nums text-[var(--text-muted)] pt-0.5">
                    {i + 1}.
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* Decision Tree Table */}
          <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
            <div className="border-b border-[var(--border)] px-6 py-3.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Decision Tree</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                    <th className="px-6 py-2.5 font-medium">Condition</th>
                    <th className="w-44 px-4 py-2.5 font-medium">Metric Trigger</th>
                    <th className="px-6 py-2.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {active.decision_tree.map((node, i) => (
                    <tr key={i} className="hover:bg-[var(--surface-hover)]">
                      <td className="px-6 py-3 text-[var(--text-primary)]">{node.condition}</td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[var(--accent-secondary)]">
                        {node.metric_trigger}
                      </td>
                      <td className="px-6 py-3 text-[var(--text-secondary)]">{node.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right Rail: Contingencies, Risks, Claims & Evidence */}
        <div className="space-y-6">
          <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <div className="border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Contingencies</h2>
            </div>
            <div className="divide-y divide-[var(--border)] px-5">
              {active.contingencies.map((c, i) => (
                <div key={i} className="py-3 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-medium text-[var(--text-primary)]">{c.trigger}</span>
                    <span
                      className={`shrink-0 font-mono text-[11px] ${
                        c.priority === 'high'
                          ? 'text-[var(--status-danger)]'
                          : c.priority === 'medium'
                            ? 'text-[var(--status-warn)]'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {c.priority}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--text-muted)]">{c.response}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-5">
            <div className="py-4">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Risks & Weaknesses
              </h2>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                {active.risks_and_weaknesses.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
            <div className="py-4">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Unresolved Uncertainties
              </h2>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--status-warn)]">
                {active.unresolved_uncertainties.length ? (
                  active.unresolved_uncertainties.map((u, i) => <li key={i}>{u}</li>)
                ) : (
                  <li className="text-[var(--text-muted)]">None flagged.</li>
                )}
              </ul>
            </div>
            {linkedClaims.length > 0 && (
              <div className="py-4">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Claim Traceability ({linkedClaims.length})
                </h2>
                <div className="mt-2 divide-y divide-[var(--border)] text-xs">
                  {linkedClaims.map((clm) => (
                    <div key={clm.id} className="space-y-0.5 py-2 first:pt-0 last:pb-0">
                      <div className="line-clamp-2 text-[var(--text-secondary)]">
                        {clm.statement}
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {clm.epistemic_class} · {clm.supporting_evidence_ids.length} ev ·{' '}
                        {clm.experiment_ids.length} exp
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="py-4">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Supporting Evidence ({active.supporting_evidence_ids.length})
              </h2>
              {active.supporting_evidence_ids.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--text-muted)]">No linked evidence records.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
                  {active.supporting_evidence_ids.map((id) => (
                    <button
                      key={id}
                      onClick={() => onJumpToEvidence(id)}
                      className="font-mono text-xs text-[var(--accent-secondary)] hover:underline cursor-pointer"
                    >
                      {id}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Closed-Loop Outcome Tracking & Brier Calibration */}
      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] px-6 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Outcome Tracking & Brier Calibration Loop
            </h2>
            <p className="mt-1 font-mono text-xs tabular-nums text-[var(--text-muted)]">
              Scored: {cal.scored_outcomes}/{cal.total_outcomes}
              <span className="mx-2 text-[var(--text-faint)]" aria-hidden="true">·</span>
              Brier: {cal.brier_score !== null ? cal.brier_score.toFixed(4) : '—'}
              <span className="mx-2 text-[var(--text-faint)]" aria-hidden="true">·</span>
              Bias: {cal.mean_bias !== null ? cal.mean_bias.toFixed(4) : '—'}
              {cal.drift_detected && (
                <span className="ml-2 font-sans font-medium text-[var(--status-warn)]">
                  Calibration drift detected
                </span>
              )}
            </p>
          </div>
          <button
            onClick={onRunPipeline}
            disabled={isRunningPipeline}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-medium text-[var(--accent)] hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {isRunningPipeline
              ? 'Re-optimizing...'
              : `Generate v${workspace.master_strategies[0].version + 1}`}
          </button>
        </div>

        <form onSubmit={handleLogOutcome} className="grid gap-4 px-6 py-5 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Actual Actions Taken</label>
            <input
              type="text"
              value={actualActions}
              onChange={(e) => setActualActions(e.target.value)}
              placeholder="e.g., Shaded bid 12%"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Actual Outcome *</label>
            <input
              type="text"
              required
              value={actualOutcome}
              onChange={(e) => setActualOutcome(e.target.value)}
              placeholder="e.g., Won block B (+8% margin)"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Outcome Goal Met?</label>
            <select
              value={actualSuccess}
              onChange={(e) => setActualSuccess(e.target.value as 'yes' | 'no')}
              className={INPUT_CLASS}
            >
              <option value="yes">Yes (1.0)</option>
              <option value="no">No (0.0)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Error Attribution</label>
            <select
              value={attributionTag}
              onChange={(e) => setAttributionTag(e.target.value as AttributionTag)}
              className={INPUT_CLASS}
            >
              <option value="stochastic_variance">Stochastic variance</option>
              <option value="model_error">Model error</option>
              <option value="opponent_surprise">Opponent surprise</option>
              <option value="execution_deviation">Execution deviation</option>
              <option value="rule_change">Rule change</option>
              <option value="external_shock">External shock</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <input
              type="text"
              value={errorNotes}
              onChange={(e) => setErrorNotes(e.target.value)}
              placeholder="Prediction error notes (fed directly into v+1 strategy generation)..."
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <button
              type="submit"
              disabled={savingOutcome}
              className="w-full rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {savingOutcome ? 'Recording...' : 'Record Outcome'}
            </button>
          </div>
        </form>

        {workspace.outcomes.length > 0 && (
          <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
            {workspace.outcomes.map((o) => (
              <div
                key={o.id}
                className="flex flex-col gap-1 px-6 py-3 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-6"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[var(--text-primary)]">
                    <span className="font-mono text-[var(--text-muted)]">v{o.strategy_version}</span>
                    <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
                    {o.actual_outcome}
                  </div>
                  {o.prediction_error_notes && (
                    <p className="mt-0.5 text-[var(--status-warn)]">
                      Notes: {o.prediction_error_notes}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-4 text-[11px] text-[var(--text-muted)]">
                  <span className="w-32 text-right whitespace-nowrap">
                    {o.attribution_tag ? o.attribution_tag.replace(/_/g, ' ') : '—'}
                  </span>
                  <span className="w-24 text-right font-mono tabular-nums text-[var(--accent-secondary)] whitespace-nowrap">
                    {typeof o.brier_component === 'number'
                      ? `Brier ${o.brier_component.toFixed(4)}`
                      : '—'}
                  </span>
                  <span className="w-24 text-right font-mono tabular-nums whitespace-nowrap">
                    {new Date(o.recorded_at).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
