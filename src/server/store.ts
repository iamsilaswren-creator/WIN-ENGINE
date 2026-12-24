import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivityEvent,
  Alert,
  CalibrationSummary,
  ContradictionRecord,
  EvidenceFinding,
  ExperimentRecord,
  MasterStrategy,
  ModelBenchmarkRun,
  OutcomeRecord,
  Project,
  ProjectWorkspace,
  ResearchQuestion,
  StrategicClaim,
  StrategyCandidate,
  TaskAttempt,
} from '../types.ts';

interface StoreData {
  projects: Project[];
  evidence: EvidenceFinding[];
  contradictions: ContradictionRecord[];
  claims: StrategicClaim[];
  questions: ResearchQuestion[];
  candidates: StrategyCandidate[];
  experiments: ExperimentRecord[];
  master_strategies: MasterStrategy[];
  outcomes: OutcomeRecord[];
  attempts: TaskAttempt[];
  activity: ActivityEvent[];
  benchmarks: ModelBenchmarkRun[];
  alerts: Alert[];
}

const EMPTY_STORE: StoreData = {
  projects: [],
  evidence: [],
  contradictions: [],
  claims: [],
  questions: [],
  candidates: [],
  experiments: [],
  master_strategies: [],
  outcomes: [],
  attempts: [],
  activity: [],
  benchmarks: [],
  alerts: [],
};

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function hydrateProjectDefaults(p: Project): Project {
  const b = p.budget as Partial<Project['budget']> | undefined;
  return {
    ...p,
    integrity_mode: p.integrity_mode ?? 'standard',
    retention_policy: p.retention_policy ?? 'indefinite',
    staleness_state: p.staleness_state ?? 'fresh',
    budget: {
      max_requests: b?.max_requests ?? 60,
      max_runtime_seconds: b?.max_runtime_seconds ?? 300,
      max_web_fetches: b?.max_web_fetches ?? 15,
      max_cost_usd: b?.max_cost_usd ?? 5.0,
      reserve_for_synthesis_pct: b?.reserve_for_synthesis_pct ?? 15,
      requests_used: b?.requests_used ?? 0,
      web_fetches_used: b?.web_fetches_used ?? 0,
      cost_used_usd: b?.cost_used_usd ?? 0,
      projected_requests: b?.projected_requests,
      alert_thresholds_pct: Array.isArray(b?.alert_thresholds_pct)
        ? b.alert_thresholds_pct
        : [60, 85, 95],
    },
  };
}

export class KnowledgeStore {
  private readonly filePath: string;
  private data: StoreData;

  constructor(filePath?: string) {
    this.filePath = filePath ?? path.resolve(process.cwd(), '.data', 'win_engine_store.json');
    this.data = this.load();
  }

