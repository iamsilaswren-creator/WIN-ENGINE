import React, { useState } from 'react';
import { SlidersHorizontal, Play } from 'lucide-react';
import type { CandidateSimSummary, ProjectWorkspace } from '../types.ts';

interface StrategyLabViewProps {
  workspace: ProjectWorkspace | null;
  onRunSimulation: (params: {
    trials: number;
    seed: number;
    opponent_aggression: number;
    uncertainty_spread: number;
    reserve_ratio: number;
    custom_formula?: string;
  }) => Promise<void>;
  onRunPipeline: () => Promise<void>;
  isRunningPipeline: boolean;
}

function PayoffHistogram({ summary }: { summary: CandidateSimSummary }) {
  if (!summary.histogram || summary.histogram.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center border-t border-[var(--border)] text-[11px] text-[var(--text-muted)]">
        No histogram bins
      </div>
    );
  }
  const maxCount = Math.max(1, ...summary.histogram.map((b) => b.count));
  const width = 320;
  const height = 104;
  const barGap = 3;
  const barW = (width - barGap * (summary.histogram.length - 1)) / summary.histogram.length;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-24 w-full overflow-visible"
      role="img"
      aria-label={`Payoff distribution histogram for ${summary.title}`}
    >
      {summary.histogram.map((bin, i) => {
        const barH = Math.max(2, (bin.count / maxCount) * (height - 20));
        const x = i * (barW + barGap);
        const y = height - 18 - barH;
        const isPositive = (bin.range_start + bin.range_end) / 2 >= 0;
        return (
          <g key={i}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={1.5}
              style={{
                fill: isPositive ? 'var(--chart-series)' : 'var(--chart-neg)',
                fillOpacity: isPositive ? 0.78 : 0.65,
              }}
            />
            {i === 0 ||
            i === summary.histogram.length - 1 ||
            i === Math.floor(summary.histogram.length / 2) ? (
              <text
                x={x + barW / 2}
                y={height - 3}
                textAnchor="middle"
                fontSize="9"
                style={{ fill: 'var(--chart-label)' }}
                fontFamily="JetBrains Mono, monospace"
              >
                {bin.range_start.toFixed(1)}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function ParetoScatterPlot({ summaries }: { summaries: CandidateSimSummary[] }) {
  const width = 560;
  const height = 180;
  const padL = 52;
  const padR = 24;
  const padT = 18;
  const padB = 34;

  const minX = Math.max(0, Math.min(...summaries.map((s) => s.win_rate)) - 0.1);
  const maxX = Math.min(1, Math.max(...summaries.map((s) => s.win_rate)) + 0.1);
  const minY = Math.min(...summaries.map((s) => s.mean_payoff)) - 0.15;
  const maxY = Math.max(...summaries.map((s) => s.mean_payoff)) + 0.15;

  const sx = (v: number) =>
    padL + ((v - minX) / Math.max(0.01, maxX - minX)) * (width - padL - padR);
  const sy = (v: number) =>
    height - padB - ((v - minY) / Math.max(0.01, maxY - minY)) * (height - padT - padB);

  const frontier = summaries
    .filter((s) => s.pareto_rank === 1)
    .sort((a, b) => a.win_rate - b.win_rate);

  const linePoints = frontier.map((s) => `${sx(s.win_rate)},${sy(s.mean_payoff)}`).join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-44 w-full"
      role="img"
      aria-label="Pareto frontier plot comparing win rate and mean payoff"
    >
      <line
        x1={padL}
        y1={height - padB}
        x2={width - padR}
        y2={height - padB}
        style={{ stroke: 'var(--chart-grid)' }}
        strokeWidth="1"
      />
      <line
        x1={padL}
        y1={padT}
        x2={padL}
        y2={height - padB}
        style={{ stroke: 'var(--chart-grid)' }}
        strokeWidth="1"
      />

      <text
        x={width / 2}
        y={height - 6}
        textAnchor="middle"
        fontSize="10"
        style={{ fill: 'var(--chart-label)' }}
        fontFamily="DM Sans, sans-serif"
      >
        Simulated Win Rate
      </text>
      <text
        x={14}
        y={height / 2}
        textAnchor="middle"
        fontSize="10"
        style={{ fill: 'var(--chart-label)' }}
        fontFamily="DM Sans, sans-serif"
        transform={`rotate(-90 14 ${height / 2})`}
      >
        Mean Payoff
      </text>

      <text
        x={padL}
        y={height - 19}
        fontSize="9"
        style={{ fill: 'var(--chart-label)' }}
        fontFamily="JetBrains Mono, monospace"
      >
        {(minX * 100).toFixed(0)}%
      </text>
      <text
        x={width - padR}
        y={height - 19}
        textAnchor="end"
        fontSize="9"
        style={{ fill: 'var(--chart-label)' }}
        fontFamily="JetBrains Mono, monospace"
      >
        {(maxX * 100).toFixed(0)}%
      </text>
      <text
        x={padL - 6}
        y={padT + 4}
        textAnchor="end"
        fontSize="9"
        style={{ fill: 'var(--chart-label)' }}
        fontFamily="JetBrains Mono, monospace"
      >
        {maxY.toFixed(2)}
      </text>
      <text
        x={padL - 6}
        y={height - padB}
        textAnchor="end"
        fontSize="9"
        style={{ fill: 'var(--chart-label)' }}
        fontFamily="JetBrains Mono, monospace"
      >
        {minY.toFixed(2)}
      </text>

      {frontier.length >= 2 && (
        <polyline
          fill="none"
          style={{ stroke: 'var(--chart-series)' }}
          strokeWidth="1.5"
          strokeDasharray="4 3"
          points={linePoints}
        />
      )}

      {summaries.map((s) => {
        const isFrontier = s.pareto_rank === 1;
        return (
          <g key={s.candidate_id}>
            <circle
              cx={sx(s.win_rate)}
              cy={sy(s.mean_payoff)}
              r={isFrontier ? 5.5 : 4}
              style={{
                fill: isFrontier ? 'var(--chart-series)' : 'var(--chart-series-muted)',
                stroke: 'var(--chart-dot-stroke)',
              }}
              strokeWidth="1.5"
            />
            <text
              x={sx(s.win_rate) + 9}
              y={sy(s.mean_payoff) + 3}
              fontSize="10"
              style={{
                fill: isFrontier ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
              fontFamily="DM Sans, sans-serif"
            >
              {s.title.slice(0, 22)}
              {isFrontier ? ' (R1)' : ` (R${s.pareto_rank})`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function StrategyLabView({
  workspace,
  onRunSimulation,
  onRunPipeline,
  isRunningPipeline,
}: StrategyLabViewProps) {
  const [trials, setTrials] = useState(2500);
  const [seed, setSeed] = useState(42);
  const [aggression, setAggression] = useState(0.5);
  const [uncertainty, setUncertainty] = useState(0.25);
  const [reserve, setReserve] = useState(0.2);
  const [customFormula, setCustomFormula] = useState('');
  const [simulating, setSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  if (!workspace) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">No project selected</h2>
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          Select or create a competitive project to compare candidates and run simulations.
        </p>
      </div>
    );
  }

  const latestVersion = workspace.candidates.length
    ? Math.max(...workspace.candidates.map((c) => c.version))
    : 0;
  const candidates = workspace.candidates
    .filter((c) => c.version === latestVersion)
    .sort((a, b) => b.composite_score - a.composite_score);
  const latestExp = workspace.experiments[0];

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimError(null);
    setSimulating(true);
    try {
      await onRunSimulation({
        trials,
        seed,
        opponent_aggression: aggression,
        uncertainty_spread: uncertainty,
        reserve_ratio: reserve,
        custom_formula: customFormula.trim() || undefined,
      });
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err));
    } finally {
      setSimulating(false);
    }
  };

  if (candidates.length === 0) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          No strategy candidates generated yet
        </h2>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
          Run the optimization pipeline to generate three competing strategic archetypes, red-team
          each candidate, check compliance, and execute a seeded Monte Carlo simulation.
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

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Strategy Lab & Simulation
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Version {latestVersion} candidates cross-examined, compliance-checked, Pareto-ranked,
            and verified via deterministic seeded Monte Carlo simulation.
          </p>
        </div>
        {latestExp?.code_or_formula_hash && (
          <div className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
            Repro hash: {latestExp.code_or_formula_hash} · Seed {latestExp.seed}
          </div>
        )}
      </div>

      {/* Pareto Frontier Plot */}
      {latestExp && latestExp.results.candidates.length > 0 && (
        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Multi-Objective Pareto Frontier
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Non-dominated Rank 1 (R1) candidates balance win rate, mean payoff, and worst-case
                drawdown.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-[var(--accent-secondary)]">
              {latestExp.results.pareto_frontier_ids?.length ?? 0} non-dominated
            </span>
          </div>
          <ParetoScatterPlot summaries={latestExp.results.candidates} />
        </section>
      )}

      {/* Candidate Comparison Cards (Single Elevation, Hairline Internal Dividers) */}
      <div className="grid gap-5 xl:grid-cols-3">
        {candidates.map((cand, idx) => {
          const simSummary = latestExp?.results.candidates.find((s) => s.candidate_id === cand.id);
          const isLeader = idx === 0;
          const comp = cand.compliance_assessment;
          return (
            <article
              key={cand.id}
              className={`flex flex-col rounded-lg border bg-[var(--surface)] p-5 ${
                isLeader ? 'border-[var(--accent)]/50' : 'border-[var(--border)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span
                  className={
                    isLeader
                      ? 'font-medium text-[var(--accent)]'
                      : 'text-[var(--text-muted)]'
                  }
                >
                  {isLeader ? 'Selected Leader' : `Candidate ${idx + 1}`}
                  <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
                  R{cand.pareto_rank ?? simSummary?.pareto_rank ?? 1}
                  <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
                  {cand.risk_tolerance} risk
                </span>
                <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                  {cand.composite_score.toFixed(3)}
                </span>
              </div>

              <h2 className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                {cand.title}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {cand.archetype}
                {comp && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span
                      className={
                        comp.status === 'violation'
                          ? 'text-[var(--status-danger)]'
                          : comp.status === 'compliant'
                            ? 'text-[var(--status-ok)]'
                            : 'text-[var(--status-warn)]'
                      }
                    >
                      {comp.status.replace(/_/g, ' ')}
                    </span>
                  </>
                )}
              </p>
              <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                {cand.approach_summary}
              </p>

              {/* Key Quantitative Metrics */}
              <div className="mt-4 grid grid-cols-3 gap-2 border-y border-[var(--border)] py-3 font-mono text-xs tabular-nums">
                <div>
                  <div className="font-sans text-[11px] text-[var(--text-muted)]">Sim Win Rate</div>
                  <div className="mt-0.5 font-semibold text-[var(--text-primary)]">
                    {simSummary ? `${(simSummary.win_rate * 100).toFixed(1)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[var(--text-muted)]">Mean Payoff</div>
                  <div className="mt-0.5 font-semibold text-[var(--text-primary)]">
                    {simSummary ? simSummary.mean_payoff.toFixed(2) : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[var(--text-muted)]">Drawdown</div>
                  <div className="mt-0.5 text-[var(--text-secondary)]">
                    {simSummary ? simSummary.max_drawdown.toFixed(2) : '—'}
                  </div>
                </div>
              </div>

              {simSummary && (
                <div className="mt-4">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>Payoff Distribution</span>
                    <span className="font-mono tabular-nums">
                      Sharpe {simSummary.sharpe_ratio.toFixed(2)}
                    </span>
                  </div>
                  <PayoffHistogram summary={simSummary} />
                </div>
              )}

              {/* Execution Configuration Parameters */}
              {(cand.execution_configuration?.length ?? 0) > 0 && (
                <div className="mt-4 border-t border-[var(--border)] pt-3">
                  <div className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
                    Execution Parameters
                  </div>
                  <dl className="divide-y divide-[var(--border)] text-xs">
                    {cand.execution_configuration!.map((p, i) => (
                      <div key={i} className="flex justify-between gap-2 py-2">
                        <dt className="text-[var(--text-muted)]">{p.key}</dt>
                        <dd className="text-right font-mono tabular-nums text-[var(--text-primary)]">
                          {p.value}
                          {p.unit ? ` ${p.unit}` : ''}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {/* Adversarial Red-Team Critiques */}
              <div className="mt-4 border-t border-[var(--border)] pt-3">
                {(() => {
                  const vectorCount = new Set(cand.critiques.map((c) => c.attack_vector ?? 'general')).size;
                  const meetsMin = cand.critiques.length >= 3;
                  return (
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--text-secondary)]">
                        Red-Team Critiques ({cand.critiques.length} / min 3)
                      </span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          meetsMin ? 'text-[var(--status-ok)]' : 'text-[var(--status-warn)]'
                        }`}
                      >
                        {vectorCount} vector{vectorCount === 1 ? '' : 's'}
                      </span>
                    </div>
                  );
                })()}
                {cand.critiques.length === 0 ? (
                  <p className="py-2 text-xs text-[var(--text-muted)]">No critiques attached yet.</p>
                ) : (
                  <div className="divide-y divide-[var(--border)]">
                    {cand.critiques.map((cr) => (
                      <div key={cr.id} className="space-y-0.5 py-2.5 text-xs">
                        <div className="text-[var(--text-primary)]">
                          <span
                            className={
                              cr.severity === 'critical' || cr.severity === 'high'
                                ? 'font-medium text-[var(--status-danger)]'
                                : cr.severity === 'medium'
                                  ? 'font-medium text-[var(--status-warn)]'
                                  : 'font-medium text-[var(--text-muted)]'
                            }
                          >
                            {cr.severity}
                            {cr.attack_vector ? ` / ${cr.attack_vector}` : ''}
                          </span>
                          {cr.critic_round === 'round_2_independent_disproof' && (
                            <span className="ml-1.5 font-mono text-[10px] text-[var(--accent-secondary)]">
                              [Independent Disproof R2]
                            </span>
                          )}
                          <span className="mx-1.5 text-[var(--text-faint)]" aria-hidden="true">·</span>
                          {cr.weakness}
                        </div>
                        <div className="text-[var(--text-muted)]">Mitigation: {cr.mitigation}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Interactive Seeded Monte Carlo Controls */}
      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[var(--text-muted)]" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Seeded Monte Carlo Simulation Workbench
          </h2>
        </div>

        <form onSubmit={handleSimulate} className="mt-5 grid gap-5 md:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Trials</label>
            <input
              type="number"
              min={200}
              max={25000}
              step={100}
              value={trials}
              onChange={(e) => setTrials(Number(e.target.value))}
              className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-1.5 font-mono text-xs tabular-nums text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Reproducible Seed</label>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value))}
              className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-1.5 font-mono text-xs tabular-nums text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="mb-1 flex justify-between text-xs text-[var(--text-muted)]">
              <span>Opponent Aggression</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {Math.round(aggression * 100)}%
              </span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={aggression}
              onChange={(e) => setAggression(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--accent)]"
            />
          </div>
          <div>
            <label className="mb-1 flex justify-between text-xs text-[var(--text-muted)]">
              <span>Uncertainty Spread</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {uncertainty.toFixed(2)}
              </span>
            </label>
            <input
              type="range"
              min={0.05}
              max={0.8}
              step={0.05}
              value={uncertainty}
              onChange={(e) => setUncertainty(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--accent)]"
            />
          </div>
          <div>
            <label className="mb-1 flex justify-between text-xs text-[var(--text-muted)]">
              <span>Reserve Ratio</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {Math.round(reserve * 100)}%
              </span>
            </label>
            <input
              type="range"
              min={0}
              max={0.5}
              step={0.05}
              value={reserve}
              onChange={(e) => setReserve(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--accent)]"
            />
          </div>

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs text-[var(--text-muted)]">
              Custom Safe Payoff Formula (vars: p, reward, risk, aggression, reserve, robustness,
              won)
            </label>
            <input
              type="text"
              value={customFormula}
              onChange={(e) => setCustomFormula(e.target.value)}
              placeholder="e.g., won * reward * (1 - 0.15 * reserve) - (1 - won) * 0.5 * risk"
              className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)]"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={simulating}
              className="w-full rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {simulating ? 'Simulating...' : 'Run Simulation'}
            </button>
          </div>
        </form>

        {simError && (
          <div className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--status-danger)]">
            {simError}
          </div>
        )}
      </section>

      {/* Sensitivity Sweep Matrix */}
      {latestExp && latestExp.results.sensitivity.length > 0 && (
        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          <div className="border-b border-[var(--border)] px-6 py-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Sensitivity Sweep — Optimal Strategy by Regime
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {latestExp.strategic_implications}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="w-36 px-6 py-2.5 font-medium">Opponent Aggression</th>
                  <th className="w-36 px-4 py-2.5 font-medium">Uncertainty Spread</th>
                  <th className="px-4 py-2.5 font-medium">Dominant Strategy</th>
                  <th className="w-28 px-4 py-2.5 text-right font-medium">Win Rate</th>
                  <th className="w-28 px-6 py-2.5 text-right font-medium">Mean Payoff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {latestExp.results.sensitivity.map((pt, i) => (
                  <tr key={i} className="hover:bg-[var(--surface-hover)]">
                    <td className="px-6 py-3 font-mono tabular-nums text-[var(--text-secondary)]">
                      {(pt.aggression * 100).toFixed(0)}%
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[var(--text-secondary)]">
                      {pt.uncertainty.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                      {pt.best_candidate_title}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--status-ok)]">
                      {(pt.best_win_rate * 100).toFixed(1)}%
                    </td>
                    <td className="px-6 py-3 text-right font-mono tabular-nums text-[var(--text-primary)]">
                      {pt.best_mean_payoff.toFixed(3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
