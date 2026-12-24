import type {
  DeadlineEntry,
  EvidenceFinding,
  ExecutionParameter,
  ExperimentRecord,
  FinancialJustification,
  MasterStrategy,
  OpponentResponseEntry,
  Project,
  QualityGateCheck,
  QualityGateReport,
  ReadinessStatus,
  RiskTolerance,
  StrategicClaim,
  StrategyCandidate,
  StrategyCritique,
  TemporalIntegrityReport,
} from '../types.ts';
import { PromptStore } from './prompts.ts';
import { assessCandidateCompliance, extractDatesFromText } from './research.ts';
import type { IntelligenceRouter } from './router.ts';
import { KnowledgeStore, newId } from './store.ts';

export const MIN_CRITIQUES_PER_CANDIDATE = 3;
const ALL_ATTACK_VECTORS: NonNullable<StrategyCritique['attack_vector']>[] = [
  'rule_exploit',
  'opponent_counter',
  'assumption_collapse',
  'tail_risk',
  'execution_friction',
  'proxy_gaming',
  'staleness',
];

const CANDIDATE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    archetype: { type: 'string' },
    approach_summary: { type: 'string' },
    execution_configuration: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          value: { type: 'string' },
          unit: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['key', 'value', 'rationale'],
      },
    },
    assumptions: { type: 'array', items: { type: 'string' } },
    tactical_steps: { type: 'array', items: { type: 'string' } },
    expected_success_prob: { type: 'number' },
    expected_reward: { type: 'number' },
    robustness_score: { type: 'number' },
  },
  required: [
    'title',
    'archetype',
    'approach_summary',
    'execution_configuration',
    'assumptions',
    'tactical_steps',
    'expected_success_prob',
    'expected_reward',
    'robustness_score',
  ],
};

const CRITIQUE_SCHEMA = {
  type: 'object',
  properties: {
    critiques: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          attack_vector: {
            type: 'string',
            enum: [
              'rule_exploit',
              'opponent_counter',
              'assumption_collapse',
              'tail_risk',
              'execution_friction',
              'proxy_gaming',
              'staleness',
            ],
          },
          severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
          weakness: { type: 'string' },
          exploit_scenario: { type: 'string' },
          mitigation: { type: 'string' },
        },
        required: ['attack_vector', 'severity', 'weakness', 'exploit_scenario', 'mitigation'],
      },
    },
  },
  required: ['critiques'],
};

const MASTER_SCHEMA = {
  type: 'object',
  properties: {
    executive_overview: { type: 'string' },
    competition_analysis: { type: 'string' },
    recommended_approach: { type: 'string' },
    tradeoff_analysis: { type: 'string' },
    detailed_strategy: { type: 'string' },
    opponent_analysis: { type: 'string' },
    decision_tree: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          condition: { type: 'string' },
          action: { type: 'string' },
          metric_trigger: { type: 'string' },
        },
        required: ['condition', 'action', 'metric_trigger'],
      },
    },
    tactical_instructions: { type: 'array', items: { type: 'string' } },
    contingencies: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          trigger: { type: 'string' },
          response: { type: 'string' },
          priority: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
        required: ['trigger', 'response', 'priority'],
      },
    },
    risks_and_weaknesses: { type: 'array', items: { type: 'string' } },
    unresolved_uncertainties: { type: 'array', items: { type: 'string' } },
    reassessment_triggers: { type: 'array', items: { type: 'string' } },
    recalculated_timeline: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phase: { type: 'string' },
          target_date: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['phase', 'target_date', 'rationale'],
      },
    },
    financial_justifications: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          recommendation: { type: 'string' },
          metric_or_amount: { type: 'string' },
          calculation: { type: 'string' },
          assumptions: { type: 'array', items: { type: 'string' } },
          alternatives_considered: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                option: { type: 'string' },
                expected_value: { type: 'string' },
                why_rejected: { type: 'string' },
              },
              required: ['option', 'expected_value', 'why_rejected'],
            },
          },
          sensitivity_analysis: {
            type: 'object',
            properties: {
              downside_case: { type: 'string' },
              base_case: { type: 'string' },
              upside_case: { type: 'string' },
              key_driver: { type: 'string' },
            },
            required: ['downside_case', 'base_case', 'upside_case', 'key_driver'],
          },
        },
        required: [
          'recommendation',
          'metric_or_amount',
          'calculation',
          'assumptions',
          'alternatives_considered',
          'sensitivity_analysis',
        ],
      },
    },
    opponent_responses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          competitor: { type: 'string' },
          documented_capability: { type: 'string' },
          incentive: { type: 'string' },
          plausible_response: { type: 'string' },
          counter_move: { type: 'string' },
        },
        required: [
          'competitor',
          'documented_capability',
          'incentive',
          'plausible_response',
          'counter_move',
        ],
      },
    },
  },
  required: [
    'executive_overview',
    'competition_analysis',
    'recommended_approach',
    'tradeoff_analysis',
    'detailed_strategy',
    'opponent_analysis',
    'decision_tree',
    'tactical_instructions',
    'contingencies',
    'risks_and_weaknesses',
    'unresolved_uncertainties',
    'reassessment_triggers',
  ],
};

function safeJsonParse<T>(raw: string): T {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : withoutThink).trim();
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as T;
    }
    throw new Error(`Model did not return valid JSON (preview: ${candidate.slice(0, 120)})`);
  }
}

