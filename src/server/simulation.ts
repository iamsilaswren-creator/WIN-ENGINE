import type {
  CandidateSimSummary,
  ExperimentRecord,
  HistogramBin,
  Project,
  SensitivityPoint,
  StrategyCandidate,
} from '../types.ts';
import { KnowledgeStore, newId, sha256 } from './store.ts';

// Deterministic Mulberry32 PRNG for reproducible Monte Carlo trials
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rand: () => number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

// Strict safe arithmetic expression evaluator (no eval/Function/imports/network)
export function evaluateSafePayoffExpression(
  expression: string,
  vars: Record<string, number>
): number {
  const trimmed = expression.trim();
  if (!trimmed) throw new Error('Expression is empty.');
  if (trimmed.length > 160) throw new Error('Expression exceeds 160 characters.');

  const tokens: string[] = [];
  const regex = /\s*([0-9]+(?:\.[0-9]+)?|[a-zA-Z_][a-zA-Z0-9_]*|[+\-*/()^])\s*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    if (match.index !== lastIndex) {
      throw new Error(`Disallowed token near '${trimmed.slice(lastIndex, lastIndex + 12)}'`);
    }
    tokens.push(match[1]);
    lastIndex = regex.lastIndex;
  }
  if (lastIndex !== trimmed.length) {
    throw new Error(`Disallowed trailing characters '${trimmed.slice(lastIndex)}'`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parsePower();
      if (op === '/') {
        val = Math.abs(right) < 1e-9 ? 0 : val / right;
      } else {
        val *= right;
      }
    }
    return val;
  }

  function parsePower(): number {
    let base = parsePrimary();
    if (peek() === '^') {
      consume();
      const exp = parsePower();
      base = Math.pow(base, Math.max(-6, Math.min(6, exp)));
    }
    return base;
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression.');
    if (tok === '-') {
      consume();
      return -parsePrimary();
    }
    if (tok === '(') {
      consume();
      const val = parseExpression();
      if (consume() !== ')') throw new Error('Unmatched parenthesis.');
      return val;
    }
    if (/^[0-9]/.test(tok)) {
      consume();
      return Number(tok);
    }
    if (/^[a-zA-Z_]/.test(tok)) {
      consume();
      if (!(tok in vars)) {
        throw new Error(`Unknown variable '${tok}'. Allowed: ${Object.keys(vars).join(', ')}`);
      }
      return vars[tok];
    }
    throw new Error(`Unexpected token '${tok}'.`);
  }

  const result = parseExpression();
  if (pos !== tokens.length || !Number.isFinite(result)) {
    throw new Error('Expression did not evaluate to a finite number.');
  }
  return result;
}

function buildHistogram(values: number[], binsCount = 12): HistogramBin[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.05, max - min);
  const step = span / binsCount;
  const counts = new Array<number>(binsCount).fill(0);

  for (const v of values) {
    const idx = Math.min(binsCount - 1, Math.max(0, Math.floor((v - min) / step)));
    counts[idx] += 1;
  }

  return counts.map((count, i) => ({
    range_start: Number((min + i * step).toFixed(2)),
    range_end: Number((min + (i + 1) * step).toFixed(2)),
    count,
    frequency: Number((count / values.length).toFixed(4)),
  }));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[idx];
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Non-dominated Pareto ranking across 3 objectives: win_rate (max), mean_payoff (max), max_drawdown (max / least negative)
export function computeParetoRanks(summaries: CandidateSimSummary[]): CandidateSimSummary[] {
  const dominates = (a: CandidateSimSummary, b: CandidateSimSummary): boolean => {
    const atLeastAsGood =
      a.win_rate >= b.win_rate &&
      a.mean_payoff >= b.mean_payoff &&
      a.max_drawdown >= b.max_drawdown;
    const strictlyBetter =
      a.win_rate > b.win_rate ||
      a.mean_payoff > b.mean_payoff ||
      a.max_drawdown > b.max_drawdown;
    return atLeastAsGood && strictlyBetter;
  };

  let remaining = summaries.map((s) => s.candidate_id);
  const rankMap = new Map<string, number>();
  let currentRank = 1;

  while (remaining.length > 0) {
    const frontier = remaining.filter((id) => {
      const target = summaries.find((s) => s.candidate_id === id)!;
      return !remaining.some((otherId) => {
        if (otherId === id) return false;
        const other = summaries.find((s) => s.candidate_id === otherId)!;
        return dominates(other, target);
      });
    });

    for (const id of frontier) {
      rankMap.set(id, currentRank);
    }
    remaining = remaining.filter((id) => !frontier.includes(id));
    currentRank += 1;
  }

  return summaries.map((s) => ({
    ...s,
    pareto_rank: rankMap.get(s.candidate_id) ?? 1,
  }));
}