  private load(): StoreData {
    try {
      if (!fs.existsSync(this.filePath)) {
        return structuredClone(EMPTY_STORE);
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        projects: Array.isArray(parsed.projects)
          ? parsed.projects.map(hydrateProjectDefaults)
          : [],
        evidence: Array.isArray(parsed.evidence) ? parsed.evidence : [],
        contradictions: Array.isArray(parsed.contradictions) ? parsed.contradictions : [],
        claims: Array.isArray(parsed.claims) ? parsed.claims : [],
        questions: Array.isArray(parsed.questions) ? parsed.questions : [],
        candidates: Array.isArray(parsed.candidates) ? parsed.candidates : [],
        experiments: Array.isArray(parsed.experiments) ? parsed.experiments : [],
        master_strategies: Array.isArray(parsed.master_strategies) ? parsed.master_strategies : [],
        outcomes: Array.isArray(parsed.outcomes) ? parsed.outcomes : [],
        attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
        activity: Array.isArray(parsed.activity) ? parsed.activity : [],
        benchmarks: Array.isArray(parsed.benchmarks) ? parsed.benchmarks : [],
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      };
    } catch {
      return structuredClone(EMPTY_STORE);
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  // Projects
  saveProject(project: Project): Project {
    const hydrated = hydrateProjectDefaults(project);
    hydrated.updated_at = new Date().toISOString();
    const idx = this.data.projects.findIndex((p) => p.id === hydrated.id);
    if (idx >= 0) {
      this.data.projects[idx] = hydrated;
    } else {
      this.data.projects.unshift(hydrated);
    }
    this.persist();
    return hydrated;
  }

  getProject(id: string): Project | undefined {
    return this.data.projects.find((p) => p.id === id);
  }

  listProjects(): Project[] {
    return [...this.data.projects].sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
  }

  // Cascading hard delete across all linked domain collections
  deleteProject(id: string): boolean {
    const before = this.data.projects.length;
    this.data.projects = this.data.projects.filter((p) => p.id !== id);
    if (this.data.projects.length === before) return false;
    this.data.evidence = this.data.evidence.filter((e) => e.project_id !== id);
    this.data.contradictions = this.data.contradictions.filter((c) => c.project_id !== id);
    this.data.claims = this.data.claims.filter((c) => c.project_id !== id);
    this.data.questions = this.data.questions.filter((q) => q.project_id !== id);
    this.data.candidates = this.data.candidates.filter((c) => c.project_id !== id);
    this.data.experiments = this.data.experiments.filter((e) => e.project_id !== id);
    this.data.master_strategies = this.data.master_strategies.filter((m) => m.project_id !== id);
    this.data.outcomes = this.data.outcomes.filter((o) => o.project_id !== id);
    this.data.activity = this.data.activity.filter((a) => a.project_id !== id);
    this.data.alerts = this.data.alerts.filter((a) => a.project_id !== id);
    this.persist();
    return true;
  }

  // Full lossless JSON workspace import (portability & recovery)
  importWorkspace(bundle: Partial<ProjectWorkspace>): Project {
    if (!bundle || !bundle.project || typeof bundle.project.name !== 'string' || !bundle.project.name.trim()) {
      throw new Error('Invalid workspace bundle: missing project.name.');
    }
    const rawId = typeof bundle.project.id === 'string' ? bundle.project.id.trim() : '';
    const existing = rawId ? this.getProject(rawId) : undefined;
    const projectId = existing || !rawId ? newId('proj') : rawId;
    const remap = new Map<string, string>();

    const registerId = (oldId?: string): string => {
      if (!oldId) return newId('imp');
      if (!existing) {
        remap.set(oldId, oldId);
        return oldId;
      }
      const existingMapped = remap.get(oldId);
      if (existingMapped) return existingMapped;
      const next = `${oldId}_imp_${projectId.slice(-4)}`;
      remap.set(oldId, next);
      return next;
    };
    const mapRef = (oldId?: string): string | undefined =>
      oldId ? remap.get(oldId) ?? oldId : undefined;
    const mapRefs = (ids?: string[]): string[] =>
      Array.isArray(ids) ? ids.map((id) => remap.get(id) ?? id) : [];

    const project = this.saveProject({
      ...bundle.project,
      id: projectId,
      name: existing ? `${bundle.project.name} (Imported)` : bundle.project.name,
      status: bundle.project.status === 'running' ? 'paused' : bundle.project.status ?? 'pending',
    });

    // Register all IDs first so forward & backward cross-references remap accurately
    for (const arr of [
      bundle.evidence,
      bundle.contradictions,
      bundle.claims,
      bundle.questions,
      bundle.candidates,
      bundle.experiments,
      bundle.master_strategies,
      bundle.outcomes,
    ]) {
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item && typeof item.id === 'string') registerId(item.id);
        }
      }
    }

