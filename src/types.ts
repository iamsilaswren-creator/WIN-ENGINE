export type ReasoningProfile = 'standard' | 'deep' | 'extended' | 'maximum';

export type EpistemicClass =
  | 'verified_fact'
  | 'official_rule'
  | 'empirical_observation'
  | 'statistical_estimate'
  | 'model_hypothesis'
  | 'speculation';

export type VerificationStatus =
  | 'verified'
  | 'unverified'
  | 'disputed'
  | 'contradicted'
  | 'expired'
  | 'access_restricted';

export type EnvironmentClass =
  | 'deterministic'
  | 'stochastic'
  | 'adversarial'
  | 'cooperative'
  | 'mixed'
  | 'sequential'
  | 'simultaneous'
  | 'imperfect_info'
  | 'single_shot'
  | 'repeated';

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'paused'
  | 'waiting_escalation'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type WorkflowStage =
  | 'initialized'
  | 'profiling'
  | 'researching'
  | 'strategy_generation'
  | 'cross_examination'
  | 'compliance_check'
  | 'simulation'
  | 'optimization'
  | 'quality_gate'
  | 'arbitration'
  | 'completed'
  | 'failed';

export type RiskTolerance = 'low' | 'moderate' | 'high' | 'barbell';

export type StalenessState = 'fresh' | 'aging' | 'stale';

export type IntegrityMode = 'standard' | 'strict_human_authorship' | 'supervised';

export type ReadinessStatus = 'ready' | 'ready_with_caveats' | 'escalated' | 'draft';

export type ComplianceStatus =
  | 'compliant'
  | 'conditional'
  | 'violation'
  | 'insufficient_rule_evidence';

export type AttributionTag =
  | 'execution_deviation'
  | 'model_error'
  | 'opponent_surprise'
  | 'rule_change'
  | 'stochastic_variance'
  | 'external_shock';

export type RetentionPolicy = 'indefinite' | '30d' | '90d' | '365d';

export interface ObjectiveSpec {
  id?: string;
  name: string;
  metric: string;
  unit?: string;
  direction: 'maximize' | 'minimize';
  weight: number;
  is_hard_constraint?: boolean;
  is_proxy: boolean;
  proxy_rationale?: string;
  goodhart_risk_note?: string;
}

export interface ResourceBudget {
  max_requests: number;
  max_runtime_seconds: number;
  max_web_fetches: number;
  max_cost_usd: number;
  reserve_for_synthesis_pct: number;
  requests_used: number;
  web_fetches_used: number;
  cost_used_usd: number;
  projected_requests?: number;
  alert_thresholds_pct: number[];
}

export interface CompetitionProfile {
  description: string;
  rules: string[];
  available_actions: string[];
  win_conditions: string[];
  scoring_system: string;
  constraints: string[];
  participants: string[];
  important_variables: string[];
  unknown_information: string[];
  analytical_methods: string[];
  classifications: EnvironmentClass[];
}

export interface EvidenceFinding {
  id: string;
  project_id: string;
  finding: string;
  source: string;
  source_title?: string;
  source_type:
    | 'official_rulebook'
    | 'official_url'
    | 'web_search'
    | 'user_input'
    | 'outcome_feedback'
    | 'simulation_output'
    | 'model_synthesis';
  published_at?: string;
  retrieved_at: string;
  expires_at?: string;
  staleness_status?: StalenessState;
  reliability: number;
  confidence: number;
  relevance: number;
  supporting_evidence: string[];
  contradictory_evidence: string[];
  linked_claim_ids?: string[];
  verification_status: VerificationStatus;
  epistemic_class: EpistemicClass;
  content_hash: string;
  taint_level?: 'trusted_internal' | 'operator_input' | 'untrusted_external';
  sanitized_directives_count?: number;
  citation_check?: EvidenceCitationCheck;
  extracted_claim?: string;
  numerical_assumption_status?: 'source_verified' | 'unsupported_assumption' | 'not_applicable';
  unsupported_numbers?: string[];
}

