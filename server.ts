import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { runGoldenBenchmarkSuite } from './src/server/benchmarks.ts';
import { WinEngineOrchestrator } from './src/server/orchestrator.ts';
import { detectNumericalAssumptions, sanitizeUntrustedText } from './src/server/research.ts';
import { newId } from './src/server/store.ts';
import type {
  AttributionTag,
  CompetitorProfile,
  ContradictionRecord,
  EpistemicClass,
  OutcomeRecord,
  ProjectCreateInput,
  ProjectWorkspace,
  PromptId,
  ProviderId,
  RetentionPolicy,
  TaskRouteId,
  VerificationStatus,
} from './src/types.ts';

const VALID_RETENTION: RetentionPolicy[] = ['indefinite', '30d', '90d', '365d'];
const VALID_CONTRADICTION_RESOLUTIONS: ContradictionRecord['resolution_status'][] = [
  'open',
  'investigating',
  'resolved_a',
  'resolved_b',
  'scoped_both',
  'unresolvable',
];
const VALID_QUESTION_STATUSES = [
  'open',
  'investigating',
  'resolved',
  'deferred_budget',
  'unresolvable',
  'access_restricted',
];
const VALID_EPISTEMIC_CLASSES: EpistemicClass[] = [
  'verified_fact',
  'official_rule',
  'empirical_observation',
  'statistical_estimate',
  'model_hypothesis',
  'speculation',
];
const VALID_VERIFICATION_STATUSES: VerificationStatus[] = [
  'verified',
  'unverified',
  'disputed',
  'contradicted',
  'expired',
  'access_restricted',
];

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '2mb' }));

const orchestrator = new WinEngineOrchestrator();

// --- API Routes ---

app.get('/api/projects', (_req, res) => {
  res.json(orchestrator.store.listProjects());
});

app.post('/api/projects', (req, res) => {
  const body = req.body as Partial<ProjectCreateInput>;
  if (!body.name || typeof body.name !== 'string' || !body.name.trim()) {
    res.status(400).json({ error: 'Project name is required.' });
    return;
  }
  const project = orchestrator.createProject({
    name: body.name,
    reference_url: body.reference_url,
    description: body.description ?? '',
    rules_text: body.rules_text ?? '',
    integrity_mode: body.integrity_mode,
    retention_policy: body.retention_policy,
    objectives: body.objectives ?? [],
    constraints: body.constraints ?? [],
    competitors: body.competitors ?? [],
    competitor_profiles: body.competitor_profiles ?? [],
    additional_context: body.additional_context ?? '',
  });
  res.status(201).json(project);
});

