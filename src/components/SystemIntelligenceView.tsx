import React, { useState } from 'react';
import { RefreshCw, Check, Play } from 'lucide-react';
import type { SystemIntelligenceSnapshot } from '../types.ts';

interface SystemIntelligenceViewProps {
  snapshot: SystemIntelligenceSnapshot | null;
  onRefresh: () => Promise<void>;
  onRunBenchmarks: () => Promise<void>;
  onResetCircuit: (endpointId: string) => Promise<void>;
  onAckAlert: (alertId: string) => Promise<void>;
}

export function SystemIntelligenceView({
  snapshot,
  onRefresh,
  onRunBenchmarks,
  onResetCircuit,
  onAckAlert,
}: SystemIntelligenceViewProps) {
  const [runningBench, setRunningBench] = useState(false);

  if (!snapshot) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-xs text-[var(--text-muted)]">
        Loading system intelligence snapshot...
      </div>
    );
  }

  const handleBench = async () => {
    setRunningBench(true);
    try {
      await onRunBenchmarks();
    } finally {
      setRunningBench(false);
    }
  };

  const latestBench = snapshot.benchmarks[0];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Activity, Alerts & System Health
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Route latency percentiles, circuit breakers, idempotent task ledger, Golden Benchmark
            verification runs, and activity stream.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleBench}
            disabled={runningBench}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            {runningBench ? 'Running Benchmarks...' : 'Run Benchmark Suite'}
          </button>
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Store Stats Strip (Hairline-divided single ledger bar) */}
      <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] md:grid-cols-4 lg:grid-cols-8">
        {[
          { label: 'Projects', val: snapshot.store_stats.projects },
          { label: 'Evidence', val: snapshot.store_stats.evidence },
          { label: 'Contradictions', val: snapshot.store_stats.contradictions },
          { label: 'Claims', val: snapshot.store_stats.claims },
          { label: 'Candidates', val: snapshot.store_stats.candidates },
          { label: 'Experiments', val: snapshot.store_stats.experiments },
          { label: 'Strategies', val: snapshot.store_stats.master_strategies },
          { label: 'Outcomes', val: snapshot.store_stats.outcomes },
        ].map((item, idx) => (
          <div
            key={item.label}
            className={`px-4 py-3.5 ${idx > 0 ? 'lg:border-l border-[var(--border)]' : ''} ${
              idx >= 2 ? 'border-t border-[var(--border)] lg:border-t-0' : ''
            }`}
          >
            <div className="text-[11px] text-[var(--text-muted)]">{item.label}</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {item.val}
            </div>
          </div>
        ))}
      </div>

      {/* Latest Golden Benchmark Verification Run */}
      {latestBench && (
        <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Golden Benchmark Run — {latestBench.benchmark_suite_version}
              </h2>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                hash {latestBench.benchmark_suite_hash} · n={latestBench.sample_size} (min{' '}
                {latestBench.min_required_samples}) · 95% Wilson CI [{latestBench.ci_95_low},{' '}
                {latestBench.ci_95_high}]
              </p>
            </div>
            <span
              className={`font-mono text-xs font-semibold tabular-nums ${
                latestBench.failed === 0
                  ? 'text-[var(--status-ok)]'
                  : 'text-[var(--status-danger)]'
              }`}
            >
              {latestBench.passed}/{latestBench.sample_size} passed
            </span>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {latestBench.details.map((d) => (
              <div
                key={d.name}
                className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-[var(--text-primary)]">{d.name}</span>
                  <span className="mx-2 text-[var(--text-faint)]" aria-hidden="true">·</span>
                  <span className="text-[var(--text-muted)]">{d.message}</span>
                </div>
                <span
                  className={`w-12 shrink-0 text-right font-mono ${
                    d.passed ? 'text-[var(--status-ok)]' : 'text-[var(--status-danger)]'
                  }`}
                >
                  {d.passed ? 'pass' : 'fail'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Router Endpoint Health & Circuit Breakers */}
      <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <div className="border-b border-[var(--border)] px-6 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Intelligence Router Endpoints
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                <th className="px-6 py-2.5 font-medium">Route</th>
                <th className="px-4 py-2.5 font-medium">Model / Thinking</th>
                <th className="w-24 px-4 py-2.5 font-medium">Circuit</th>
                <th className="w-28 px-4 py-2.5 text-right font-medium">Requests</th>
                <th className="w-28 px-4 py-2.5 text-right font-medium">Success Rate</th>
                <th className="w-28 px-4 py-2.5 text-right font-medium">Avg / P95 (ms)</th>
                <th className="w-20 px-6 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {snapshot.endpoints.map((ep) => (
                <tr key={ep.endpoint_id} className="hover:bg-[var(--surface-hover)]">
                  <td className="px-6 py-3">
                    <div className="font-medium text-[var(--text-primary)]">{ep.label}</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)]">
                      {ep.endpoint_id}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--text-muted)]">
                    {ep.model_name} · {ep.thinking_level}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        ep.circuit_open
                          ? 'text-[var(--status-danger)]'
                          : 'text-[var(--status-ok)]'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          ep.circuit_open
                            ? 'bg-[var(--status-danger)]'
                            : 'bg-[var(--status-ok)]'
                        }`}
                        aria-hidden="true"
                      />
                      {ep.circuit_open ? 'Open' : 'Closed'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                    {ep.total_requests}
                    {ep.failures > 0 && (
                      <span className="ml-1 text-[var(--status-danger)]">({ep.failures})</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                    {(ep.success_rate * 100).toFixed(1)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                    {ep.avg_latency_ms} / {ep.p95_latency_ms}
                  </td>
                  <td className="px-6 py-3 text-right">
                    {ep.circuit_open ? (
                      <button
                        onClick={() => onResetCircuit(ep.endpoint_id)}
                        className="rounded border border-[var(--status-warn)]/45 px-2.5 py-1 text-xs text-[var(--status-warn)] hover:bg-[var(--status-warn-bg)] cursor-pointer"
                      >
                        Reset
                      </button>
                    ) : (
                      <span className="text-[var(--text-faint)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Activity Feed, Alerts & Idempotent Ledger */}
      <div className="grid gap-6 xl:grid-cols-3">
        <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Activity Feed ({snapshot.activity.length})
            </h2>
          </div>
          {snapshot.activity.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-[var(--text-muted)]">
              No activity events recorded yet.
            </div>
          ) : (
            <div className="max-h-96 divide-y divide-[var(--border)] overflow-y-auto">
              {snapshot.activity.map((ev) => (
                <div key={ev.id} className="px-5 py-3 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="font-mono">
                      {ev.category} · {ev.actor}
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(ev.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--text-secondary)]">{ev.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Operational Alerts ({snapshot.alerts.length})
            </h2>
          </div>
          {snapshot.alerts.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-[var(--text-muted)]">
              No operational alerts recorded.
            </div>
          ) : (
            <div className="max-h-96 divide-y divide-[var(--border)] overflow-y-auto">
              {snapshot.alerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`flex items-start justify-between gap-3 px-5 py-3 text-xs ${
                    alert.acknowledged ? 'opacity-50' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2 text-[var(--text-muted)]">
                      <span
                        className={
                          alert.severity === 'critical'
                            ? 'font-medium text-[var(--status-danger)]'
                            : alert.severity === 'warning'
                              ? 'font-medium text-[var(--status-warn)]'
                              : 'font-medium text-[var(--accent-secondary)]'
                        }
                      >
                        {alert.severity}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{alert.category}</span>
                    </div>
                    <p className="mt-1 text-[var(--text-primary)]">{alert.message}</p>
                  </div>
                  {!alert.acknowledged && (
                    <button
                      onClick={() => onAckAlert(alert.id)}
                      aria-label="Acknowledge alert"
                      className="shrink-0 rounded border border-[var(--border)] p-1 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Idempotent Attempt Ledger
            </h2>
          </div>
          {snapshot.attempts.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-[var(--text-muted)]">
              No model calls executed yet.
            </div>
          ) : (
            <div className="max-h-96 overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                    <th className="px-4 py-2.5 font-medium">Route</th>
                    <th className="px-2 py-2.5 font-medium">Status</th>
                    <th className="px-2 py-2.5 font-medium">Win</th>
                    <th className="px-4 py-2.5 text-right font-medium">ms</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] font-mono tabular-nums">
                  {snapshot.attempts.map((a) => (
                    <tr key={a.attempt_id}>
                      <td className="max-w-[120px] truncate px-4 py-2.5 text-[var(--text-secondary)]">
                        {a.endpoint_id}
                      </td>
                      <td
                        className={`px-2 py-2.5 ${
                          a.status.startsWith('success')
                            ? 'text-[var(--status-ok)]'
                            : 'text-[var(--status-danger)]'
                        }`}
                      >
                        {a.status}
                      </td>
                      <td className="px-2 py-2.5 text-[var(--text-muted)]">
                        {a.committed ? 'yes' : 'no'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[var(--text-muted)]">
                        {a.latency_ms}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