export interface EvidenceCitationCheck {
  status: 'matched' | 'partial' | 'unmatched' | 'unreachable';
  http_status?: number;
  page_title?: string;
  keyword_overlap_pct: number;
  matched_numbers: string[];
  missing_numbers: string[];
  snippet?: string;
  note: string;
  checked_at: string;
}

export interface ContradictionRecord {
  id: string;
  project_id: string;
  evidence_a_id: string;
  evidence_b_id: string;
  conflict_type:
    | 'rule_polarity'
    | 'numerical_discrepancy'
    | 'temporal_supersession'
    | 'scope_mismatch'
    | 'source_disagreement';
  severity: 'low' | 'medium' | 'high';
  summary: string;
  resolution_status:
    | 'open'
    | 'investigating'
    | 'resolved_a'
    | 'resolved_b'
    | 'scoped_both'
    | 'unresolvable';
  resolution_rationale?: string;
  reverification_question_id?: string;
  detected_at: string;
  resolved_at?: string;
}

export interface ResearchQuestion {
  id: string;
  project_id: string;
  question: string;
  uncertainty_category?: 'rules' | 'opponent' | 'payoff_model' | 'constraint' | 'environment' | 'data_gap';
  expected_value_of_info?: number;
  strategic_impact_score: number;
  status: 'open' | 'investigating' | 'resolved' | 'deferred_budget' | 'unresolvable' | 'access_restricted';
  resolution_summary?: string;
  linked_evidence_ids?: string[];
  created_at: string;
}

export interface StrategicClaim {
  id: string;
  project_id: string;
  parent_type: 'candidate' | 'master_strategy';
  parent_id: string;
  statement: string;
  claim_type: 'rule' | 'factual' | 'causal' | 'predictive' | 'tactical_directive';
  epistemic_class: EpistemicClass;
  supporting_evidence_ids: string[];
  contradictory_evidence_ids: string[];
  experiment_ids: string[];
  confidence: number;
}

export interface ComplianceAssessment {
  status: ComplianceStatus;
  cited_rule_ids: string[];
  permitted_tactics_noted: string[];
  violations: Array<{
    step: string;
    category: 'rule_prohibited' | 'fraud_illegal' | 'integrity_violation';
    reason: string;
  }>;
  summary: string;
  checked_at: string;
}

export interface ExecutionParameter {
  key: string;
  value: string;
  unit?: string;
  rationale: string;
}

export interface StrategyCritique {
  id: string;
  critic_route: string;
  attack_vector?:
    | 'rule_exploit'
    | 'opponent_counter'
    | 'assumption_collapse'
    | 'tail_risk'
    | 'execution_friction'
    | 'proxy_gaming'
    | 'staleness';
  severity: 'low' | 'medium' | 'high' | 'critical';
  weakness: string;
  exploit_scenario: string;
  mitigation: string;
  status?: 'open' | 'mitigated' | 'accepted_risk' | 'disproven';
  critic_round?: 'round_1_general' | 'round_2_independent_disproof';
  independent_attempt?: boolean;
}

export interface StrategyCandidate {
  id: string;
  project_id: string;
  version: number;
  author_route: string;
  model_name: string;
  title: string;
  archetype: string;
  approach_summary: string;
  execution_configuration?: ExecutionParameter[];
  assumptions: string[];
  risk_tolerance: RiskTolerance;
  tactical_steps: string[];
  expected_success_prob: number;
  expected_reward: number;
  robustness_score: number;
  simulated_win_rate?: number;
  pareto_rank?: number;
  composite_score: number;
  compliance_assessment?: ComplianceAssessment;
  critiques: StrategyCritique[];
  created_at: string;
}

export interface HistogramBin {
  range_start: number;
  range_end: number;
  count: number;
  frequency: number;
}

