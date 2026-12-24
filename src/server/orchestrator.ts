import type {
  MasterStrategy,
  PipelineProgress,
  PipelineProgressLogEntry,
  Project,
  ProjectCreateInput,
  ProjectWorkspace,
  StalenessState,
  WorkflowStage,
} from '../types.ts';
import { PromptStore } from './prompts.ts';
import { AutonomousResearchEngine, computeEvidenceStaleness } from './research.ts';
import { IntelligenceRouter } from './router.ts';
import { SimulationEngine } from './simulation.ts';
import { KnowledgeStore, newId } from './store.ts';
import { StrategicReasoningEngine } from './strategy.ts';

const TOTAL_PIPELINE_STEPS = 7;

export class WinEngineOrchestrator {
  public readonly store: KnowledgeStore;
  public readonly router: IntelligenceRouter;
  public readonly prompts: PromptStore;
  public readonly research: AutonomousResearchEngine;
  public readonly simulation: SimulationEngine;
  public readonly strategy: StrategicReasoningEngine;
  private readonly liveProgress = new Map<string, PipelineProgress>();

  constructor() {
    this.store = new KnowledgeStore();
    this.router = new IntelligenceRouter(this.store);
    this.prompts = new PromptStore();
    this.research = new AutonomousResearchEngine(this.store, this.router, this.prompts);
    this.simulation = new SimulationEngine(this.store);
    this.strategy = new StrategicReasoningEngine(this.store, this.router, this.prompts);
  }

  private setProgress(
    projectId: string,
    patch: Partial<PipelineProgress>,
    persist = false
  ): PipelineProgress {
    const now = new Date().toISOString();
    const existing = this.liveProgress.get(projectId) ?? {
      started_at: now,
      updated_at: now,
      active_stage: 'profiling' as WorkflowStage,
      stage_label: 'Profiling Environment',
      detail: 'Preparing optimization pipeline.',
      completed_steps: 0,
      total_steps: TOTAL_PIPELINE_STEPS,
      fallback_count: 0,
      log: [],
    };
    const next: PipelineProgress = {
      ...existing,
      ...patch,
      updated_at: now,
      log: patch.log ?? existing.log,
    };
    this.liveProgress.set(projectId, next);
    if (persist) {
      const proj = this.store.getProject(projectId);
      if (proj) {
        proj.progress = next;
        this.store.saveProject(proj);
      }
    }
    return next;
  }

  private pushProgressLog(
    projectId: string,
    stage: WorkflowStage,
    message: string,
    extra?: { model?: string; is_fallback?: boolean }
  ): void {
    const cur = this.liveProgress.get(projectId);
    if (!cur) return;
    const now = new Date().toISOString();
    const entry: PipelineProgressLogEntry = {
      at: now,
      stage,
      message,
      ...(extra?.model ? { model: extra.model } : {}),
      ...(extra?.is_fallback ? { is_fallback: true } : {}),
    };
    cur.updated_at = now;
    cur.log = [...cur.log.slice(-39), entry];
    this.liveProgress.set(projectId, cur);
  }