app.post('/api/projects/import', (req, res) => {
  try {
    const project = orchestrator.store.importWorkspace(req.body as Partial<ProjectWorkspace>);
    res.status(201).json({
      project,
      workspace: orchestrator.getWorkspace(project.id),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

app.delete('/api/projects/:id', (req, res) => {
  const deleted = orchestrator.store.deleteProject(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/projects/:id/workspace', (req, res) => {
  const workspace = orchestrator.getWorkspace(req.params.id);
  if (!workspace) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json(workspace);
});

app.put('/api/projects/:id/competitors', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const rawList = Array.isArray(req.body?.competitor_profiles)
    ? req.body.competitor_profiles
    : null;
  if (!rawList) {
    res.status(400).json({ error: 'competitor_profiles array is required.' });
    return;
  }

  const sanitizedProfiles: CompetitorProfile[] = rawList
    .filter((item: unknown) => item && typeof item === 'object')
    .map((item: Partial<CompetitorProfile>) => {
      const name = sanitizeUntrustedText(String(item.name ?? '').trim()).sanitized.slice(0, 100);
      const capabilities = Array.isArray(item.capabilities)
        ? item.capabilities
            .map((c) => sanitizeUntrustedText(String(c).trim()).sanitized.slice(0, 140))
            .filter(Boolean)
        : [];
      const incentives = sanitizeUntrustedText(String(item.incentives ?? '').trim()).sanitized.slice(0, 300);
      const likely_responses = Array.isArray(item.likely_responses)
        ? item.likely_responses
            .map((r) => sanitizeUntrustedText(String(r).trim()).sanitized.slice(0, 180))
            .filter(Boolean)
        : [];
      const threat_level: CompetitorProfile['threat_level'] =
        item.threat_level === 'low' || item.threat_level === 'high' ? item.threat_level : 'medium';
      const evidence_urls = Array.isArray(item.evidence_urls)
        ? item.evidence_urls
            .map((u) => String(u).trim())
            .filter((u) => /^https?:\/\//i.test(u))
            .slice(0, 8)
        : [];
      return { name, capabilities, incentives, likely_responses, threat_level, evidence_urls };
    })
    .filter((p: CompetitorProfile) => p.name.length > 0);

  proj.competitor_profiles = sanitizedProfiles;
  proj.competitors = Array.from(new Set(sanitizedProfiles.map((p) => p.name)));
  orchestrator.store.saveProject(proj);

  orchestrator.store.logActivity({
    project_id: proj.id,
    category: 'competitors_updated',
    severity: 'info',
    actor: 'operator',
    message: `Updated ${sanitizedProfiles.length} documented competitor profile(s).`,
  });

  res.json({
    competitor_profiles: sanitizedProfiles,
    workspace: orchestrator.getWorkspace(proj.id),
  });
});

app.post('/api/projects/:id/budget', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  if (typeof req.body?.max_requests === 'number') {
    proj.budget.max_requests = Math.max(8, Math.min(500, Math.round(req.body.max_requests)));
  }
  if (typeof req.body?.max_web_fetches === 'number') {
    proj.budget.max_web_fetches = Math.max(0, Math.min(100, Math.round(req.body.max_web_fetches)));
  }
  if (typeof req.body?.reserve_for_synthesis_pct === 'number') {
    proj.budget.reserve_for_synthesis_pct = Math.max(
      5,
      Math.min(50, Math.round(req.body.reserve_for_synthesis_pct))
    );
  }
  if (
    typeof req.body?.retention_policy === 'string' &&
    VALID_RETENTION.includes(req.body.retention_policy as RetentionPolicy)
  ) {
    proj.retention_policy = req.body.retention_policy as RetentionPolicy;
  }
  orchestrator.store.saveProject(proj);
  orchestrator.store.logActivity({
    project_id: proj.id,
    category: 'budget_updated',
    severity: 'info',
    actor: 'operator',
    message: `Updated budget ceilings: ${proj.budget.max_requests} req, ${proj.budget.max_web_fetches} web fetches, ${proj.budget.reserve_for_synthesis_pct}% reserve, retention ${proj.retention_policy}.`,
  });
  res.json(orchestrator.getWorkspace(proj.id));
});

app.post('/api/projects/:id/run', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  if (proj.status === 'running') {
    res.status(202).json({
      status: 'running',
      workspace: orchestrator.getWorkspace(req.params.id),
    });
    return;
  }

  const options = {
    includeWebResearch: req.body?.includeWebResearch !== false,
    trials: typeof req.body?.trials === 'number' ? req.body.trials : undefined,
    seed: typeof req.body?.seed === 'number' ? req.body.seed : undefined,
    opponent_aggression:
      typeof req.body?.opponent_aggression === 'number' ? req.body.opponent_aggression : undefined,
    uncertainty_spread:
      typeof req.body?.uncertainty_spread === 'number' ? req.body.uncertainty_spread : undefined,
    reserve_ratio: typeof req.body?.reserve_ratio === 'number' ? req.body.reserve_ratio : undefined,
  };

  proj.status = 'running';
  proj.current_stage = 'profiling';
  proj.last_error = undefined;
  orchestrator.store.saveProject(proj);

  void orchestrator.runPipeline(req.params.id, options).catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Pipeline run failed for ${req.params.id}:`, msg);
  });

  res.status(202).json({
    status: 'running',
    workspace: orchestrator.getWorkspace(req.params.id),
  });
});

app.post('/api/projects/:id/cancel', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  proj.status = 'cancelled';
  orchestrator.store.saveProject(proj);
  orchestrator.store.logActivity({
    project_id: proj.id,
    category: 'pipeline_cancelled',
    severity: 'warning',
    actor: 'operator',
    message: 'Cancelled active optimization pipeline.',
  });
  res.json({ status: 'cancelled' });
});

app.post('/api/projects/:id/research', async (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  try {
    const query = typeof req.body?.query === 'string' ? req.body.query : undefined;
    const result = await orchestrator.research.runAutonomousWebResearch(proj, query);
    res.json({
      ...result,
      workspace: orchestrator.getWorkspace(proj.id),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

app.post('/api/projects/:id/evidence', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const finding = typeof req.body?.finding === 'string' ? req.body.finding.trim() : '';
  const source = typeof req.body?.source === 'string' ? req.body.source.trim() : 'user_entry';
  if (!finding) {
    res.status(400).json({ error: 'Finding text is required.' });
    return;
  }
  const epistemicClass: EpistemicClass = req.body?.epistemic_class ?? 'empirical_observation';
  const verificationStatus: VerificationStatus = req.body?.verification_status ?? 'unverified';
  const result = orchestrator.research.ingestEvidence({
    project_id: proj.id,
    finding,
    source,
    source_title: typeof req.body?.source_title === 'string' ? req.body.source_title : undefined,
    source_type: 'user_input',
    published_at:
      typeof req.body?.published_at === 'string' && req.body.published_at.trim()
        ? req.body.published_at.trim()
        : undefined,
    extracted_claim:
      typeof req.body?.extracted_claim === 'string' && req.body.extracted_claim.trim()
        ? req.body.extracted_claim.trim()
        : undefined,
    reliability: typeof req.body?.reliability === 'number' ? req.body.reliability : 0.75,
    confidence: typeof req.body?.confidence === 'number' ? req.body.confidence : 0.75,
    relevance: typeof req.body?.relevance === 'number' ? req.body.relevance : 0.85,
    epistemic_class: epistemicClass,
    verification_status: verificationStatus,
    taint_level: 'operator_input',
  });
  res.status(201).json({
    ...result,
    workspace: orchestrator.getWorkspace(proj.id),
  });
});

app.post('/api/projects/:id/evidence/fetch-url', async (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!url || !/^https?:\/\//i.test(url)) {
    res.status(400).json({ error: 'A valid public http:// or https:// URL is required.' });
    return;
  }
  try {
    const result = await orchestrator.research.fetchAndIngestUrl(proj, url);
    res.status(201).json({
      ...result,
      workspace: orchestrator.getWorkspace(proj.id),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

app.post('/api/projects/:id/evidence/verify-all', async (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const rawLimit = typeof req.body?.limit === 'number' ? req.body.limit : 8;
  const limit = Math.max(1, Math.min(20, Math.round(rawLimit)));
  try {
    const summary = await orchestrator.research.verifyAllCitations(proj.id, limit);
    res.json({
      summary,
      workspace: orchestrator.getWorkspace(proj.id),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

app.post('/api/projects/:id/evidence/:evId/verify', async (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  try {
    const out = await orchestrator.research.verifyEvidenceCitation(proj.id, req.params.evId);
    if (!out) {
      res.status(404).json({ error: 'Evidence record not found.' });
      return;
    }
    res.json({
      ...out,
      workspace: orchestrator.getWorkspace(proj.id),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

app.patch('/api/projects/:id/evidence/:evId', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const ev = orchestrator.store.getEvidence(proj.id, req.params.evId);
  if (!ev) {
    res.status(404).json({ error: 'Evidence record not found.' });
    return;
  }
  if (typeof req.body?.finding === 'string') {
    const cleaned = sanitizeUntrustedText(req.body.finding.trim()).sanitized;
    if (!cleaned) {
      res.status(400).json({ error: 'Finding text cannot be empty.' });
      return;
    }
    ev.finding = cleaned;
  }
  if (typeof req.body?.source === 'string' && req.body.source.trim()) {
    ev.source = req.body.source.trim().slice(0, 500);
  }
  if (typeof req.body?.source_title === 'string') {
    ev.source_title = sanitizeUntrustedText(req.body.source_title.trim()).sanitized.slice(0, 160) || undefined;
  }
  if (typeof req.body?.published_at === 'string') {
    const rawPub = req.body.published_at.trim();
    ev.published_at = /^\d{4}-\d{2}-\d{2}/.test(rawPub) ? rawPub.slice(0, 10) : undefined;
  }
  if (typeof req.body?.extracted_claim === 'string') {
    ev.extracted_claim =
      sanitizeUntrustedText(req.body.extracted_claim.trim()).sanitized.slice(0, 220) || undefined;
  }
  if (
    typeof req.body?.epistemic_class === 'string' &&
    VALID_EPISTEMIC_CLASSES.includes(req.body.epistemic_class as EpistemicClass)
  ) {
    ev.epistemic_class = req.body.epistemic_class as EpistemicClass;
  }
  if (
    typeof req.body?.verification_status === 'string' &&
    VALID_VERIFICATION_STATUSES.includes(req.body.verification_status as VerificationStatus)
  ) {
    ev.verification_status = req.body.verification_status as VerificationStatus;
  }
  if (typeof req.body?.reliability === 'number' && Number.isFinite(req.body.reliability)) {
    ev.reliability = Math.max(0, Math.min(1, req.body.reliability));
  }
  if (typeof req.body?.confidence === 'number' && Number.isFinite(req.body.confidence)) {
    ev.confidence = Math.max(0, Math.min(1, req.body.confidence));
  }
  const numericCheck = detectNumericalAssumptions(
    ev.finding,
    ev.source_type,
    ev.verification_status,
    ev.citation_check
  );
  ev.numerical_assumption_status = numericCheck.status;
  ev.unsupported_numbers = numericCheck.unsupported_numbers;
  orchestrator.store.saveEvidence(ev);
  orchestrator.store.logActivity({
    project_id: proj.id,
    category: 'evidence_updated',
    severity: 'info',
    actor: 'operator',
    message: `Updated evidence record ${ev.id}.`,
    linked_entity_type: 'evidence',
    linked_entity_id: ev.id,
  });
  res.json({
    evidence: ev,
    workspace: orchestrator.getWorkspace(proj.id),
  });
});

app.delete('/api/projects/:id/evidence/:evId', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const deleted = orchestrator.store.deleteEvidence(proj.id, req.params.evId);
  if (!deleted) {
    res.status(404).json({ error: 'Evidence record not found.' });
    return;
  }
  orchestrator.store.logActivity({
    project_id: proj.id,
    category: 'evidence_deleted',
    severity: 'warning',
    actor: 'operator',
    message: `Removed evidence record ${req.params.evId}.`,
  });
  res.json({
    deleted: true,
    workspace: orchestrator.getWorkspace(proj.id),
  });
});

app.post('/api/projects/:id/contradictions/:cid/resolve', (req, res) => {
  const resolution = req.body?.resolution as ContradictionRecord['resolution_status'];
  if (!resolution || !VALID_CONTRADICTION_RESOLUTIONS.includes(resolution)) {
    res.status(400).json({ error: 'Valid resolution status is required.' });
    return;
  }
  const updated = orchestrator.research.resolveContradiction(
    req.params.id,
    req.params.cid,
    resolution,
    typeof req.body?.rationale === 'string' ? req.body.rationale : undefined
  );
  if (!updated) {
    res.status(404).json({ error: 'Contradiction record not found.' });
    return;
  }
  res.json({
    contradiction: updated,
    workspace: orchestrator.getWorkspace(req.params.id),
  });
});

app.post('/api/projects/:id/questions/:qid', (req, res) => {
  const questions = orchestrator.store.listQuestions(req.params.id);
  const rq = questions.find((q) => q.id === req.params.qid);
  if (!rq) {
    res.status(404).json({ error: 'Research question not found.' });
    return;
  }
  if (typeof req.body?.status === 'string' && VALID_QUESTION_STATUSES.includes(req.body.status)) {
    rq.status = req.body.status;
  }
  if (typeof req.body?.resolution_summary === 'string') {
    rq.resolution_summary = req.body.resolution_summary;
  }
  orchestrator.store.saveQuestion(rq);
  res.json(rq);
});

app.post('/api/projects/:id/simulate', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const allCandidates = orchestrator.store.listCandidates(proj.id);
  if (allCandidates.length === 0) {
    res.status(400).json({
      error: 'Run the strategy pipeline first to generate candidates before simulating.',
    });
    return;
  }
  const latestVersion = Math.max(...allCandidates.map((c) => c.version));
  const candidates = allCandidates.filter((c) => c.version === latestVersion);

  try {
    const exp = orchestrator.simulation.runMonteCarlo(proj, candidates, {
      trials: typeof req.body?.trials === 'number' ? req.body.trials : 2500,
      seed: typeof req.body?.seed === 'number' ? req.body.seed : 42,
      opponent_aggression:
        typeof req.body?.opponent_aggression === 'number' ? req.body.opponent_aggression : 0.5,
      uncertainty_spread:
        typeof req.body?.uncertainty_spread === 'number' ? req.body.uncertainty_spread : 0.25,
      reserve_ratio: typeof req.body?.reserve_ratio === 'number' ? req.body.reserve_ratio : 0.2,
      custom_formula:
        typeof req.body?.custom_formula === 'string' ? req.body.custom_formula : undefined,
    });
    res.status(201).json({
      experiment: exp,
      workspace: orchestrator.getWorkspace(proj.id),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

app.post('/api/projects/:id/strategies/:version/override', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const ver = Number(req.params.version);
  const ms = orchestrator.store.listMasterStrategies(proj.id).find((m) => m.version === ver);
  if (!ms) {
    res.status(404).json({ error: 'Strategy version not found.' });
    return;
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  if (!note) {
    res.status(400).json({ error: 'Override rationale note is required for audit trail.' });
    return;
  }
  ms.readiness_status = 'ready_with_caveats';
  if (ms.quality_gate_report) {
    ms.quality_gate_report.overall_status = 'ready_with_caveats';
    ms.quality_gate_report.operator_override = {
      note,
      overridden_at: new Date().toISOString(),
    };
  }
  orchestrator.store.saveMasterStrategy(ms);
  if (proj.status === 'waiting_escalation') {
    proj.status = 'completed';
    orchestrator.store.saveProject(proj);
  }
  orchestrator.store.logActivity({
    project_id: proj.id,
    category: 'quality_gate_override',
    severity: 'warning',
    actor: 'operator',
    message: `Operator approved escalated Master Strategy v${ver} with caveats. Rationale: ${note}`,
    linked_entity_type: 'master_strategy',
    linked_entity_id: ms.id,
  });
  res.json({ workspace: orchestrator.getWorkspace(proj.id) });
});

app.post('/api/projects/:id/outcomes', (req, res) => {
  const proj = orchestrator.store.getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const actualOutcome =
    typeof req.body?.actual_outcome === 'string' ? req.body.actual_outcome.trim() : '';
  if (!actualOutcome) {
    res.status(400).json({ error: 'Actual outcome is required.' });
    return;
  }
  const outcome: OutcomeRecord = {
    id: newId('out'),
    project_id: proj.id,
    strategy_version: Number(req.body?.strategy_version) || 1,
    predicted_outcome: String(req.body?.predicted_outcome ?? '').trim(),
    predicted_prob:
      typeof req.body?.predicted_prob === 'number' && Number.isFinite(req.body.predicted_prob)
        ? Math.max(0, Math.min(1, req.body.predicted_prob))
        : undefined,
    actual_actions: String(req.body?.actual_actions ?? '').trim(),
    actual_opponent_actions: String(req.body?.actual_opponent_actions ?? '').trim() || undefined,
    actual_outcome: actualOutcome,
    actual_success:
      typeof req.body?.actual_success === 'boolean' ? req.body.actual_success : undefined,
    attribution_tag: (req.body?.attribution_tag as AttributionTag) || undefined,
    outcome_delta_score:
      typeof req.body?.outcome_delta_score === 'number' ? req.body.outcome_delta_score : undefined,
    unexpected_events: Array.isArray(req.body?.unexpected_events)
      ? req.body.unexpected_events.map(String).filter(Boolean)
      : [],
    prediction_error_notes: String(req.body?.prediction_error_notes ?? '').trim(),
    is_actual_user_outcome: true,
    recorded_at: new Date().toISOString(),
  };
  orchestrator.store.saveOutcome(outcome);

  const cal = orchestrator.store.computeCalibration(proj.id);
  if (cal.drift_detected) {
    orchestrator.store.addAlert({
      project_id: proj.id,
      severity: 'warning',
      category: 'calibration_drift',
      message: `Calibration drift detected for '${proj.name}': Brier=${cal.brier_score}, Bias=${cal.mean_bias} across ${cal.scored_outcomes} scored outcomes.`,
    });
  }

  orchestrator.store.logActivity({
    project_id: proj.id,
    category: 'outcome_recorded',
    severity: 'info',
    actor: 'operator',
    message: `Recorded outcome for v${outcome.strategy_version} (${outcome.attribution_tag ?? 'untagged'})${typeof outcome.brier_component === 'number' ? `, Brier component ${outcome.brier_component}` : ''}.`,
    linked_entity_type: 'outcome',
    linked_entity_id: outcome.id,
  });

  res.status(201).json({
    outcome,
    workspace: orchestrator.getWorkspace(proj.id),
  });
});

app.get('/api/projects/:id/export/markdown', (req, res) => {
  const workspace = orchestrator.getWorkspace(req.params.id);
  if (!workspace || workspace.master_strategies.length === 0) {
    res.status(404).send('No master strategy available for export.');
    return;
  }
  const versionParam = req.query.version ? Number(req.query.version) : undefined;
  const ms =
    (versionParam
      ? workspace.master_strategies.find((m) => m.version === versionParam)
      : workspace.master_strategies[0]) ?? workspace.master_strategies[0];

  const md = [
    `# ${workspace.project.name} — Master Strategy (v${ms.version})`,
    ``,
    `- **Readiness Status:** ${ms.readiness_status ?? 'ready'}`,
    `- **Staleness State:** ${ms.staleness_status ?? 'fresh'}`,
    `- **Selected Approach:** ${ms.winning_candidate_title}`,
    `- **Confidence:** ${(ms.confidence_score * 100).toFixed(1)}%`,
    `- **Last Verified:** ${ms.last_verified_at}`,
    `- **Formula:** \`${ms.score_formula}\``,
    ``,
    `> ${ms.confidence_rationale}`,
    ``,
    `## Executive Overview`,
    ms.executive_overview,
    ``,
    ...(ms.tradeoff_analysis ? [`## Pareto Trade-Off Analysis`, ms.tradeoff_analysis, ``] : []),
    ...(ms.execution_configuration && ms.execution_configuration.length > 0
      ? [
          `## Execution Configuration`,
          `| Parameter | Value | Rationale |`,
          `|---|---|---|`,
          ...ms.execution_configuration.map(
            (p) => `| ${p.key} | ${p.value}${p.unit ? ' ' + p.unit : ''} | ${p.rationale} |`
          ),
          ``,
        ]
      : []),
    `## Competition Analysis`,
    ms.competition_analysis,
    ``,
    `## Recommended Approach`,
    ms.recommended_approach,
    ``,
    `## Detailed Strategy`,
    ms.detailed_strategy,
    ``,
    `## Tactical Instructions`,
    ...ms.tactical_instructions.map((t, i) => `${i + 1}. ${t}`),
    ``,
    `## Decision Tree`,
    ...ms.decision_tree.map(
      (d) => `- **If** ${d.condition} (${d.metric_trigger}) -> **Then** ${d.action}`
    ),
    ``,
    `## Contingencies`,
    ...ms.contingencies.map(
      (c) => `- **[${String(c.priority || 'medium').toUpperCase()}]** ${c.trigger}: ${c.response}`
    ),
    ``,
    `## Opponent Analysis`,
    ms.opponent_analysis,
    ``,
    ...(ms.temporal_integrity
      ? [
          `## Temporal Integrity & Recalculated Timeline`,
          `- **Reference Date:** ${ms.temporal_integrity.reference_date}`,
          `- **Status:** ${ms.temporal_integrity.status.toUpperCase()} — ${ms.temporal_integrity.summary}`,
          ...ms.temporal_integrity.recalculated_timeline.map(
            (p) => `- **${p.target_date}** — ${p.phase}: ${p.rationale}`
          ),
          ``,
        ]
      : []),
    ...(ms.financial_justifications && ms.financial_justifications.length > 0
      ? [
          `## Quantitative & Financial Justifications`,
          ...ms.financial_justifications.flatMap((fj) => [
            `### ${fj.recommendation} (${fj.metric_or_amount})`,
            `- **Source:** ${fj.source}`,
            `- **Calculation:** \`${fj.calculation}\``,
            `- **Sensitivity:** Downside: ${fj.sensitivity_analysis.downside_case} | Base: ${fj.sensitivity_analysis.base_case} | Upside: ${fj.sensitivity_analysis.upside_case} (Driver: ${fj.sensitivity_analysis.key_driver})`,
            ``,
          ]),
        ]
      : []),
    ...(ms.opponent_responses && ms.opponent_responses.length > 0
      ? [
          `## Competitor Response Matrix`,
          `| Competitor | Documented Capability | Incentive | Plausible Response | Counter-Move |`,
          `|---|---|---|---|---|`,
          ...ms.opponent_responses.map(
            (r) =>
              `| ${r.competitor} | ${r.documented_capability} | ${r.incentive} | ${r.plausible_response} | ${r.counter_move} |`
          ),
          ``,
        ]
      : []),
    `## Risks & Weaknesses`,
    ...ms.risks_and_weaknesses.map((r) => `- ${r}`),
    ``,
    `## Unresolved Uncertainties`,
    ...ms.unresolved_uncertainties.map((u) => `- ${u}`),
    ``,
    ...(ms.unfinished_work_report && ms.unfinished_work_report.length > 0
      ? [`## Unfinished Work (Budget / Degradation)`, ...ms.unfinished_work_report.map((w) => `- ${w}`), ``]
      : []),
    `## Reassessment Triggers`,
    ...ms.reassessment_triggers.map((t) => `- ${t}`),
  ].join('\n');

  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${workspace.project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-v${ms.version}.md"`
  );
  res.send(md);
});

app.get('/api/projects/:id/export/json', (req, res) => {
  const workspace = orchestrator.getWorkspace(req.params.id);
  if (!workspace) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${workspace.project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-workspace.json"`
  );
  res.send(JSON.stringify(workspace, null, 2));
});

app.post('/api/tools/sanitize', (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  res.json(sanitizeUntrustedText(text));
});

app.get('/api/system/intelligence', (_req, res) => {
  res.json({
    endpoints: orchestrator.router.getSnapshots(),
    alerts: orchestrator.store.listAlerts(),
    attempts: orchestrator.store.listAttempts(60),
    activity: orchestrator.store.listActivity(undefined, 50),
    benchmarks: orchestrator.store.listBenchmarks(),
    gemini_configured: orchestrator.router.isConfigured(),
    store_stats: orchestrator.store.getStats(),
  });
});

app.post('/api/system/benchmarks/run', (_req, res) => {
  const run = runGoldenBenchmarkSuite();
  orchestrator.store.saveBenchmark(run);
  orchestrator.store.logActivity({
    category: 'benchmark_completed',
    severity: run.failed === 0 ? 'info' : 'warning',
    actor: 'system',
    message: `Golden Benchmark ${run.benchmark_suite_version} completed: ${run.passed}/${run.sample_size} passed (95% CI ${run.ci_95_low}–${run.ci_95_high}).`,
  });
  res.status(201).json(run);
});

app.post('/api/system/circuits/:endpointId/reset', (req, res) => {
  const ok = orchestrator.router.resetCircuit(req.params.endpointId);
  if (!ok) {
    res.status(404).json({ error: 'Endpoint route not found.' });
    return;
  }
  res.json({ ok: true, endpoints: orchestrator.router.getSnapshots() });
});

app.post('/api/system/alerts/:alertId/ack', (req, res) => {
  const alert = orchestrator.store.acknowledgeAlert(req.params.alertId);
  if (!alert) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  res.json(alert);
});

// --- Multi-Provider Settings, Testing & Routing API (keys stay strictly server-side) ---

app.get('/api/settings/providers', (_req, res) => {
  res.json(orchestrator.router.vault.getPublicSnapshot());
});

app.put('/api/settings/providers/:providerId', (req, res) => {
  try {
    const providerId = req.params.providerId as ProviderId;
    const updated = orchestrator.router.vault.updateProvider(providerId, {
      api_key: typeof req.body?.api_key === 'string' ? req.body.api_key : undefined,
      clear_key: req.body?.clear_key === true,
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      default_model:
        typeof req.body?.default_model === 'string' ? req.body.default_model : undefined,
      base_url: typeof req.body?.base_url === 'string' ? req.body.base_url : undefined,
    });
    orchestrator.router.clearProviderCircuits(providerId);
    orchestrator.store.logActivity({
      category: 'settings_updated',
      severity: 'info',
      actor: 'operator',
      message: `Updated provider '${updated.name}' (enabled: ${updated.enabled}, key: ${updated.key_source}, default model: ${updated.default_model || 'unset'}).`,
    });
    res.json({
      provider: updated,
      settings: orchestrator.router.vault.getPublicSnapshot(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

app.post('/api/settings/providers/:providerId/test', async (req, res) => {
  const providerId = req.params.providerId as ProviderId;
  const modelOverride =
    typeof req.body?.model_name === 'string' && req.body.model_name.trim()
      ? req.body.model_name.trim()
      : undefined;

  // Optionally save an entered key before testing if the user explicitly passed one? No — keep test clean unless saved.
  const result = await orchestrator.router.testProvider(providerId, modelOverride);
  orchestrator.store.logActivity({
    category: 'provider_test',
    severity: result.ok ? 'info' : 'warning',
    actor: 'operator',
    message: `Provider test ${providerId}/${result.model_name}: ${result.ok ? 'connected' : 'failed'} (${result.latency_ms}ms).`,
  });
  res.json({
    result,
    settings: orchestrator.router.vault.getPublicSnapshot(),
  });
});

app.put('/api/settings/routing', (req, res) => {
  try {
    const snapshot = orchestrator.router.vault.updateRouting({
      task_routes: req.body?.task_routes as Partial<Record<TaskRouteId, unknown>> | undefined,
      constant_backups: req.body?.constant_backups,
    });
    orchestrator.router.clearProviderCircuits();
    orchestrator.store.logActivity({
      category: 'routing_updated',
      severity: 'info',
      actor: 'operator',
      message: `Saved task routing rankings and ${snapshot.constant_backups.length} constant backup(s).`,
    });
    res.json(snapshot);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

// --- Customizable AI Analysis Prompts API ---

app.get('/api/settings/prompts', (_req, res) => {
  res.json(orchestrator.prompts.getSnapshot());
});

app.post('/api/settings/prompts/reset-all', (_req, res) => {
  const snapshot = orchestrator.prompts.resetAll();
  orchestrator.store.logActivity({
    category: 'prompts_reset',
    severity: 'info',
    actor: 'operator',
    message: 'Reset all AI analysis prompts and strategy lenses to defaults.',
  });
  res.json(snapshot);
});

app.put('/api/settings/prompts/:promptId', (req, res) => {
  const promptId = req.params.promptId as PromptId;
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  try {
    const updated = orchestrator.prompts.updatePrompt(promptId, text);
    orchestrator.store.logActivity({
      category: 'prompt_updated',
      severity: 'info',
      actor: 'operator',
      message: `${updated.is_custom ? 'Updated custom' : 'Restored default'} prompt '${updated.label}'.`,
    });
    res.json({
      prompt: updated,
      snapshot: orchestrator.prompts.getSnapshot(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

app.post('/api/settings/prompts/:promptId/reset', (req, res) => {
  const promptId = req.params.promptId as PromptId;
  try {
    const updated = orchestrator.prompts.resetPrompt(promptId);
    orchestrator.store.logActivity({
      category: 'prompt_reset',
      severity: 'info',
      actor: 'operator',
      message: `Reset prompt '${updated.label}' to default.`,
    });
    res.json({
      prompt: updated,
      snapshot: orchestrator.prompts.getSnapshot(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

// --- Frontend / Vite Mounting ---

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // When HMR/WS are disabled, Vite 8's client script still attempts a WebSocket connect
    // to port 24678. Keep all client exports (updateStyle, createHotContext, etc.) intact
    // while disabling only the failing WebSocket connect call.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in middleware mode */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(500).send('Frontend build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WIN//ENGINE server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start WIN//ENGINE server:', err);
  process.exit(1);
});