export interface CandidateSimSummary {
  candidate_id: string;
  title: string;
  risk_tolerance: RiskTolerance;
  trials: number;
  win_rate: number;
  mean_payoff: number;
  std_dev: number;
  p10: number;
  p50: number;
  p90: number;
  max_drawdown: number;
  sharpe_ratio: number;
  pareto_rank: number;
  histogram: HistogramBin[];
}

export interface SensitivityPoint {
  aggression: number;
  uncertainty: number;
  best_candidate_id: string;
  best_candidate_title: string;
  best_win_rate: number;
  best_mean_payoff: number;
}

export interface ExperimentRecord {
  id: string;
  project_id: string;
  research_question: string;
  hypothesis: string;
  method: string;
  code_or_formula_hash?: string;
  runtime_env_fingerprint?: string;
  inputs: {
    trials: number;
    seed: number;
    opponent_aggression: number;
    uncertainty_spread: number;
    reserve_ratio: number;
    custom_formula?: string;
  };
  assumptions: string[];
  results: {
    candidates: CandidateSimSummary[];
    sensitivity: SensitivityPoint[];
    pareto_frontier_ids?: string[];
    formula_check?: {
      expression: string;
      sample_value: number;
    };
  };
  limitations: string[];
  seed: number;
  strategic_implications: string;
  verified_computationally: boolean;
  created_at: string;
}

export interface DeadlineEntry {
  label: string;
  date: string;
  status: 'expired' | 'due_soon' | 'upcoming';
  source: string;
  days_from_today: number;
  action_taken: string;
}

export interface TemporalIntegrityReport {
  reference_date: string;
  expired_deadlines: DeadlineEntry[];
  upcoming_deadlines: DeadlineEntry[];
  recalculated_timeline: Array<{
    phase: string;
    target_date: string;
    rationale: string;
  }>;
  status: 'pass' | 'warn' | 'fail';
  summary: string;
}

export interface FinancialJustification {
  recommendation: string;
  metric_or_amount: string;
  calculation: string;
  assumptions: string[];
  alternatives_considered: Array<{
    option: string;
    expected_value: string;
    why_rejected: string;
  }>;
  sensitivity_analysis: {
    downside_case: string;
    base_case: string;
    upside_case: string;
    key_driver: string;
  };
  source: 'model' | 'simulation_derived';
}

export interface CompetitorProfile {
  name: string;
  capabilities: string[];
  incentives: string;
  likely_responses: string[];
  threat_level: 'low' | 'medium' | 'high';
  evidence_urls?: string[];
}

export interface OpponentResponseEntry {
  competitor: string;
  documented_capability: string;
  incentive: string;
  plausible_response: string;
  counter_move: string;
}

export interface QualityGateCheck {
  gate:
    | 'schema_structural'
    | 'compliance'
    | 'temporal_integrity'
    | 'provenance'
    | 'quantitative'
    | 'adversarial'
    | 'competitive_realism'
    | 'contradiction_freshness';
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  remediation?: string;
}

export interface QualityGateReport {
  overall_status: ReadinessStatus;
  checks: QualityGateCheck[];
  evaluated_at: string;
  operator_override?: {
    note: string;
    overridden_at: string;
  };
}

export interface MasterStrategy {
  id: string;
  project_id: string;
  version: number;
  winning_candidate_id: string;
  winning_candidate_title: string;
  alternative_pareto_ids?: string[];
  readiness_status?: ReadinessStatus;
  quality_gate_report?: QualityGateReport;
  staleness_status?: StalenessState;
  valid_until?: string;
  executive_overview: string;
  competition_analysis: string;
  recommended_approach: string;
  tradeoff_analysis?: string;
  execution_configuration?: ExecutionParameter[];
  detailed_strategy: string;
  decision_tree: Array<{ condition: string; action: string; metric_trigger: string }>;
  tactical_instructions: string[];
  contingencies: Array<{ trigger: string; response: string; priority: 'high' | 'medium' | 'low' }>;
  opponent_analysis: string;
  risks_and_weaknesses: string[];
  claim_ids?: string[];
  supporting_evidence_ids: string[];
  supporting_experiment_ids?: string[];
  confidence_score: number;
  confidence_rationale: string;
  score_formula: string;
  unresolved_uncertainties: string[];
  unfinished_work_report?: string[];
  reassessment_triggers: string[];
  temporal_integrity?: TemporalIntegrityReport;
  financial_justifications?: FinancialJustification[];
  opponent_responses?: OpponentResponseEntry[];
  last_verified_at: string;
}