function simulateCandidate(
  candidate: StrategyCandidate,
  params: {
    trials: number;
    seed: number;
    opponent_aggression: number;
    uncertainty_spread: number;
    reserve_ratio: number;
    custom_formula?: string;
  }
): CandidateSimSummary {
  const rand = mulberry32(params.seed ^ hashString(candidate.id));
  const payoffs: number[] = [];
  let wins = 0;

  const riskMultiplier =
    candidate.risk_tolerance === 'high'
      ? 1.35
      : candidate.risk_tolerance === 'low'
        ? 0.68
        : candidate.risk_tolerance === 'barbell'
          ? 1.15
          : 1.0;

  const critiquePenalty = Math.min(0.18, candidate.critiques.length * 0.025);
  const baseProb = Math.max(0.08, Math.min(0.95, candidate.expected_success_prob));
  const baseReward = Math.max(0.4, candidate.expected_reward || 1.0);
  const robustness = Math.max(0.2, Math.min(0.98, candidate.robustness_score));

  const aggressionPressure = params.opponent_aggression * (1 - robustness * 0.65);
  const reserveCushion = params.reserve_ratio * 0.55;
  const effectiveWinProb = Math.max(
    0.05,
    Math.min(
      0.96,
      baseProb -
        critiquePenalty -
        aggressionPressure * (candidate.risk_tolerance === 'high' ? 0.22 : 0.1) +
        reserveCushion * 0.12
    )
  );

  for (let i = 0; i < params.trials; i++) {
    const noise = sampleNormal(rand) * params.uncertainty_spread * riskMultiplier;
    const trialProb = Math.max(0.02, Math.min(0.98, effectiveWinProb + noise * 0.35));
    const won = rand() < trialProb;
    if (won) wins += 1;

    const rewardScale = 1 - params.reserve_ratio * 0.18;
    const rawWinPayoff = baseReward * rewardScale * (1 + noise * 0.45);
    const rawLossPayoff = -(0.45 * riskMultiplier * (1 - reserveCushion)) + noise * 0.2;
    let payoff = won ? rawWinPayoff : rawLossPayoff;

    if (params.custom_formula?.trim()) {
      payoff = evaluateSafePayoffExpression(params.custom_formula, {
        p: trialProb,
        reward: baseReward,
        risk: riskMultiplier,
        aggression: params.opponent_aggression,
        reserve: params.reserve_ratio,
        robustness,
        won: won ? 1 : 0,
      });
    }

    payoffs.push(payoff);
  }

  const sorted = [...payoffs].sort((a, b) => a - b);
  const sum = payoffs.reduce((a, b) => a + b, 0);
  const meanPayoff = sum / params.trials;
  const variance =
    payoffs.reduce((acc, v) => acc + (v - meanPayoff) * (v - meanPayoff), 0) / params.trials;
  const stdDev = Math.sqrt(variance);
  const sharpe = stdDev > 1e-6 ? meanPayoff / stdDev : 0;

  return {
    candidate_id: candidate.id,
    title: candidate.title,
    risk_tolerance: candidate.risk_tolerance,
    trials: params.trials,
    win_rate: Number((wins / params.trials).toFixed(4)),
    mean_payoff: Number(meanPayoff.toFixed(3)),
    std_dev: Number(stdDev.toFixed(3)),
    p10: Number(percentile(sorted, 0.1).toFixed(3)),
    p50: Number(percentile(sorted, 0.5).toFixed(3)),
    p90: Number(percentile(sorted, 0.9).toFixed(3)),
    max_drawdown: Number(sorted[0].toFixed(3)),
    sharpe_ratio: Number(sharpe.toFixed(3)),
    pareto_rank: 1,
    histogram: buildHistogram(payoffs, 12),
  };
}

export class SimulationEngine {
  private readonly store: KnowledgeStore;

  constructor(store: KnowledgeStore) {
    this.store = store;
  }