  createProject(input: ProjectCreateInput): Project {
    const now = new Date().toISOString();
    const cleanedProfiles = Array.isArray(input.competitor_profiles)
      ? input.competitor_profiles
          .filter((p) => p && typeof p.name === 'string' && p.name.trim().length > 0)
          .map((p) => ({
            name: p.name.trim().slice(0, 100),
            capabilities: Array.isArray(p.capabilities)
              ? p.capabilities.map((c) => String(c).trim()).filter(Boolean)
              : [],
            incentives: typeof p.incentives === 'string' ? p.incentives.trim().slice(0, 300) : '',
            likely_responses: Array.isArray(p.likely_responses)
              ? p.likely_responses.map((r) => String(r).trim()).filter(Boolean)
              : [],
            threat_level:
              p.threat_level === 'low' || p.threat_level === 'high' ? p.threat_level : ('medium' as const),
            evidence_urls: Array.isArray(p.evidence_urls)
              ? p.evidence_urls.map((u) => String(u).trim()).filter(Boolean)
              : [],
          }))
      : [];
    const bareCompetitors = Array.isArray(input.competitors)
      ? input.competitors.map((c) => c.trim()).filter(Boolean)
      : [];
    const mergedCompetitors =
      cleanedProfiles.length > 0
        ? Array.from(new Set([...cleanedProfiles.map((p) => p.name), ...bareCompetitors]))
        : bareCompetitors;

    const project: Project = {
      id: newId('proj'),
      name: input.name.trim(),
      reference_url: input.reference_url?.trim() || undefined,
      description: input.description.trim(),
      rules_text: input.rules_text?.trim() ?? '',
      integrity_mode: input.integrity_mode ?? 'standard',
      retention_policy: input.retention_policy ?? 'indefinite',
      staleness_state: 'fresh',
      objectives: Array.isArray(input.objectives) ? input.objectives : [],
      constraints: Array.isArray(input.constraints)
        ? input.constraints.map((c) => c.trim()).filter(Boolean)
        : [],
      competitors: mergedCompetitors,
      competitor_profiles: cleanedProfiles,
      additional_context: input.additional_context?.trim() ?? '',
      status: 'pending',
      current_stage: 'initialized',
      budget: {
        max_requests: 60,
        max_runtime_seconds: 300,
        max_web_fetches: 15,
        max_cost_usd: 5.0,
        reserve_for_synthesis_pct: 15,
        requests_used: 0,
        web_fetches_used: 0,
        cost_used_usd: 0,
        projected_requests: 8,
        alert_thresholds_pct: [60, 85, 95],
      },
      created_at: now,
      updated_at: now,
    };
    this.store.saveProject(project);
    this.research.buildInitialProfile(project);
    this.research.identifyResearchQuestions(project);
    this.store.logActivity({
      project_id: project.id,
      category: 'project_created',
      severity: 'info',
      actor: 'operator',
      message: `Created competitive project '${project.name}' (integrity: ${project.integrity_mode}).`,
      linked_entity_type: 'project',
      linked_entity_id: project.id,
    });
    return project;
  }

  private computeStaleness(projectId: string): StalenessState {
    const openContradictions = this.store
      .listContradictions(projectId)
      .filter((c) => c.resolution_status === 'open').length;
    const calibration = this.store.computeCalibration(projectId);
    const latest = this.store.listMasterStrategies(projectId)[0];

    if (calibration.drift_detected) return 'stale';
    if (latest?.valid_until && new Date(latest.valid_until).getTime() < Date.now()) {
      return 'stale';
    }
    if (openContradictions > 0) return 'aging';
    if (latest) {
      const ageDays = (Date.now() - new Date(latest.last_verified_at).getTime()) / 86_400_000;
      if (ageDays > 21) return 'aging';
    }
    return 'fresh';
  }

  getWorkspace(projectId: string): ProjectWorkspace | undefined {
    const project = this.store.getProject(projectId);
    if (!project) return undefined;

    const evidence = this.store.listEvidence(projectId).map((e) => ({
      ...e,
      staleness_status: computeEvidenceStaleness(e),
    }));
    const stalenessState = this.computeStaleness(projectId);
    const calibration = this.store.computeCalibration(projectId);
    const progress = this.liveProgress.get(projectId) ?? project.progress;

    return {
      project: {
        ...project,
        staleness_state: stalenessState,
        ...(progress ? { progress } : {}),
      },
      evidence,
      contradictions: this.store.listContradictions(projectId),
      claims: this.store.listClaims(projectId),
      questions: this.store.listQuestions(projectId),
      candidates: this.store.listCandidates(projectId),
      experiments: this.store.listExperiments(projectId),
      master_strategies: this.store.listMasterStrategies(projectId).map((ms) => ({
        ...ms,
        staleness_status: stalenessState,
      })),
      outcomes: this.store.listOutcomes(projectId),
      activity: this.store.listActivity(projectId, 40),
      calibration,
    };
  }

  private assertNotCancelled(projectId: string): Project {
    const current = this.store.getProject(projectId);
    if (!current) throw new Error(`Project '${projectId}' not found.`);
    if (current.status === 'cancelled') {
      throw new Error('Workflow was cancelled by user.');
    }
    return current;
  }