export interface OutcomeRecord {
  id: string;
  project_id: string;
  strategy_version: number;
  predicted_outcome: string;
  predicted_prob?: number;
  actual_actions: string;
  actual_opponent_actions?: string;
  actual_outcome: string;
  actual_success?: boolean;
  brier_component?: number;
  outcome_delta_score?: number;
  attribution_tag?: AttributionTag;
  unexpected_events: string[];
  prediction_error_notes: string;
  is_actual_user_outcome: boolean;
  recorded_at: string;
}

export interface CalibrationSummary {
  total_outcomes: number;
  scored_outcomes: number;
  brier_score: number | null;
  mean_bias: number | null;
  drift_detected: boolean;
  threshold_brier: number;
  min_samples_for_drift: number;
}

export interface ModelBenchmarkRun {
  id: string;
  benchmark_suite_version: string;
  benchmark_suite_hash: string;
  task_category: string;
  sample_size: number;
  min_required_samples: number;
  pass_rate: number;
  passed: number;
  failed: number;
  ci_95_low: number;
  ci_95_high: number;
  mean_latency_ms: number;
  details: Array<{ name: string; category: string; passed: boolean; message: string }>;
  promoted_for_routing: boolean;
  run_at: string;
}

export interface TaskAttempt {
  attempt_id: string;
  idempotency_key?: string;
  task_id: string;
  project_id?: string;
  endpoint_id: string;
  status: string;
  committed: boolean;
  latency_ms: number;
  error?: string;
  created_at: string;
}

export interface ActivityEvent {
  id: string;
  project_id?: string;
  category: string;
  severity: 'info' | 'warning' | 'critical';
  actor: 'system' | 'autonomous_agent' | 'operator';
  message: string;
  linked_entity_type?: string;
  linked_entity_id?: string;
  created_at: string;
}

export interface Alert {
  id: string;
  project_id?: string;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  message: string;
  created_at: string;
  acknowledged: boolean;
}

export interface EndpointSnapshot {
  endpoint_id: string;
  label: string;
  model_name: string;
  thinking_level: string;
  capability_tier: number;
  circuit_open: boolean;
  circuit_open_until_iso?: string;
  avg_latency_ms: number;
  p95_latency_ms: number;
  success_rate: number;
  total_requests: number;
  failures: number;
  consecutive_failures: number;
  rate_limits: number;
}

export interface ProjectCreateInput {
  name: string;
  reference_url?: string;
  description: string;
  rules_text?: string;
  integrity_mode?: IntegrityMode;
  retention_policy?: RetentionPolicy;
  objectives?: ObjectiveSpec[];
  constraints?: string[];
  competitors?: string[];
  competitor_profiles?: CompetitorProfile[];
  additional_context?: string;
}

export interface Project {
  id: string;
  name: string;
  reference_url?: string;
  description: string;
  rules_text: string;
  integrity_mode?: IntegrityMode;
  retention_policy?: RetentionPolicy;
  staleness_state?: StalenessState;
  objectives: ObjectiveSpec[];
  constraints: string[];
  competitors: string[];
  competitor_profiles?: CompetitorProfile[];
  additional_context: string;
  status: TaskStatus;
  current_stage: WorkflowStage;
  last_error?: string;
  budget: ResourceBudget;
  profile?: CompetitionProfile;
  progress?: PipelineProgress;
  created_at: string;
  updated_at: string;
}