  runMonteCarlo(
    project: Project,
    candidates: StrategyCandidate[],
    options?: {
      trials?: number;
      seed?: number;
      opponent_aggression?: number;
      uncertainty_spread?: number;
      reserve_ratio?: number;
      custom_formula?: string;
    }
  ): ExperimentRecord {
    const trials = Math.max(200, Math.min(25_000, Math.round(options?.trials ?? 2500)));
    const seed = Math.round(options?.seed ?? 42);
    const opponent_aggression = Math.max(0, Math.min(1, options?.opponent_aggression ?? 0.5));
    const uncertainty_spread = Math.max(0.05, Math.min(0.8, options?.uncertainty_spread ?? 0.25));
    const reserve_ratio = Math.max(0, Math.min(0.5, options?.reserve_ratio ?? 0.2));
    const custom_formula = options?.custom_formula?.trim() || undefined;

    let formulaCheck: { expression: string; sample_value: number } | undefined;
    if (custom_formula) {
      const sample = evaluateSafePayoffExpression(custom_formula, {
        p: 0.6,
        reward: 1.2,
        risk: 1.0,
        aggression: opponent_aggression,
        reserve: reserve_ratio,
        robustness: 0.75,
        won: 1,
      });
      formulaCheck = { expression: custom_formula, sample_value: Number(sample.toFixed(4)) };
    }

    const rawSummaries = candidates.map((cand) =>
      simulateCandidate(cand, {
        trials,
        seed,
        opponent_aggression,
        uncertainty_spread,
        reserve_ratio,
        custom_formula,
      })
    );

    const summaries = computeParetoRanks(rawSummaries);
    const paretoFrontierIds = summaries
      .filter((s) => s.pareto_rank === 1)
      .map((s) => s.candidate_id);

    for (const s of summaries) {
      const cand = candidates.find((c) => c.id === s.candidate_id);
      if (cand) {
        cand.simulated_win_rate = s.win_rate;
        cand.pareto_rank = s.pareto_rank;
        this.store.saveCandidate(cand);
      }
    }

    const sweepAgg = [0.2, 0.5, 0.85];
    const sweepUnc = [0.1, 0.3, 0.55];
    const sensitivity: SensitivityPoint[] = [];

    for (const ag of sweepAgg) {
      for (const un of sweepUnc) {
        let best: CandidateSimSummary | null = null;
        for (const cand of candidates) {
          const res = simulateCandidate(cand, {
            trials: 400,
            seed: seed + Math.round(ag * 100 + un * 1000),
            opponent_aggression: ag,
            uncertainty_spread: un,
            reserve_ratio,
            custom_formula,
          });
          if (!best || res.mean_payoff > best.mean_payoff) {
            best = res;
          }
        }
        if (best) {
          sensitivity.push({
            aggression: ag,
            uncertainty: un,
            best_candidate_id: best.candidate_id,
            best_candidate_title: best.title,
            best_win_rate: best.win_rate,
            best_mean_payoff: best.mean_payoff,
          });
        }
      }
    }

    const leader = [...summaries].sort((a, b) => b.mean_payoff - a.mean_payoff)[0];
    const inputsPayload = {
      trials,
      seed,
      opponent_aggression,
      uncertainty_spread,
      reserve_ratio,
      custom_formula,
    };
    const codeOrFormulaHash = sha256(
      JSON.stringify({ engine: 'mulberry32-mc-v2', inputs: inputsPayload, candidates: candidates.map((c) => ({ id: c.id, p: c.expected_success_prob, r: c.expected_reward, rob: c.robustness_score, cr: c.critiques.length })) })
    ).slice(0, 16);

    const exp: ExperimentRecord = {
      id: newId('exp'),
      project_id: project.id,
      research_question:
        'Which strategy candidate lies on the non-dominated Pareto frontier under adversarial uncertainty?',
      hypothesis: leader
        ? `'${leader.title}' achieves superior expected payoff with bounded tail drawdown.`
        : 'Baseline stochastic evaluation.',
      method: `Deterministic Seeded Monte Carlo (${trials.toLocaleString()} trials/candidate, Mulberry32 PRNG) + Pareto Sorting + 3x3 Sensitivity Sweep`,
      code_or_formula_hash: codeOrFormulaHash,
      runtime_env_fingerprint: `node-${process.version}-mc-v2`,
      inputs: inputsPayload,
      assumptions: [
        'Independent draws with normally distributed uncertainty shock around effective probability',
        'Critique count applies bounded operational execution drag (-0.025/critique, capped at -0.18)',
        'Reserve ratio cushions downside tail loss at a proportional ceiling discount',
      ],
      results: {
        candidates: summaries,
        sensitivity,
        pareto_frontier_ids: paretoFrontierIds,
        formula_check: formulaCheck,
      },
      limitations: [
        'Single-stage stochastic approximation does not model multi-round adaptive learning by opponents',
        'Parameter estimates depend on upstream evidence reliability and model calibration',
      ],
      seed,
      strategic_implications: leader
        ? `'${leader.title}' leads mean payoff (${leader.mean_payoff}) with ${(leader.win_rate * 100).toFixed(1)}% win rate, P10 ${leader.p10}, drawdown ${leader.max_drawdown}. Pareto frontier size: ${paretoFrontierIds.length}/${summaries.length}.`
        : 'No candidates evaluated.',
      verified_computationally: true,
      created_at: new Date().toISOString(),
    };

    this.store.saveExperiment(exp);
    this.store.logActivity({
      project_id: project.id,
      category: 'simulation_completed',
      severity: 'info',
      actor: 'system',
      message: `Monte Carlo run ${exp.id} (${trials} trials, seed ${seed}, hash ${codeOrFormulaHash}) completed. Pareto frontier: ${paretoFrontierIds.length}.`,
      linked_entity_type: 'experiment',
      linked_entity_id: exp.id,
    });
    return exp;
  }
}