  private checkBudgetAlerts(project: Project, projectedAdd: number): void {
    const maxReq = Math.max(1, project.budget.max_requests);
    const used = project.budget.requests_used;
    const projected = used + projectedAdd;
    project.budget.projected_requests = projected;
    const pct = (used / maxReq) * 100;

    if (projected > maxReq) {
      this.store.addAlert({
        project_id: project.id,
        severity: 'warning',
        category: 'budget_threshold',
        message: `Projected requests (${projected}) exceed budget ceiling (${maxReq}) for '${project.name}'.`,
      });
    } else if (pct >= 85) {
      this.store.addAlert({
        project_id: project.id,
        severity: 'warning',
        category: 'budget_threshold',
        message: `Project '${project.name}' has consumed ${Math.round(pct)}% of its request ceiling (${used}/${maxReq}).`,
      });
    }
    this.store.saveProject(project);
  }

  async runPipeline(
    projectId: string,
    options?: {
      includeWebResearch?: boolean;
      trials?: number;
      seed?: number;
      opponent_aggression?: number;
      uncertainty_spread?: number;
      reserve_ratio?: number;
    }
  ): Promise<MasterStrategy> {
    let project = this.store.getProject(projectId);
    if (!project) throw new Error(`Project '${projectId}' not found.`);

    const existingVersions = this.store.listMasterStrategies(projectId);
    const nextVersion = existingVersions.length > 0 ? existingVersions[0].version + 1 : 1;
    const unfinishedWorkReport: string[] = [];

    // Clear stale transient cooldowns from earlier runs while keeping permanent 404/auth blocks
    this.router.resetTransientCircuits();

    const reserveFloor = Math.ceil(
      project.budget.max_requests * ((project.budget.reserve_for_synthesis_pct ?? 15) / 100)
    );
    const remainingBudget = project.budget.max_requests - project.budget.requests_used;

    const startedAt = new Date().toISOString();
    this.liveProgress.set(projectId, {
      started_at: startedAt,
      updated_at: startedAt,
      active_stage: 'profiling',
      stage_label: 'Profiling Environment',
      detail: 'Identifying domain profile and high-EVOI research questions.',
      completed_steps: 0,
      total_steps: TOTAL_PIPELINE_STEPS,
      fallback_count: 0,
      log: [
        {
          at: startedAt,
          stage: 'profiling',
          message: `Pipeline v${nextVersion} started (remaining budget: ${remainingBudget} requests, synthesis reserve: ${reserveFloor}).`,
        },
      ],
    });

    project.status = 'running';
    project.last_error = undefined;
    project.current_stage = 'profiling';
    project.progress = this.liveProgress.get(projectId);
    this.store.saveProject(project);
    this.checkBudgetAlerts(project, options?.includeWebResearch !== false ? 8 : 7);

    this.router.setProgressListener(projectId, (ev) => {
      const cur = this.liveProgress.get(projectId);
      if (!cur) return;
      if (ev.model) cur.active_model = ev.model;
      if (ev.is_fallback) {
        cur.fallback_count += 1;
        cur.last_fallback_note = ev.message;
      }
      this.pushProgressLog(projectId, cur.active_stage, ev.message, {
        model: ev.model,
        is_fallback: ev.is_fallback,
      });
    });

    this.store.logActivity({
      project_id: projectId,
      category: 'pipeline_started',
      severity: 'info',
      actor: 'autonomous_agent',
      message: `Started optimization pipeline v${nextVersion} (remaining budget: ${remainingBudget} requests, synthesis reserve: ${reserveFloor}).`,
    });

    try {
      // Stage 1: Profile & Gap Detection
      this.research.buildInitialProfile(project);
      this.research.identifyResearchQuestions(project);
      this.pushProgressLog(projectId, 'profiling', 'Competitive profile and research queue updated.');
      project = this.assertNotCancelled(projectId);

      // Stage 2: Autonomous Grounded Web Research (respects budget & reserve floor)
      const canRunResearch =
        options?.includeWebResearch !== false &&
        project.budget.web_fetches_used < project.budget.max_web_fetches &&
        project.budget.max_requests - project.budget.requests_used > reserveFloor + 1;

      if (options?.includeWebResearch !== false && !canRunResearch) {
        unfinishedWorkReport.push(
          'Autonomous web research deferred to preserve request budget / synthesis reserve.'
        );
        for (const q of this.store.listQuestions(projectId).filter((q) => q.status === 'open')) {
          q.status = 'deferred_budget';
          this.store.saveQuestion(q);
        }
        this.setProgress(projectId, {
          active_stage: 'researching',
          stage_label: 'Web Research Deferred',
          detail: 'Preserving request budget and synthesis reserve.',
          completed_steps: 2,
        }, true);
        this.pushProgressLog(projectId, 'researching', 'Web research deferred to protect synthesis budget reserve.');
      } else if (canRunResearch) {
        project.current_stage = 'researching';
        this.setProgress(projectId, {
          active_stage: 'researching',
          stage_label: 'Grounded Web Research',
          detail: 'Gathering verified facts and rules for open research questions.',
          completed_steps: 1,
        }, true);
        try {
          const researchOut = await this.research.runAutonomousWebResearch(project);
          project.budget.requests_used += 1;
          this.pushProgressLog(
            projectId,
            'researching',
            `Added ${researchOut.added.length} evidence finding(s) from ${researchOut.sources.length} source URL(s).`
          );
        } catch (researchErr) {
          const msg = researchErr instanceof Error ? researchErr.message : String(researchErr);
          unfinishedWorkReport.push(`Grounded web research skipped: ${msg.slice(0, 120)}`);
          this.pushProgressLog(projectId, 'researching', `Web research skipped: ${msg.slice(0, 140)}`);
          this.store.addAlert({
            project_id: projectId,
            severity: 'warning',
            category: 'research_degraded',
            message: `Autonomous web research skipped during pipeline run: ${msg.slice(0, 180)}`,
          });
        }
        project.progress = this.liveProgress.get(projectId);
        this.store.saveProject(project);
      } else {
        this.setProgress(projectId, {
          completed_steps: 2,
        });
        this.pushProgressLog(projectId, 'researching', 'Skipped web research per run options.');
      }

      project = this.assertNotCancelled(projectId);

      // Stage 3: Independent 3-Perspective Strategy Generation + Compliance Check
      project.current_stage = 'strategy_generation';
      this.setProgress(projectId, {
        active_stage: 'strategy_generation',
        stage_label: 'Strategy Generation',
        detail: 'Drafting 3 independent strategy perspectives (baseline, asymmetric, robust).',
        completed_steps: 2,
      }, true);
      const candidates = await this.strategy.generateIndependentCandidates(project, nextVersion);
      project.budget.requests_used += candidates.length;
      this.pushProgressLog(projectId, 'strategy_generation', `Generated ${candidates.length} candidate strategies.`);
      project.progress = this.liveProgress.get(projectId);
      this.store.saveProject(project);

      project = this.assertNotCancelled(projectId);

      // Stage 4: Adversarial Red-Team Cross-Examination (R1 min 3 + R2 independent disproof)
      project.current_stage = 'cross_examination';
      this.setProgress(projectId, {
        active_stage: 'cross_examination',
        stage_label: 'Red-Team Cross-Exam',
        detail: 'Running Round 1 (min 3 critiques/candidate) + Round 2 independent disproof on leader.',
        completed_steps: 3,
      }, true);
      await this.strategy.crossExamineCandidates(project, candidates);
      project.budget.requests_used += candidates.length + (candidates.length > 0 ? 1 : 0);
      const totalCritiques = candidates.reduce((s, c) => s + c.critiques.length, 0);
      this.pushProgressLog(
        projectId,
        'cross_examination',
        `Completed adversarial review (${totalCritiques} total distinct critiques incl. Round-2 disproof pass).`
      );
      project.progress = this.liveProgress.get(projectId);
      this.store.saveProject(project);

      project = this.assertNotCancelled(projectId);

      // Stage 5: Compliance Gate Snapshot
      project.current_stage = 'compliance_check';
      this.setProgress(projectId, {
        active_stage: 'compliance_check',
        stage_label: 'Compliance Gate Check',
        detail: 'Validating candidates against documented competition rules and integrity mode.',
        completed_steps: 4,
      }, true);
      this.pushProgressLog(projectId, 'compliance_check', 'Rule compliance and integrity verification checked.');

      // Stage 6: Deterministic Seeded Monte Carlo Simulation & Pareto Optimization
      project.current_stage = 'simulation';
      const trials = options?.trials ?? 2500;
      const seed = options?.seed ?? 42 + nextVersion;
      this.setProgress(projectId, {
        active_stage: 'simulation',
        stage_label: 'Monte Carlo Simulation',
        detail: `Running ${trials.toLocaleString()} deterministic trials (seed ${seed}) and Pareto ranking.`,
        completed_steps: 5,
      }, true);
      const experiment = this.simulation.runMonteCarlo(project, candidates, {
        trials,
        seed,
        opponent_aggression: options?.opponent_aggression ?? 0.5,
        uncertainty_spread: options?.uncertainty_spread ?? 0.25,
        reserve_ratio: options?.reserve_ratio ?? 0.2,
      });
      this.pushProgressLog(
        projectId,
        'simulation',
        `Completed ${experiment.inputs.trials.toLocaleString()} trials (seed ${experiment.seed}).`
      );

      project = this.assertNotCancelled(projectId);

      // Stage 7: Quality Gate & Arbitration
      project.current_stage = 'arbitration';
      this.setProgress(projectId, {
        active_stage: 'arbitration',
        stage_label: 'Quality Gate & Synthesis',
        detail: 'Arbitrating winner and assembling Master Strategy playbook.',
        completed_steps: 6,
      }, true);
      const master = await this.strategy.arbitrateAndSynthesize(
        project,
        candidates,
        experiment,
        nextVersion,
        unfinishedWorkReport
      );
      project.budget.requests_used += 1;
      project.budget.projected_requests = project.budget.requests_used;
      project.current_stage = 'completed';
      project.status =
        master.readiness_status === 'escalated' ? 'waiting_escalation' : 'completed';

      this.pushProgressLog(
        projectId,
        'completed',
        `Master Strategy v${master.version} synthesized (readiness: ${master.readiness_status}, confidence: ${(master.confidence_score * 100).toFixed(1)}%).`
      );
      project.progress = this.setProgress(projectId, {
        active_stage: 'completed',
        stage_label: master.readiness_status === 'escalated' ? 'Escalated for Review' : 'Completed',
        detail: `Master Strategy v${master.version} ready with ${(master.confidence_score * 100).toFixed(1)}% confidence.`,
        completed_steps: TOTAL_PIPELINE_STEPS,
      });
      this.store.saveProject(project);

      this.store.logActivity({
        project_id: projectId,
        category: 'strategy_ready',
        severity: master.readiness_status === 'escalated' ? 'warning' : 'info',
        actor: 'autonomous_agent',
        message: `Master Strategy v${master.version} synthesized (readiness: ${master.readiness_status}, confidence: ${(master.confidence_score * 100).toFixed(1)}%).`,
        linked_entity_type: 'master_strategy',
        linked_entity_id: master.id,
      });

      this.store.addAlert({
        project_id: projectId,
        severity: master.readiness_status === 'escalated' ? 'warning' : 'info',
        category: 'strategy_ready',
        message: `Master Strategy v${master.version} synthesized for '${project.name}' (${master.readiness_status}, confidence ${(master.confidence_score * 100).toFixed(1)}%).`,
      });

      return master;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const latest = this.store.getProject(projectId);
      if (latest && latest.status !== 'cancelled') {
        latest.status = 'failed';
        latest.current_stage = 'failed';
        latest.last_error = msg;
        this.pushProgressLog(projectId, 'failed', `Pipeline failed: ${msg.slice(0, 180)}`);
        latest.progress = this.setProgress(projectId, {
          active_stage: 'failed',
          stage_label: 'Failed',
          detail: msg.slice(0, 180),
        });
        this.store.saveProject(latest);
        this.store.addAlert({
          project_id: projectId,
          severity: 'critical',
          category: 'pipeline_error',
          message: `Pipeline failed for '${latest.name}': ${msg.slice(0, 220)}`,
        });
        this.store.logActivity({
          project_id: projectId,
          category: 'pipeline_error',
          severity: 'critical',
          actor: 'system',
          message: `Pipeline failed: ${msg.slice(0, 200)}`,
        });
      }
      throw err;
    } finally {
      this.router.clearProgressListener(projectId);
    }
  }
}