export interface PipelineProgressLogEntry {
  at: string;
  stage: WorkflowStage;
  message: string;
  model?: string;
  is_fallback?: boolean;
}

export interface PipelineProgress {
  active_stage: WorkflowStage;
  stage_label: string;
  detail: string;
  active_model?: string;
  fallback_count: number;
  last_fallback_note?: string;
  started_at: string;
  updated_at: string;
  completed_steps: number;
  total_steps: number;
  log: PipelineProgressLogEntry[];
}

export interface ProjectWorkspace {
  project: Project;
  evidence: EvidenceFinding[];
  contradictions: ContradictionRecord[];
  claims: StrategicClaim[];
  questions: ResearchQuestion[];
  candidates: StrategyCandidate[];
  experiments: ExperimentRecord[];
  master_strategies: MasterStrategy[];
  outcomes: OutcomeRecord[];
  activity: ActivityEvent[];
  calibration: CalibrationSummary;
}

export interface SystemIntelligenceSnapshot {
  endpoints: EndpointSnapshot[];
  alerts: Alert[];
  attempts: TaskAttempt[];
  activity: ActivityEvent[];
  benchmarks: ModelBenchmarkRun[];
  gemini_configured: boolean;
  store_stats: {
    projects: number;
    evidence: number;
    contradictions: number;
    claims: number;
    candidates: number;
    experiments: number;
    master_strategies: number;
    outcomes: number;
  };
}

export type ProviderId =
  | 'gemini'
  | 'groq'
  | 'nvidia'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'together'
  | 'deepseek'
  | 'mistral'
  | 'fireworks'
  | 'xai'
  | 'cohere'
  | 'perplexity'
  | 'custom';

export type TaskRouteId =
  | 'research-scout'
  | 'strategy-architect'
  | 'red-team-critic'
  | 'master-arbitrator';

export interface ProviderTestResult {
  ok: boolean;
  provider_id: ProviderId;
  model_name: string;
  latency_ms: number;
  status_code?: number;
  message: string;
  preview?: string;
  tested_at: string;
}

export interface ProviderPublicConfig {
  id: ProviderId;
  name: string;
  protocol: 'gemini' | 'openai_compatible' | 'anthropic';
  base_url: string;
  custom_base_url_allowed: boolean;
  docs_url: string;
  env_var: string;
  enabled: boolean;
  has_key: boolean;
  key_source: 'env' | 'vault' | 'none';
  masked_key: string | null;
  default_model: string;
  suggested_models: string[];
  supports_web_search?: boolean;
  notes?: string;
  last_test?: ProviderTestResult;
}

export interface RoutingTarget {
  id: string;
  provider_id: ProviderId;
  model_name: string;
  enabled: boolean;
}

export interface TaskRoutingConfig {
  task_id: TaskRouteId;
  label: string;
  description: string;
  targets: RoutingTarget[];
}

export interface RouterSettingsSnapshot {
  providers: ProviderPublicConfig[];
  task_routes: TaskRoutingConfig[];
  constant_backups: RoutingTarget[];
  updated_at: string;
}

export type PromptId =
  | 'research_scout'
  | 'strategy_architect'
  | 'lens_minimax'
  | 'lens_bayesian_ev'
  | 'lens_asymmetric'
  | 'red_team_critic'
  | 'master_arbitrator';

export interface PromptVariable {
  token: string;
  description: string;
}

export interface PromptConfigPublic {
  id: PromptId;
  label: string;
  group: 'system_prompts' | 'strategy_lenses';
  stage_label: string;
  description: string;
  default_text: string;
  current_text: string;
  is_custom: boolean;
  variables: PromptVariable[];
  updated_at?: string;
}

export interface PromptsSnapshot {
  prompts: PromptConfigPublic[];
  updated_at: string;
}