function asStringArray(value: unknown, fallback: string[] = []): string[] {
  return Array.isArray(value)
    ? value.map((v) => String(v).trim()).filter(Boolean)
    : fallback;
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDaysUtc(targetIso: string, refIso: string): number {
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const [ry, rm, rd] = refIso.split('-').map(Number);
  const tMs = Date.UTC(ty, tm - 1, td);
  const rMs = Date.UTC(ry, rm - 1, rd);
  return Math.round((tMs - rMs) / (1000 * 60 * 60 * 24));
}

function extractContextSnippet(text: string, needle: string): string {
  const idx = text.toLowerCase().indexOf(needle.toLowerCase());
  if (idx < 0) return needle;
  const start = Math.max(0, idx - 36);
  const end = Math.min(text.length, idx + needle.length + 36);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

export function formatCompetitorContext(project: Project): string {
  if (project.competitor_profiles && project.competitor_profiles.length > 0) {
    return (
      `Documented Competitor Profiles (${project.competitor_profiles.length} real opponent(s)):\n` +
      project.competitor_profiles
        .map((cp) => {
          const urls = cp.evidence_urls?.length ? ` | Sources: ${cp.evidence_urls.join(', ')}` : '';
          return `- ${cp.name} [${cp.threat_level} threat] | Capabilities: ${cp.capabilities.join(', ') || 'not documented'} | Incentives: ${cp.incentives || 'not documented'} | Likely responses: ${cp.likely_responses.join(', ') || 'not documented'}${urls}`;
        })
        .join('\n')
    );
  }
  if (project.competitors.length > 0) {
    return `Named Competitors (profiles incomplete — document capabilities, incentives, and likely responses): ${project.competitors.join(', ')}`;
  }
  return 'Competitors: No documented competitor profiles provided yet. Avoid generic hypothetical opponents; identify real named competitors, their documented capabilities, incentives, and plausible responses.';
}

export function analyzeTemporalIntegrity(
  project: Project,
  evidence: EvidenceFinding[],
  tacticalSteps: string[],
  decisionTree: Array<{ condition: string; action: string; metric_trigger: string }>,
  contingencies: Array<{ trigger: string; response: string; priority: 'high' | 'medium' | 'low' }>,
  referenceDate?: string
): TemporalIntegrityReport {
  const refDate =
    referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
      ? referenceDate
      : new Date().toISOString().slice(0, 10);

  const byIso = new Map<string, { label: string; source: string; inActiveStrategy: boolean }>();
  const HISTORICAL_RE =
    /\b(expired|past|prior|superseded|replaced|former|historical|rejected|deprecated|previous|archive|last year)\b/i;

  const scanText = (text: string, source: string, isStrategy: boolean) => {
    if (!text) return;
    for (const found of extractDatesFromText(text)) {
      const snippet = extractContextSnippet(text, found.raw);
      const isRejectedRef = HISTORICAL_RE.test(snippet);
      const existing = byIso.get(found.iso);
      const activeFlag = isStrategy && !isRejectedRef;
      if (!existing) {
        byIso.set(found.iso, {
          label: snippet.length > 88 ? `${snippet.slice(0, 85)}...` : snippet,
          source,
          inActiveStrategy: activeFlag,
        });
      } else if (activeFlag) {
        existing.inActiveStrategy = true;
      }
    }
  };

  scanText(project.description, 'project_description', false);
  scanText(project.rules_text, 'project_rules', false);
  scanText(project.additional_context, 'additional_context', false);
  for (const c of project.constraints) scanText(c, 'project_constraints', false);
  for (const ev of evidence) {
    if (ev.expires_at) {
      const expIso = ev.expires_at.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(expIso) && !byIso.has(expIso)) {
        byIso.set(expIso, {
          label: `Evidence expiry (${ev.id}): ${ev.finding.slice(0, 60)}`,
          source: `evidence:${ev.id}`,
          inActiveStrategy: false,
        });
      }
    }
    scanText(ev.finding, `evidence:${ev.id}`, false);
  }

  for (const step of tacticalSteps) scanText(step, 'master_strategy_step', true);
  for (const node of decisionTree) {
    scanText(`${node.condition} ${node.action} ${node.metric_trigger}`, 'decision_tree', true);
  }
  for (const ct of contingencies) {
    scanText(`${ct.trigger} ${ct.response}`, 'contingency', true);
  }

  const expired: DeadlineEntry[] = [];
  const upcoming: DeadlineEntry[] = [];
  let activeExpiredCount = 0;

  for (const [iso, info] of Array.from(byIso.entries()).sort(([a], [b]) => a.localeCompare(b))) {
    const days = diffDaysUtc(iso, refDate);
    if (days < 0) {
      if (info.inActiveStrategy) activeExpiredCount += 1;
      expired.push({
        label: info.label,
        date: iso,
        status: 'expired',
        source: info.source,
        days_from_today: days,
        action_taken: info.inActiveStrategy
          ? 'FLAGGED: active strategy step references past date; must be replaced.'
          : 'Rejected expired reference date and recalculated schedule from today.',
      });
    } else {
      upcoming.push({
        label: info.label,
        date: iso,
        status: days <= 14 ? 'due_soon' : 'upcoming',
        source: info.source,
        days_from_today: days,
        action_taken: days <= 14 ? 'Prioritized in near-term execution window.' : 'Scheduled as future milestone.',
      });
    }
  }

  const earliestUpcoming = upcoming[0]?.days_from_today;
  const horizonDays =
    typeof earliestUpcoming === 'number' && earliestUpcoming > 0 && earliestUpcoming < 45
      ? earliestUpcoming
      : 30;

  const p1 = 0;
  const p2 = Math.max(1, Math.min(7, Math.round(horizonDays * 0.25)));
  const p3 = Math.max(p2 + 1, Math.min(14, Math.round(horizonDays * 0.55)));
  const p4 = Math.max(p3 + 1, horizonDays);

  const recalculated_timeline: TemporalIntegrityReport['recalculated_timeline'] = [
    {
      phase: 'Phase 1 · Baseline & Gap Closure',
      target_date: addDaysIso(refDate, p1),
      rationale: `Anchored to current date (${refDate}); confirm rules, competitor profiles, and close unsupported numbers.`,
    },
    {
      phase: 'Phase 2 · Pilot Execution & Calibration',
      target_date: addDaysIso(refDate, p2),
      rationale: 'Launch initial allocation/actions under current constraints and capture early outcome signals.',
    },
    {
      phase: 'Phase 3 · Mid-Window Red-Team Review',
      target_date: addDaysIso(refDate, p3),
      rationale: 'Compare actual vs. modeled variance, update opponent response matrix, and execute contingency pivots if triggered.',
    },
    {
      phase: 'Phase 4 · Full Execution & Outcome Logging',
      target_date: addDaysIso(refDate, p4),
      rationale: upcoming[0]
        ? `Aligned ahead of upcoming deadline (${upcoming[0].date}).`
        : 'Default 30-day reassessment horizon from today; log actual outcome for Brier calibration.',
    },
  ];

  const status: TemporalIntegrityReport['status'] =
    activeExpiredCount > 0 ? 'fail' : expired.length > 0 ? 'warn' : 'pass';

  const summary =
    activeExpiredCount > 0
      ? `Reference date ${refDate}: ${activeExpiredCount} active strategy step(s) still cite expired date(s); revise immediately.`
      : expired.length > 0
        ? `Reference date ${refDate}: ${expired.length} expired source date(s) rejected and schedule recalculated from today (${upcoming.length} upcoming).`
        : `Reference date ${refDate}: all timeline dates are feasible (${upcoming.length} upcoming milestone(s) tracked).`;

  return {
    reference_date: refDate,
    expired_deadlines: expired,
    upcoming_deadlines: upcoming,
    recalculated_timeline,
    status,
    summary,
  };
}

function normalizeCritiqueKey(weakness: string): string {
  return weakness
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

function filterMeaningfulCritiques(
  raw: Array<{
    attack_vector?: StrategyCritique['attack_vector'];
    severity?: StrategyCritique['severity'];
    weakness?: string;
    exploit_scenario?: string;
    mitigation?: string;
  }>,
  round: NonNullable<StrategyCritique['critic_round']>,
  existingKeys = new Set<string>()
): StrategyCritique[] {
  const out: StrategyCritique[] = [];
  for (const c of raw) {
    const weakness = String(c.weakness ?? '').trim();
    if (weakness.length < 18) continue;
    const key = normalizeCritiqueKey(weakness);
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    out.push({
      id: newId('crt'),
      critic_route: round === 'round_2_independent_disproof' ? 'red-team-disproof-r2' : 'red-team-critic',
      attack_vector:
        c.attack_vector && ALL_ATTACK_VECTORS.includes(c.attack_vector)
          ? c.attack_vector
          : 'opponent_counter',
      severity:
        c.severity === 'low' || c.severity === 'medium' || c.severity === 'high' || c.severity === 'critical'
          ? c.severity
          : 'medium',
      weakness,
      exploit_scenario: String(c.exploit_scenario ?? '').trim(),
      mitigation: String(c.mitigation ?? '').trim(),
      status: 'open',
      critic_round: round,
      independent_attempt: true,
    });
  }
  return out;
}

function buildFallbackFinancialJustification(
  winner: StrategyCandidate,
  sortedCandidates: StrategyCandidate[],
  experiment: ExperimentRecord
): FinancialJustification {
  const winnerSim = experiment.results.candidates.find((s) => s.candidate_id === winner.id);
  const runners = sortedCandidates.filter((c) => c.id !== winner.id);
  const primaryParam = winner.execution_configuration?.[0];
  const winRate = winnerSim?.win_rate ?? winner.expected_success_prob;
  const meanPayoff = winnerSim?.mean_payoff ?? winner.expected_reward * winRate;
  const p10 = winnerSim?.p10 ?? meanPayoff - 0.5;
  const p50 = winnerSim?.p50 ?? meanPayoff;
  const p90 = winnerSim?.p90 ?? meanPayoff + 0.5;
  const maxDd = winnerSim?.max_drawdown ?? -0.4;

  return {
    recommendation: primaryParam
      ? `Adopt "${winner.title}" with ${primaryParam.key} = ${primaryParam.value}${primaryParam.unit ? ` ${primaryParam.unit}` : ''}`
      : `Allocate primary resources to "${winner.title}" (${winner.risk_tolerance} risk profile)`,
    metric_or_amount: `EV = ${meanPayoff.toFixed(3)} · Win rate ${(winRate * 100).toFixed(1)}%`,
    calculation: `composite = 0.35 * ${winRate.toFixed(3)} (sim_win_rate) + 0.25 * ${winner.expected_success_prob.toFixed(3)} (prior_prob) + 0.30 * ${winner.robustness_score.toFixed(3)} (robustness) - critique_penalty = ${winner.composite_score.toFixed(4)} (${experiment.inputs.trials.toLocaleString()} seeded Monte Carlo trials).`,
    assumptions: [
      `Seeded simulation opponent aggression=${experiment.inputs.opponent_aggression}, uncertainty spread=${experiment.inputs.uncertainty_spread}, reserve ratio=${experiment.inputs.reserve_ratio}.`,
      `Max modeled drawdown=${maxDd.toFixed(3)} under current rule constraints.`,
      ...(winner.assumptions.slice(0, 2)),
    ],
    alternatives_considered:
      runners.length > 0
        ? runners.map((r) => {
            const sim = experiment.results.candidates.find((s) => s.candidate_id === r.id);
            const ev = sim ? sim.mean_payoff.toFixed(3) : (r.expected_reward * r.expected_success_prob).toFixed(3);
            const wr = sim ? `${(sim.win_rate * 100).toFixed(1)}%` : `${(r.expected_success_prob * 100).toFixed(1)}%`;
            return {
              option: r.title,
              expected_value: `EV ${ev} (${wr} win rate, score ${r.composite_score.toFixed(3)})`,
              why_rejected: `Lower composite score (${r.composite_score.toFixed(3)} vs. ${winner.composite_score.toFixed(3)}) after robustness and critique penalties.`,
            };
          })
        : [
            {
              option: 'Unchanged status quo / passive baseline',
              expected_value: 'Lower expected payoff under active competition',
              why_rejected: 'Does not capture identified strategic edge or downside hedges.',
            },
          ],
    sensitivity_analysis: {
      downside_case: `P10 payoff ${p10.toFixed(3)} (max drawdown ${maxDd.toFixed(3)})`,
      base_case: `P50 median ${p50.toFixed(3)} / mean ${meanPayoff.toFixed(3)}`,
      upside_case: `P90 payoff ${p90.toFixed(3)}`,
      key_driver:
        'Opponent aggression and uncertainty spread (verify against live outcomes after initial execution window).',
    },
    source: 'simulation_derived',
  };
}

function buildFallbackOpponentResponses(project: Project): OpponentResponseEntry[] {
  if (project.competitor_profiles && project.competitor_profiles.length > 0) {
    return project.competitor_profiles.map((cp) => ({
      competitor: `${cp.name} (${cp.threat_level} threat)`,
      documented_capability: cp.capabilities.join('; ') || 'Not yet documented',
      incentive: cp.incentives || 'Protect share / maximize competition payoff',
      plausible_response: cp.likely_responses.join('; ') || 'Mirror or counter primary tactic',
      counter_move: `Pre-commit contingency monitoring for ${cp.name}'s stated response; update profile after first round.`,
    }));
  }
  return project.competitors.map((name) => ({
    competitor: name,
    documented_capability: 'Needs documented profile in Research > Competitor Profiles',
    incentive: 'Not yet documented',
    plausible_response: 'Adaptive counter-positioning against leading strategy',
    counter_move: `Document ${name}'s capabilities and incentives to enable sharper counter-planning.`,
  }));
}


export class StrategicReasoningEngine {
  private readonly store: KnowledgeStore;
  private readonly router: IntelligenceRouter;
  private readonly prompts: PromptStore;

  constructor(store: KnowledgeStore, router: IntelligenceRouter, prompts?: PromptStore) {
    this.store = store;
    this.router = router;
    this.prompts = prompts ?? new PromptStore();
  }

  async generateIndependentCandidates(
    project: Project,
    version: number
  ): Promise<StrategyCandidate[]> {
    const evidence = this.store.listEvidence(project.id);
    const officialRules = evidence.filter((e) => e.epistemic_class === 'official_rule');
    const outcomes = this.store.listOutcomes(project.id);
    const evidenceText =
      evidence.length > 0
        ? evidence
            .slice(0, 10)
            .map(
              (e) =>
                `- [${e.id} | ${e.verification_status}/${e.epistemic_class}] ${e.finding} (source: ${e.source})`
            )
            .join('\n')
        : 'No external evidence gathered yet; reason from first principles and stated rules.';

    const outcomeText =
      outcomes.length > 0
        ? `\nPrior actual outcome feedback (adapt strategy to reduce these prediction errors):\n` +
          outcomes
            .slice(0, 5)
            .map(
              (o) =>
                `- v${o.strategy_version} [${o.attribution_tag ?? 'untagged'}]: Predicted "${o.predicted_outcome}" -> Actual "${o.actual_outcome}". Notes: ${o.prediction_error_notes}`
            )
            .join('\n')
        : '';

    const blueprints: Array<{
      risk: RiskTolerance;
      lens: string;
      routeLabel: string;
    }> = [
      {
        risk: 'low',
        lens: this.prompts.resolve('lens_minimax'),
        routeLabel: 'strategy-architect (minimax)',
      },
      {
        risk: 'moderate',
        lens: this.prompts.resolve('lens_bayesian_ev'),
        routeLabel: 'strategy-architect (bayesian-ev)',
      },
      {
        risk: 'high',
        lens: this.prompts.resolve('lens_asymmetric'),
        routeLabel: 'strategy-architect (asymmetric)',
      },
    ];

    const today = new Date().toISOString().slice(0, 10);
    const temporalPreview = analyzeTemporalIntegrity(project, evidence, [], [], [], today);
    const temporalNote =
      temporalPreview.expired_deadlines.length > 0
        ? `Current Date: ${today}. EXPIRED DATES TO REJECT (do NOT propose steps targeting these past dates): ${temporalPreview.expired_deadlines.map((d) => d.date).join(', ')}. Anchor all timelines from ${today} forward.`
        : `Current Date: ${today}. Anchor all proposed milestones and deadlines from ${today} forward.`;
    const competitorContext = formatCompetitorContext(project);

    const generated: StrategyCandidate[] = [];
    for (let idx = 0; idx < blueprints.length; idx++) {
      const bp = blueprints[idx];
      if (idx > 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
      const res = await this.router.invoke({
        task_id: `${project.id}_v${version}_gen_${idx}`,
        project_id: project.id,
        endpoint_id: 'strategy-architect',
        profile: 'extended',
        system_instruction: this.prompts.resolve('strategy_architect', { lens: bp.lens }),
        input: [
          temporalNote,
          `Competition: ${project.name}`,
          `Integrity Mode: ${project.integrity_mode ?? 'standard'}`,
          `Description: ${project.description}`,
          project.rules_text ? `Official Rules:\n${project.rules_text}` : '',
          project.constraints.length ? `Constraints: ${project.constraints.join('; ')}` : '',
          competitorContext,
          project.objectives.length
            ? `Objectives: ${project.objectives.map((o) => `${o.direction} ${o.name} (${o.metric}, weight ${o.weight}${o.is_proxy ? ', PROXY METRIC' : ''})`).join('; ')}`
            : '',
          `Evidence base:\n${evidenceText}`,
          outcomeText,
          `Required risk_tolerance: "${bp.risk}". Provide realistic numeric priors: expected_success_prob in [0.25, 0.90], expected_reward in [0.6, 2.5], robustness_score in [0.35, 0.95].`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        json_schema: CANDIDATE_SCHEMA,
      });

      const parsed = safeJsonParse<{
        title: string;
        archetype: string;
        approach_summary: string;
        execution_configuration: ExecutionParameter[];
        assumptions: string[];
        tactical_steps: string[];
        expected_success_prob: number;
        expected_reward: number;
        robustness_score: number;
      }>(res.text);

      const candidate: StrategyCandidate = {
        id: newId('strat'),
        project_id: project.id,
        version,
        author_route: bp.routeLabel,
        model_name: res.model_name,
        title: String(parsed.title || `${bp.risk} risk strategy`),
        archetype: String(parsed.archetype || bp.routeLabel),
        approach_summary: String(parsed.approach_summary || 'Generated competitive approach.'),
        execution_configuration: Array.isArray(parsed.execution_configuration)
          ? parsed.execution_configuration
          : [],
        assumptions: asStringArray(parsed.assumptions),
        risk_tolerance: bp.risk,
        tactical_steps: asStringArray(parsed.tactical_steps),
        expected_success_prob: Math.max(
          0.15,
          Math.min(0.92, Number(parsed.expected_success_prob) || 0.55)
        ),
        expected_reward: Math.max(0.4, Math.min(3.0, Number(parsed.expected_reward) || 1.1)),
        robustness_score: Math.max(0.2, Math.min(0.95, Number(parsed.robustness_score) || 0.65)),
        composite_score: 0,
        critiques: [],
        created_at: new Date().toISOString(),
      };

      candidate.compliance_assessment = assessCandidateCompliance(
        project,
        candidate,
        officialRules
      );
      generated.push(candidate);
    }

    this.store.replaceCandidatesForVersion(project.id, version, generated);
    return generated;
  }

  async crossExamineCandidates(
    project: Project,
    candidates: StrategyCandidate[]
  ): Promise<StrategyCandidate[]> {
    const hasProxy = project.objectives.some((o) => o.is_proxy);
    const today = new Date().toISOString().slice(0, 10);
    const competitorContext = formatCompetitorContext(project);

    const criticSysPrompt = this.prompts.resolve('red_team_critic', {
      proxy_note: hasProxy ? ' Audit explicitly for Goodhart proxy-metric gaming risks.' : '',
    });

    const invokeCritic = async (
      taskId: string,
      cand: StrategyCandidate,
      extraInstruction: string,
      round: NonNullable<StrategyCritique['critic_round']>,
      seenKeys: Set<string>
    ): Promise<StrategyCritique[]> => {
      const res = await this.router.invoke({
        task_id: taskId,
        project_id: project.id,
        endpoint_id: 'red-team-critic',
        profile: 'extended',
        system_instruction: `${criticSysPrompt}\n${extraInstruction}`.trim(),
        input: [
          `Current Date: ${today}`,
          `Competition: ${project.name}`,
          competitorContext,
          `Candidate Strategy: ${cand.title} (${cand.risk_tolerance} risk)`,
          `Approach: ${cand.approach_summary}`,
          `Parameters: ${(cand.execution_configuration ?? []).map((p) => `${p.key}=${p.value}${p.unit ? ' ' + p.unit : ''}`).join(', ') || 'n/a'}`,
          `Assumptions: ${cand.assumptions.join(' | ')}`,
          `Tactical steps: ${cand.tactical_steps.join(' | ')}`,
        ].join('\n\n'),
        json_schema: CRITIQUE_SCHEMA,
      });

      const parsed = safeJsonParse<{
        critiques: Array<{
          attack_vector?: StrategyCritique['attack_vector'];
          severity?: StrategyCritique['severity'];
          weakness?: string;
          exploit_scenario?: string;
          mitigation?: string;
        }>;
      }>(res.text);

      return filterMeaningfulCritiques(
        Array.isArray(parsed.critiques) ? parsed.critiques : [],
        round,
        seenKeys
      );
    };

    // Round 1: independent sequential critique pass to stay cleanly inside provider TPM/RPM limits
    for (let idx = 0; idx < candidates.length; idx++) {
      const cand = candidates[idx];
      if (idx > 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
      const seenKeys = new Set<string>();
      const round1 = await invokeCritic(
        `${project.id}_v${cand.version}_crit_${cand.id}`,
        cand,
        `Produce at least ${MIN_CRITIQUES_PER_CANDIDATE} distinct, concrete critiques covering different attack vectors.`,
        'round_1_general',
        seenKeys
      );

      let allCritiques = [...round1];
      if (allCritiques.length < MIN_CRITIQUES_PER_CANDIDATE) {
        const usedVectors = new Set(allCritiques.map((c) => c.attack_vector));
        const unusedVectors = ALL_ATTACK_VECTORS.filter((v) => !usedVectors.has(v));
        const deficit = MIN_CRITIQUES_PER_CANDIDATE - allCritiques.length;
        const retry = await invokeCritic(
          `${project.id}_v${cand.version}_crit_retry_${cand.id}`,
          cand,
          `Previous critique count was below the minimum of ${MIN_CRITIQUES_PER_CANDIDATE}. Provide ${deficit + 1} NEW distinct critiques targeting unused attack vectors (${unusedVectors.join(', ')}) and avoid repeating: ${allCritiques.map((c) => c.weakness.slice(0, 60)).join(' | ')}.`,
          'round_1_general',
          seenKeys
        );
        allCritiques = [...allCritiques, ...retry];
      }

      cand.critiques = allCritiques;
      this.store.saveCandidate(cand);
    }

    // Round 2: independent disproof pass specifically on the leading candidate
    if (candidates.length > 0) {
      const priorRanked = [...candidates].sort((a, b) => {
        const scoreA = 0.45 * a.expected_success_prob + 0.35 * a.robustness_score + 0.2 * (a.expected_reward / 3);
        const scoreB = 0.45 * b.expected_success_prob + 0.35 * b.robustness_score + 0.2 * (b.expected_reward / 3);
        return scoreB - scoreA;
      });
      const leader = priorRanked[0];
      const seenKeys = new Set(leader.critiques.map((c) => normalizeCritiqueKey(c.weakness)));
      const usedVectors = new Set(leader.critiques.map((c) => c.attack_vector));
      const freshVectors = ALL_ATTACK_VECTORS.filter((v) => !usedVectors.has(v));

      try {
        const disproof = await invokeCritic(
          `${project.id}_v${leader.version}_disproof_${leader.id}`,
          leader,
          `INDEPENDENT DISPROOF PASS: Assume "${leader.title}" FAILS catastrophically. Your sole job is to disprove it with 2 to 3 completely fresh failure modes using different attack vectors than Round 1 (prefer: ${freshVectors.length > 0 ? freshVectors.join(', ') : ALL_ATTACK_VECTORS.join(', ')}). Do NOT repeat earlier weaknesses: ${leader.critiques.map((c) => c.weakness.slice(0, 60)).join(' | ')}.`,
          'round_2_independent_disproof',
          seenKeys
        );
        if (disproof.length > 0) {
          leader.critiques = [...leader.critiques, ...disproof];
          this.store.saveCandidate(leader);
        }
      } catch {
        // Keep Round 1 critiques intact if optional Round 2 call hits a transient provider error
      }
    }

    return candidates;
  }

  evaluateQualityGates(
    project: Project,
    winner: StrategyCandidate,
    experiment: ExperimentRecord | undefined,
    master: Pick<
      MasterStrategy,
      | 'tactical_instructions'
      | 'decision_tree'
      | 'contingencies'
      | 'risks_and_weaknesses'
      | 'temporal_integrity'
      | 'financial_justifications'
      | 'opponent_responses'
    >,
    evidenceList: EvidenceFinding[],
    openContradictionsCount: number
  ): QualityGateReport {
    const checks: QualityGateCheck[] = [];

    // 1. Schema & Structural completeness
    const structOk =
      master.tactical_instructions.length >= 3 &&
      master.decision_tree.length >= 1 &&
      master.contingencies.length >= 1 &&
      (winner.execution_configuration?.length ?? 0) >= 1;
    checks.push({
      gate: 'schema_structural',
      label: 'Schema & Structural Completeness',
      status: structOk ? 'pass' : 'warn',
      detail: structOk
        ? `${master.tactical_instructions.length} procedures, ${master.decision_tree.length} decision nodes, ${master.contingencies.length} contingencies, ${winner.execution_configuration?.length ?? 0} concrete config params.`
        : 'Missing one or more execution-level configuration parameters or structural sections.',
      remediation: structOk ? undefined : 'Re-run strategy synthesis with complete execution parameters.',
    });

    // 2. Compliance Gate
    const comp = winner.compliance_assessment;
    const compStatus =
      comp?.status === 'violation'
        ? 'fail'
        : comp?.status === 'insufficient_rule_evidence' || comp?.status === 'conditional'
          ? 'warn'
          : 'pass';
    checks.push({
      gate: 'compliance',
      label: 'Rule & Acceptable-Use Compliance',
      status: compStatus,
      detail: comp?.summary ?? 'No compliance assessment attached.',
      remediation:
        compStatus === 'fail'
          ? 'Remove violating step(s) or re-optimize under strict rule constraints.'
          : compStatus === 'warn'
            ? 'Attach official competition rules in Research to complete verification.'
            : undefined,
    });

    // 3. Temporal Integrity Gate
    const temporal =
      master.temporal_integrity ??
      analyzeTemporalIntegrity(
        project,
        evidenceList,
        master.tactical_instructions,
        master.decision_tree,
        master.contingencies
      );
    checks.push({
      gate: 'temporal_integrity',
      label: 'Temporal Integrity & Feasible Timeline',
      status: temporal.status,
      detail: temporal.summary,
      remediation:
        temporal.status === 'fail'
          ? 'Replace active strategy references to expired dates with current/upcoming milestones.'
          : temporal.status === 'warn'
            ? 'Confirm recalculated milestone dates against current official schedule.'
            : undefined,
    });

    // 4. Evidence Provenance & Numerical Verification Gate
    const evidenceCount = evidenceList.length;
    const withUrls = evidenceList.filter((e) => /^https?:\/\//i.test(e.source.trim())).length;
    const withPubDates = evidenceList.filter((e) => Boolean(e.published_at)).length;
    const unsupportedNumericCount = evidenceList.filter(
      (e) => e.numerical_assumption_status === 'unsupported_assumption'
    ).length;
    const provStatus: QualityGateCheck['status'] =
      evidenceCount === 0
        ? 'warn'
        : unsupportedNumericCount > 0 || (withUrls > 0 && withPubDates === 0)
          ? 'warn'
          : 'pass';
    checks.push({
      gate: 'provenance',
      label: 'Evidence Provenance & Numeric Claims',
      status: provStatus,
      detail:
        evidenceCount >= 1
          ? `${evidenceCount} record(s) (${withUrls} URL-sourced, ${withPubDates} dated, ${unsupportedNumericCount} unsupported numeric assumption(s)).`
          : 'No external/rulebook evidence records linked yet; relying on stated prompt inputs.',
      remediation:
        evidenceCount === 0
          ? 'Run Grounded Research or manually ingest official rules to raise confidence.'
          : unsupportedNumericCount > 0
            ? 'Verify citations or add authoritative URLs for flagged unsupported numerical assumptions.'
            : withUrls > 0 && withPubDates === 0
              ? 'Add publication dates to URL-sourced evidence for freshness verification.'
              : undefined,
    });

    // 5. Quantitative Verification & Financial Justification Gate
    const quantVerified = Boolean(experiment?.verified_computationally);
    const justifications = master.financial_justifications ?? [];
    const hasCompleteJustification =
      justifications.length >= 1 &&
      justifications.every(
        (j) =>
          Boolean(j.calculation?.trim()) &&
          j.assumptions.length >= 1 &&
          j.alternatives_considered.length >= 1 &&
          Boolean(j.sensitivity_analysis?.downside_case && j.sensitivity_analysis?.upside_case)
      );
    const anyModelDerived = justifications.some((j) => j.source === 'model');
    const quantStatus: QualityGateCheck['status'] = !quantVerified
      ? 'fail'
      : !hasCompleteJustification || !anyModelDerived
        ? 'warn'
        : 'pass';
    checks.push({
      gate: 'quantitative',
      label: 'Quantitative & Financial Justification',
      status: quantStatus,
      detail: !quantVerified
        ? 'No verified simulation experiment covers the winning candidate.'
        : hasCompleteJustification
          ? `Verified via ${experiment!.inputs.trials.toLocaleString()} seeded trials; ${justifications.length} justification(s) with calculation, assumptions, alternatives & sensitivity (${anyModelDerived ? 'model + sim' : 'simulation-derived fallback'}).`
          : `Verified via ${experiment!.inputs.trials.toLocaleString()} seeded trials, but financial justification details are incomplete.`,
      remediation: !quantVerified
        ? 'Run Monte Carlo Simulation in Strategy Lab.'
        : quantStatus === 'warn'
          ? 'Re-run arbitration to generate full model-backed financial justifications.'
          : undefined,
    });

    // 6. Adversarial Red-Team Gate
    const critCount = winner.critiques.filter((c) => c.severity === 'critical').length;
    const highCount = winner.critiques.filter((c) => c.severity === 'high').length;
    const distinctVectors = new Set(winner.critiques.map((c) => c.attack_vector ?? 'general')).size;
    const hasRound2 = winner.critiques.some(
      (c) => c.critic_round === 'round_2_independent_disproof'
    );
    const belowMinimum = winner.critiques.length < MIN_CRITIQUES_PER_CANDIDATE;
    const advStatus: QualityGateCheck['status'] =
      critCount > 0 || belowMinimum
        ? 'fail'
        : distinctVectors < 2 || highCount > 0 || !hasRound2
          ? 'warn'
          : 'pass';
    checks.push({
      gate: 'adversarial',
      label: 'Adversarial Red-Team Pressure',
      status: advStatus,
      detail: belowMinimum
        ? `Only ${winner.critiques.length}/${MIN_CRITIQUES_PER_CANDIDATE} minimum meaningful critiques recorded on the leading strategy.`
        : critCount > 0
          ? `${critCount} critical and ${highCount} high-severity open critique(s) across ${winner.critiques.length} total (${distinctVectors} vector(s), R2 disproof: ${hasRound2 ? 'yes' : 'no'}).`
          : `${winner.critiques.length} distinct critique(s) across ${distinctVectors} attack vector(s) (R2 independent disproof: ${hasRound2 ? 'yes' : 'no'}${highCount > 0 ? `, ${highCount} high-severity mitigated` : ''}).`,
      remediation:
        belowMinimum
          ? `Re-run Strategy Lab to ensure at least ${MIN_CRITIQUES_PER_CANDIDATE} distinct adversarial critiques.`
          : critCount > 0
            ? 'Review critical exploit scenario in Strategy Lab and re-optimize or override with rationale.'
            : !hasRound2
              ? 'Run a fresh optimization pass to trigger the Round-2 independent disproof attempt on the leader.'
              : undefined,
    });

    // 7. Competitive Realism Gate
    const profiles = project.competitor_profiles ?? [];
    const responses = master.opponent_responses ?? [];
    const hasDocumentedProfiles =
      profiles.length > 0 &&
      profiles.every((p) => p.name.trim().length > 0 && p.capabilities.length > 0 && Boolean(p.incentives.trim()));
    const compRealStatus: QualityGateCheck['status'] =
      hasDocumentedProfiles && responses.length >= profiles.length ? 'pass' : 'warn';
    checks.push({
      gate: 'competitive_realism',
      label: 'Competitive Realism & Named Rivals',
      status: compRealStatus,
      detail: hasDocumentedProfiles
        ? `${profiles.length} documented competitor profile(s) mapped into ${responses.length} opponent response entry(s).`
        : profiles.length > 0
          ? `${profiles.length} competitor profile(s) present, but capabilities/incentives or response matrix entries are incomplete.`
          : project.competitors.length > 0
            ? `${project.competitors.length} competitor name(s) listed without documented capabilities, incentives, or response profiles.`
            : 'No named competitor profiles documented yet; analysis may rely on generic archetypes.',
      remediation:
        compRealStatus === 'warn'
          ? 'Add documented competitor profiles (capabilities, incentives, likely responses) in Research.'
          : undefined,
    });

    // 8. Contradiction & Freshness Gate
    checks.push({
      gate: 'contradiction_freshness',
      label: 'Contradiction & Freshness Check',
      status: openContradictionsCount > 0 ? 'fail' : 'pass',
      detail:
        openContradictionsCount > 0
          ? `${openContradictionsCount} unresolved contradiction(s) affect the evidence base.`
          : 'No open contradictions blocking binding assumptions.',
      remediation:
        openContradictionsCount > 0
          ? 'Resolve open contradictions in Research > Contradiction Inspector.'
          : undefined,
    });

    const hasFail = checks.some((c) => c.status === 'fail');
    const hasWarn = checks.some((c) => c.status === 'warn');
    const overall: ReadinessStatus = hasFail
      ? 'escalated'
      : hasWarn
        ? 'ready_with_caveats'
        : 'ready';

    return {
      overall_status: overall,
      checks,
      evaluated_at: new Date().toISOString(),
    };
  }

  async arbitrateAndSynthesize(
    project: Project,
    candidates: StrategyCandidate[],
    experiment: ExperimentRecord,
    version: number,
    unfinishedWorkReport: string[] = []
  ): Promise<MasterStrategy> {
    const scoreFormula =
      'score = 0.35 * sim_win_rate + 0.25 * expected_prob + 0.30 * robustness - critique_penalty';

    for (const c of candidates) {
      const sim = experiment.results.candidates.find((s) => s.candidate_id === c.id);
      const winRate = sim?.win_rate ?? c.expected_success_prob;
      const severityWeight = c.critiques.reduce(
        (sum, cr) =>
          sum +
          (cr.severity === 'critical'
            ? 0.08
            : cr.severity === 'high'
              ? 0.045
              : cr.severity === 'medium'
                ? 0.025
                : 0.01),
        0
      );
      const compliancePenalty = c.compliance_assessment?.status === 'violation' ? 0.5 : 0;
      const penalty = Math.min(0.25, severityWeight) + compliancePenalty;
      c.composite_score = Number(
        (0.35 * winRate + 0.25 * c.expected_success_prob + 0.3 * c.robustness_score - penalty).toFixed(4)
      );
      this.store.saveCandidate(c);
    }

    const sorted = [...candidates].sort((a, b) => b.composite_score - a.composite_score);
    const winner = sorted[0];
    const paretoAltIds = (experiment.results.pareto_frontier_ids ?? []).filter(
      (id) => id !== winner.id
    );

    const evidence = this.store.listEvidence(project.id);
    const openContradictions = this.store
      .listContradictions(project.id)
      .filter((c) => c.resolution_status === 'open');
    const outcomes = this.store.listOutcomes(project.id);

    const today = new Date().toISOString().slice(0, 10);
    const temporalPreview = analyzeTemporalIntegrity(project, evidence, [], [], [], today);
    const unsupportedNumCount = evidence.filter(
      (e) => e.numerical_assumption_status === 'unsupported_assumption'
    ).length;
    const competitorContext = formatCompetitorContext(project);

    const res = await this.router.invoke({
      task_id: `${project.id}_v${version}_master`,
      project_id: project.id,
      endpoint_id: 'master-arbitrator',
      profile: 'deep',
      system_instruction: this.prompts.resolve('master_arbitrator'),
      input: [
        `Current Date: ${today}`,
        temporalPreview.expired_deadlines.length > 0
          ? `EXPIRED Deadlines to REJECT (do NOT include as future actions): ${temporalPreview.expired_deadlines.map((d) => `${d.date} (${d.label})`).join('; ')}`
          : 'Expired Deadlines: None detected.',
        temporalPreview.upcoming_deadlines.length > 0
          ? `Upcoming Deadlines: ${temporalPreview.upcoming_deadlines.map((d) => `${d.date} (${d.days_from_today}d from today)`).join('; ')}`
          : `Upcoming Deadlines: None specified; build feasible recalculated_timeline starting ${today}.`,
        `Competition: ${project.name} (Strategy Version ${version})`,
        competitorContext,
        `Winning Candidate: ${winner.title} (Composite Score: ${winner.composite_score}, Risk: ${winner.risk_tolerance}, Pareto Rank: ${winner.pareto_rank ?? 1})`,
        `Approach: ${winner.approach_summary}`,
        `Execution Config: ${(winner.execution_configuration ?? []).map((p) => `${p.key}=${p.value}${p.unit ? ' ' + p.unit : ''}`).join(' | ')}`,
        `Tactical Steps: ${winner.tactical_steps.join(' | ')}`,
        `All Candidates:\n${sorted
          .map(
            (c) =>
              `- ${c.title}: score=${c.composite_score}, sim_win=${c.simulated_win_rate ?? 'n/a'}, pareto_rank=${c.pareto_rank ?? '?'}, robustness=${c.robustness_score}, compliance=${c.compliance_assessment?.status ?? 'n/a'}, critiques=${c.critiques.length}`
          )
          .join('\n')}`,
        `Red-Team Critiques on Winner (${winner.critiques.length} total):\n${winner.critiques
          .map((cr) => `- [${cr.critic_round ?? 'round_1'}/${cr.severity}/${cr.attack_vector ?? 'general'}] ${cr.weakness} -> Mitigation: ${cr.mitigation}`)
          .join('\n')}`,
        `Simulation Summary: ${experiment.strategic_implications}`,
        `Evidence Count: ${evidence.length} (${openContradictions.length} open contradiction(s), ${unsupportedNumCount} unsupported numerical assumption(s))`,
        project.profile?.unknown_information?.length
          ? `Known Unknowns: ${project.profile.unknown_information.join('; ')}`
          : '',
        unfinishedWorkReport.length
          ? `Budget-Deferred Tasks: ${unfinishedWorkReport.join('; ')}`
          : '',
        outcomes.length > 0
          ? `Prior Real-World Outcomes:\n${outcomes
              .slice(0, 4)
              .map((o) => `- v${o.strategy_version}: ${o.actual_outcome} (notes: ${o.prediction_error_notes})`)
              .join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      json_schema: MASTER_SCHEMA,
    });

    const parsed = safeJsonParse<{
      executive_overview: string;
      competition_analysis: string;
      recommended_approach: string;
      tradeoff_analysis: string;
      detailed_strategy: string;
      opponent_analysis: string;
      decision_tree: Array<{ condition: string; action: string; metric_trigger: string }>;
      tactical_instructions: string[];
      contingencies: Array<{ trigger: string; response: string; priority: 'high' | 'medium' | 'low' }>;
      risks_and_weaknesses: string[];
      unresolved_uncertainties: string[];
      reassessment_triggers: string[];
      recalculated_timeline?: Array<{ phase: string; target_date: string; rationale: string }>;
      financial_justifications?: Array<{
        recommendation: string;
        metric_or_amount: string;
        calculation: string;
        assumptions: string[];
        alternatives_considered: Array<{ option: string; expected_value: string; why_rejected: string }>;
        sensitivity_analysis: {
          downside_case: string;
          base_case: string;
          upside_case: string;
          key_driver: string;
        };
      }>;
      opponent_responses?: OpponentResponseEntry[];
    }>(res.text);

    const tacticalInstructions = asStringArray(parsed.tactical_instructions, winner.tactical_steps);
    const decisionTree = Array.isArray(parsed.decision_tree) ? parsed.decision_tree : [];
    const contingencies = Array.isArray(parsed.contingencies) ? parsed.contingencies : [];

    // Temporal Integrity check on final strategy outputs
    const temporalIntegrity = analyzeTemporalIntegrity(
      project,
      evidence,
      tacticalInstructions,
      decisionTree,
      contingencies,
      today
    );
    if (Array.isArray(parsed.recalculated_timeline) && parsed.recalculated_timeline.length >= 2) {
      const validModelTimeline = parsed.recalculated_timeline
        .filter(
          (item) =>
            item &&
            typeof item.phase === 'string' &&
            typeof item.target_date === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(item.target_date.trim()) &&
            diffDaysUtc(item.target_date.trim(), today) >= 0
        )
        .map((item) => ({
          phase: item.phase.trim(),
          target_date: item.target_date.trim(),
          rationale: String(item.rationale ?? '').trim(),
        }));
      if (validModelTimeline.length >= 2) {
        temporalIntegrity.recalculated_timeline = validModelTimeline;
      }
    }

    // Normalize financial justifications with deterministic simulation-derived fallback
    const validModelJustifications: FinancialJustification[] = (
      Array.isArray(parsed.financial_justifications) ? parsed.financial_justifications : []
    )
      .filter(
        (fj) =>
          fj &&
          typeof fj.recommendation === 'string' &&
          fj.recommendation.trim().length > 0 &&
          typeof fj.calculation === 'string' &&
          fj.calculation.trim().length > 0
      )
      .map((fj) => ({
        recommendation: fj.recommendation.trim(),
        metric_or_amount: String(fj.metric_or_amount ?? 'See calculation').trim(),
        calculation: fj.calculation.trim(),
        assumptions: asStringArray(fj.assumptions, ['Current project rules and simulation priors hold']),
        alternatives_considered: Array.isArray(fj.alternatives_considered)
          ? fj.alternatives_considered
              .filter((a) => a && typeof a.option === 'string')
              .map((a) => ({
                option: a.option.trim(),
                expected_value: String(a.expected_value ?? 'n/a').trim(),
                why_rejected: String(a.why_rejected ?? 'Lower risk-adjusted return').trim(),
              }))
          : [],
        sensitivity_analysis: {
          downside_case: String(fj.sensitivity_analysis?.downside_case ?? 'Not specified').trim(),
          base_case: String(fj.sensitivity_analysis?.base_case ?? 'Not specified').trim(),
          upside_case: String(fj.sensitivity_analysis?.upside_case ?? 'Not specified').trim(),
          key_driver: String(fj.sensitivity_analysis?.key_driver ?? 'Opponent aggression & variance').trim(),
        },
        source: 'model' as const,
      }));

    const financialJustifications: FinancialJustification[] =
      validModelJustifications.length > 0
        ? validModelJustifications
        : [buildFallbackFinancialJustification(winner, sorted, experiment)];

    // Normalize opponent responses from model or real competitor profiles
    const modelOpponentResponses: OpponentResponseEntry[] = (
      Array.isArray(parsed.opponent_responses) ? parsed.opponent_responses : []
    )
      .filter((r) => r && typeof r.competitor === 'string' && r.competitor.trim().length > 0)
      .map((r) => ({
        competitor: r.competitor.trim(),
        documented_capability: String(r.documented_capability ?? 'Not specified').trim(),
        incentive: String(r.incentive ?? 'Not specified').trim(),
        plausible_response: String(r.plausible_response ?? 'Adaptive counter').trim(),
        counter_move: String(r.counter_move ?? 'Monitor & pivot via contingency trigger').trim(),
      }));

    const opponentResponses =
      modelOpponentResponses.length > 0
        ? modelOpponentResponses
        : buildFallbackOpponentResponses(project);

    const evidenceBoost = Math.min(
      0.08,
      evidence.filter((e) => e.verification_status === 'verified').length * 0.015
    );
    const contradictionPenalty = Math.min(0.25, openContradictions.length * 0.08);
    const confidence = Math.max(
      0.15,
      Math.min(0.95, winner.composite_score + evidenceBoost - contradictionPenalty)
    );

    const masterId = newId('master');

    // Emit claim-level traceability records linking Master Strategy claims -> Evidence & Experiment
    const claimIds: string[] = [];
    const supportingEvIds = evidence.map((e) => e.id);
    const contradictedEvIds = evidence
      .filter((e) => e.verification_status === 'contradicted')
      .map((e) => e.id);

    const keyClaims: Array<{ statement: string; type: StrategicClaim['claim_type']; epistemic: StrategicClaim['epistemic_class'] }> = [
      { statement: parsed.recommended_approach, type: 'tactical_directive', epistemic: 'model_hypothesis' },
      { statement: experiment.strategic_implications, type: 'predictive', epistemic: 'statistical_estimate' },
      ...evidence.slice(0, 3).map((e) => ({
        statement: e.finding,
        type: 'factual' as const,
        epistemic: e.epistemic_class,
      })),
    ];

    for (const kc of keyClaims) {
      const claim: StrategicClaim = {
        id: newId('clm'),
        project_id: project.id,
        parent_type: 'master_strategy',
        parent_id: masterId,
        statement: kc.statement,
        claim_type: kc.type,
        epistemic_class: kc.epistemic,
        supporting_evidence_ids: supportingEvIds.slice(0, 5),
        contradictory_evidence_ids: contradictedEvIds,
        experiment_ids: [experiment.id],
        confidence: Number(confidence.toFixed(3)),
      };
      this.store.saveClaim(claim);
      claimIds.push(claim.id);
    }

    const gateReport = this.evaluateQualityGates(
      project,
      winner,
      experiment,
      {
        tactical_instructions: tacticalInstructions,
        decision_tree: decisionTree,
        contingencies,
        risks_and_weaknesses: parsed.risks_and_weaknesses ?? [],
        temporal_integrity: temporalIntegrity,
        financial_justifications: financialJustifications,
        opponent_responses: opponentResponses,
      },
      evidence,
      openContradictions.length
    );

    const validUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const master: MasterStrategy = {
      id: masterId,
      project_id: project.id,
      version,
      winning_candidate_id: winner.id,
      winning_candidate_title: winner.title,
      alternative_pareto_ids: paretoAltIds,
      readiness_status: gateReport.overall_status,
      quality_gate_report: gateReport,
      staleness_status: openContradictions.length > 0 ? 'aging' : 'fresh',
      valid_until: validUntil,
      executive_overview: String(parsed.executive_overview || winner.approach_summary),
      competition_analysis: String(parsed.competition_analysis || ''),
      recommended_approach: String(parsed.recommended_approach || winner.approach_summary),
      tradeoff_analysis: String(parsed.tradeoff_analysis || ''),
      execution_configuration: winner.execution_configuration ?? [],
      detailed_strategy: String(parsed.detailed_strategy || winner.approach_summary),
      decision_tree: decisionTree,
      tactical_instructions: tacticalInstructions,
      contingencies,
      opponent_analysis: String(parsed.opponent_analysis || ''),
      risks_and_weaknesses: asStringArray(parsed.risks_and_weaknesses),
      claim_ids: claimIds,
      supporting_evidence_ids: supportingEvIds,
      supporting_experiment_ids: [experiment.id],
      confidence_score: Number(confidence.toFixed(3)),
      confidence_rationale: `Calibrated from composite score ${winner.composite_score}, ${evidence.filter((e) => e.verification_status === 'verified').length} verified source(s), ${openContradictions.length} open contradiction(s), ${unsupportedNumCount} unsupported numeric assumption(s), and ${experiment.inputs.trials.toLocaleString()} seeded Monte Carlo trials (Pareto rank ${winner.pareto_rank ?? 1}).`,
      score_formula: scoreFormula,
      unresolved_uncertainties: asStringArray(
        parsed.unresolved_uncertainties,
        project.profile?.unknown_information ?? []
      ),
      unfinished_work_report: unfinishedWorkReport,
      reassessment_triggers: asStringArray(parsed.reassessment_triggers, [
        'Official rule amendment',
        'Unexpected competitor entry or alliance',
        'Actual outcome deviation greater than 15% from forecast',
      ]),
      temporal_integrity: temporalIntegrity,
      financial_justifications: financialJustifications,
      opponent_responses: opponentResponses,
      last_verified_at: new Date().toISOString(),
    };

    this.store.saveMasterStrategy(master);

    if (gateReport.overall_status === 'escalated') {
      this.store.addAlert({
        project_id: project.id,
        severity: 'warning',
        category: 'quality_gate_escalation',
        message: `Master Strategy v${version} for '${project.name}' escalated by Quality Gates. Review failed checks before execution.`,
      });
    }

    return master;
  }
}