    if (Array.isArray(bundle.evidence)) {
      this.data.evidence.unshift(
        ...bundle.evidence.map((e) => ({
          ...e,
          id: registerId(e.id),
          project_id: projectId,
          supporting_evidence: mapRefs(e.supporting_evidence),
          contradictory_evidence: mapRefs(e.contradictory_evidence),
          linked_claim_ids: e.linked_claim_ids ? mapRefs(e.linked_claim_ids) : undefined,
        }))
      );
    }
    if (Array.isArray(bundle.questions)) {
      this.data.questions.unshift(
        ...bundle.questions.map((q) => ({
          ...q,
          id: registerId(q.id),
          project_id: projectId,
          linked_evidence_ids: q.linked_evidence_ids ? mapRefs(q.linked_evidence_ids) : undefined,
        }))
      );
    }
    if (Array.isArray(bundle.contradictions)) {
      this.data.contradictions.unshift(
        ...bundle.contradictions.map((c) => ({
          ...c,
          id: registerId(c.id),
          project_id: projectId,
          evidence_a_id: mapRef(c.evidence_a_id) ?? c.evidence_a_id,
          evidence_b_id: mapRef(c.evidence_b_id) ?? c.evidence_b_id,
          reverification_question_id: mapRef(c.reverification_question_id),
        }))
      );
    }
    if (Array.isArray(bundle.candidates)) {
      this.data.candidates.push(
        ...bundle.candidates.map((c) => ({
          ...c,
          id: registerId(c.id),
          project_id: projectId,
        }))
      );
    }
    if (Array.isArray(bundle.experiments)) {
      this.data.experiments.unshift(
        ...bundle.experiments.map((exp) => ({
          ...exp,
          id: registerId(exp.id),
          project_id: projectId,
          results: {
            ...exp.results,
            candidates: Array.isArray(exp.results?.candidates)
              ? exp.results.candidates.map((cs) => ({
                  ...cs,
                  candidate_id: mapRef(cs.candidate_id) ?? cs.candidate_id,
                }))
              : [],
            sensitivity: Array.isArray(exp.results?.sensitivity)
              ? exp.results.sensitivity.map((pt) => ({
                  ...pt,
                  best_candidate_id: mapRef(pt.best_candidate_id) ?? pt.best_candidate_id,
                }))
              : [],
            pareto_frontier_ids: exp.results?.pareto_frontier_ids
              ? mapRefs(exp.results.pareto_frontier_ids)
              : undefined,
          },
        }))
      );
    }
    if (Array.isArray(bundle.master_strategies)) {
      this.data.master_strategies.unshift(
        ...bundle.master_strategies.map((m) => ({
          ...m,
          id: registerId(m.id),
          project_id: projectId,
          winning_candidate_id: mapRef(m.winning_candidate_id) ?? m.winning_candidate_id,
          alternative_pareto_ids: m.alternative_pareto_ids
            ? mapRefs(m.alternative_pareto_ids)
            : undefined,
          claim_ids: m.claim_ids ? mapRefs(m.claim_ids) : undefined,
          supporting_evidence_ids: mapRefs(m.supporting_evidence_ids),
          supporting_experiment_ids: m.supporting_experiment_ids
            ? mapRefs(m.supporting_experiment_ids)
            : undefined,
        }))
      );
    }
    if (Array.isArray(bundle.claims)) {
      this.data.claims.unshift(
        ...bundle.claims.map((cl) => ({
          ...cl,
          id: registerId(cl.id),
          project_id: projectId,
          parent_id: mapRef(cl.parent_id) ?? cl.parent_id,
          supporting_evidence_ids: mapRefs(cl.supporting_evidence_ids),
          contradictory_evidence_ids: mapRefs(cl.contradictory_evidence_ids),
          experiment_ids: mapRefs(cl.experiment_ids),
        }))
      );
    }
    if (Array.isArray(bundle.outcomes)) {
      this.data.outcomes.unshift(
        ...bundle.outcomes.map((o) => ({
          ...o,
          id: registerId(o.id),
          project_id: projectId,
        }))
      );
    }

    this.logActivity({
      project_id: projectId,
      category: 'data_import',
      severity: 'info',
      actor: 'operator',
      message: `Imported workspace '${project.name}' with ${(bundle.evidence ?? []).length} evidence record(s) and ${(bundle.master_strategies ?? []).length} strategy version(s).`,
    });
    this.persist();
    return project;
  }

  // Evidence
  saveEvidence(ev: EvidenceFinding): EvidenceFinding {
    if (!ev.content_hash) {
      ev.content_hash = sha256(`${ev.finding}|${ev.source}`);
    }
    const idx = this.data.evidence.findIndex((e) => e.id === ev.id);
    if (idx >= 0) {
      this.data.evidence[idx] = ev;
    } else {
      this.data.evidence.unshift(ev);
    }
    this.persist();
    return ev;
  }

  listEvidence(projectId: string): EvidenceFinding[] {
    return this.data.evidence.filter((e) => e.project_id === projectId);
  }

  getEvidence(projectId: string, evidenceId: string): EvidenceFinding | undefined {
    return this.data.evidence.find((e) => e.project_id === projectId && e.id === evidenceId);
  }

  deleteEvidence(projectId: string, evidenceId: string): boolean {
    const before = this.data.evidence.length;
    this.data.evidence = this.data.evidence.filter(
      (e) => !(e.project_id === projectId && e.id === evidenceId)
    );
    if (this.data.evidence.length === before) return false;
    // Remove dangling references across linked collections
    for (const ms of this.data.master_strategies) {
      if (ms.project_id === projectId) {
        ms.supporting_evidence_ids = ms.supporting_evidence_ids.filter((id) => id !== evidenceId);
      }
    }
    for (const ev of this.data.evidence) {
      if (ev.project_id === projectId) {
        ev.contradictory_evidence = ev.contradictory_evidence.filter((id) => id !== evidenceId);
        ev.supporting_evidence = ev.supporting_evidence.filter((id) => id !== evidenceId);
      }
    }
    this.persist();
    return true;
  }

  // Contradictions
  saveContradiction(record: ContradictionRecord): ContradictionRecord {
    const idx = this.data.contradictions.findIndex((c) => c.id === record.id);
    if (idx >= 0) {
      this.data.contradictions[idx] = record;
    } else {
      this.data.contradictions.unshift(record);
    }
    this.persist();
    return record;
  }

  listContradictions(projectId: string): ContradictionRecord[] {
    return this.data.contradictions.filter((c) => c.project_id === projectId);
  }

  // Claims
  saveClaim(claim: StrategicClaim): StrategicClaim {
    const idx = this.data.claims.findIndex((c) => c.id === claim.id);
    if (idx >= 0) {
      this.data.claims[idx] = claim;
    } else {
      this.data.claims.unshift(claim);
    }
    this.persist();
    return claim;
  }

  listClaims(projectId: string): StrategicClaim[] {
    return this.data.claims.filter((c) => c.project_id === projectId);
  }

  // Research questions
  saveQuestion(rq: ResearchQuestion): ResearchQuestion {
    const idx = this.data.questions.findIndex((q) => q.id === rq.id);
    if (idx >= 0) {
      this.data.questions[idx] = rq;
    } else {
      this.data.questions.push(rq);
    }
    this.persist();
    return rq;
  }

  listQuestions(projectId: string): ResearchQuestion[] {
    return this.data.questions
      .filter((q) => q.project_id === projectId)
      .sort(
        (a, b) =>
          (b.expected_value_of_info ?? b.strategic_impact_score) -
          (a.expected_value_of_info ?? a.strategic_impact_score)
      );
  }

  // Strategy candidates
  saveCandidate(cand: StrategyCandidate): StrategyCandidate {
    const idx = this.data.candidates.findIndex((c) => c.id === cand.id);
    if (idx >= 0) {
      this.data.candidates[idx] = cand;
    } else {
      this.data.candidates.push(cand);
    }
    this.persist();
    return cand;
  }

  listCandidates(projectId: string): StrategyCandidate[] {
    return this.data.candidates.filter((c) => c.project_id === projectId);
  }

  replaceCandidatesForVersion(projectId: string, version: number, next: StrategyCandidate[]): void {
    this.data.candidates = this.data.candidates.filter(
      (c) => !(c.project_id === projectId && c.version === version)
    );
    this.data.candidates.push(...next);
    this.persist();
  }

  // Experiments
  saveExperiment(exp: ExperimentRecord): ExperimentRecord {
    const idx = this.data.experiments.findIndex((e) => e.id === exp.id);
    if (idx >= 0) {
      this.data.experiments[idx] = exp;
    } else {
      this.data.experiments.unshift(exp);
    }
    this.persist();
    return exp;
  }

  listExperiments(projectId: string): ExperimentRecord[] {
    return this.data.experiments.filter((e) => e.project_id === projectId);
  }

  // Master strategies (versioned)
  saveMasterStrategy(ms: MasterStrategy): MasterStrategy {
    const idx = this.data.master_strategies.findIndex((m) => m.id === ms.id);
    if (idx >= 0) {
      this.data.master_strategies[idx] = ms;
    } else {
      this.data.master_strategies.unshift(ms);
    }
    this.persist();
    return ms;
  }

  listMasterStrategies(projectId: string): MasterStrategy[] {
    return this.data.master_strategies
      .filter((m) => m.project_id === projectId)
      .sort((a, b) => b.version - a.version);
  }

  // Outcomes & Calibration
  saveOutcome(outcome: OutcomeRecord): OutcomeRecord {
    if (
      typeof outcome.predicted_prob === 'number' &&
      typeof outcome.actual_success === 'boolean'
    ) {
      const y = outcome.actual_success ? 1 : 0;
      outcome.brier_component = Number(Math.pow(outcome.predicted_prob - y, 2).toFixed(4));
    }
    this.data.outcomes.unshift(outcome);
    this.persist();
    return outcome;
  }

  listOutcomes(projectId: string): OutcomeRecord[] {
    return this.data.outcomes.filter((o) => o.project_id === projectId);
  }

  computeCalibration(projectId: string): CalibrationSummary {
    const outcomes = this.listOutcomes(projectId);
    const scored = outcomes.filter(
      (o) => typeof o.brier_component === 'number' && typeof o.predicted_prob === 'number'
    );
    const thresholdBrier = 0.25;
    const minSamples = 5;
    if (scored.length === 0) {
      return {
        total_outcomes: outcomes.length,
        scored_outcomes: 0,
        brier_score: null,
        mean_bias: null,
        drift_detected: false,
        threshold_brier: thresholdBrier,
        min_samples_for_drift: minSamples,
      };
    }
    const brier =
      scored.reduce((acc, o) => acc + (o.brier_component ?? 0), 0) / scored.length;
    const bias =
      scored.reduce(
        (acc, o) => acc + ((o.predicted_prob ?? 0) - (o.actual_success ? 1 : 0)),
        0
      ) / scored.length;
    const drift = scored.length >= minSamples && (brier > thresholdBrier || Math.abs(bias) > 0.15);
    return {
      total_outcomes: outcomes.length,
      scored_outcomes: scored.length,
      brier_score: Number(brier.toFixed(4)),
      mean_bias: Number(bias.toFixed(4)),
      drift_detected: drift,
      threshold_brier: thresholdBrier,
      min_samples_for_drift: minSamples,
    };
  }

  // Idempotent task attempt ledger: enforces at most 1 committed winner per idempotency_key
  recordAttempt(input: {
    attempt_id: string;
    idempotency_key?: string;
    task_id: string;
    project_id?: string;
    endpoint_id: string;
    status: string;
    latency_ms: number;
    error?: string;
    commit_winner: boolean;
  }): boolean {
    const key = input.idempotency_key ?? input.task_id;
    const alreadyCommitted = this.data.attempts.some(
      (a) => (a.idempotency_key ?? a.task_id) === key && a.committed
    );
    const shouldCommit = input.commit_winner && !alreadyCommitted;
    const statusLabel =
      input.commit_winner && alreadyCommitted ? `${input.status}_redundant` : input.status;

    this.data.attempts.unshift({
      attempt_id: input.attempt_id,
      idempotency_key: key,
      task_id: input.task_id,
      project_id: input.project_id,
      endpoint_id: input.endpoint_id,
      status: statusLabel,
      committed: shouldCommit,
      latency_ms: Math.round(input.latency_ms),
      error: input.error,
      created_at: new Date().toISOString(),
    });

    if (this.data.attempts.length > 200) {
      this.data.attempts.length = 200;
    }
    this.persist();
    return shouldCommit;
  }

  listAttempts(limit = 60): TaskAttempt[] {
    return this.data.attempts.slice(0, limit);
  }

  // Activity feed
  logActivity(input: Omit<ActivityEvent, 'id' | 'created_at'>): ActivityEvent {
    const ev: ActivityEvent = {
      ...input,
      id: newId('act'),
      created_at: new Date().toISOString(),
    };
    this.data.activity.unshift(ev);
    if (this.data.activity.length > 200) {
      this.data.activity.length = 200;
    }
    this.persist();
    return ev;
  }

  listActivity(projectId?: string, limit = 60): ActivityEvent[] {
    const filtered = projectId
      ? this.data.activity.filter((a) => a.project_id === projectId)
      : this.data.activity;
    return filtered.slice(0, limit);
  }

  // Model benchmark runs
  saveBenchmark(run: ModelBenchmarkRun): ModelBenchmarkRun {
    this.data.benchmarks.unshift(run);
    if (this.data.benchmarks.length > 30) {
      this.data.benchmarks.length = 30;
    }
    this.persist();
    return run;
  }

  listBenchmarks(): ModelBenchmarkRun[] {
    return [...this.data.benchmarks];
  }

  // Alerts
  addAlert(alert: Omit<Alert, 'id' | 'created_at' | 'acknowledged'>): Alert {
    const full: Alert = {
      ...alert,
      id: newId('alt'),
      created_at: new Date().toISOString(),
      acknowledged: false,
    };
    this.data.alerts.unshift(full);
    if (this.data.alerts.length > 100) {
      this.data.alerts.length = 100;
    }
    this.persist();
    return full;
  }

  acknowledgeAlert(alertId: string): Alert | undefined {
    const target = this.data.alerts.find((a) => a.id === alertId);
    if (!target) return undefined;
    target.acknowledged = true;
    this.persist();
    return target;
  }

  listAlerts(): Alert[] {
    return [...this.data.alerts];
  }

  getStats() {
    return {
      projects: this.data.projects.length,
      evidence: this.data.evidence.length,
      contradictions: this.data.contradictions.length,
      claims: this.data.claims.length,
      candidates: this.data.candidates.length,
      experiments: this.data.experiments.length,
      master_strategies: this.data.master_strategies.length,
      outcomes: this.data.outcomes.length,
    };
  }
}
