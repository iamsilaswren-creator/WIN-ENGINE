import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Search,
  FlaskConical,
  FileCheck2,
  Activity,
  Settings,
  Plus,
  Menu,
  X,
  Sun,
  Moon,
  Command,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { MasterStrategyView } from './components/MasterStrategyView.tsx';
import { NewProjectModal } from './components/NewProjectModal.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { ResearchView } from './components/ResearchView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { StrategyLabView } from './components/StrategyLabView.tsx';
import { SystemIntelligenceView } from './components/SystemIntelligenceView.tsx';
import { ToastHost, type ToastMessage, type ToastTone } from './components/ToastHost.tsx';
import type {
  AttributionTag,
  CompetitorProfile,
  ContradictionRecord,
  EpistemicClass,
  EvidenceFinding,
  Project,
  ProjectCreateInput,
  ProjectWorkspace,
  PromptId,
  PromptsSnapshot,
  ProviderId,
  RetentionPolicy,
  RouterSettingsSnapshot,
  RoutingTarget,
  SystemIntelligenceSnapshot,
  TaskRouteId,
  VerificationStatus,
} from './types.ts';

type WorkspaceTab = 'overview' | 'research' | 'lab' | 'master' | 'system' | 'settings';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'research', label: 'Research', icon: Search },
  { id: 'lab', label: 'Strategy Lab', icon: FlaskConical },
  { id: 'master', label: 'Master Strategy', icon: FileCheck2 },
  { id: 'system', label: 'System Health', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<ProjectWorkspace | null>(null);
  const [systemSnapshot, setSystemSnapshot] = useState<SystemIntelligenceSnapshot | null>(null);
  const [routerSettings, setRouterSettings] = useState<RouterSettingsSnapshot | null>(null);
  const [promptsSnapshot, setPromptsSnapshot] = useState<PromptsSnapshot | null>(null);
  const [runningProjectId, setRunningProjectId] = useState<string | null>(null);
  const [highlightedEvidenceId, setHighlightedEvidenceId] = useState<string | null>(null);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('win_engine_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const pushToast = useCallback((tone: ToastTone, title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('win_engine_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const loadProjects = useCallback(async () => {
    const res = await fetch('/api/projects');
    if (!res.ok) return;
    const list = (await res.json()) as Project[];
    setProjects(list);
    setSelectedProjectId((prev) => {
      if (prev && list.some((p) => p.id === prev)) return prev;
      return list[0]?.id ?? null;
    });
  }, []);

  const loadWorkspace = useCallback(async (projectId: string) => {
    const res = await fetch(`/api/projects/${projectId}/workspace`);
    if (!res.ok) return;
    const data = (await res.json()) as ProjectWorkspace;
    setWorkspace(data);
  }, []);

  const loadSystem = useCallback(async () => {
    const res = await fetch('/api/system/intelligence');
    if (!res.ok) return;
    const data = (await res.json()) as SystemIntelligenceSnapshot;
    setSystemSnapshot(data);
  }, []);

  const loadSettings = useCallback(async () => {
    const res = await fetch('/api/settings/providers');
    if (!res.ok) return;
    const data = (await res.json()) as RouterSettingsSnapshot;
    setRouterSettings(data);
  }, []);

  const loadPrompts = useCallback(async () => {
    const res = await fetch('/api/settings/prompts');
    if (!res.ok) return;
    const data = (await res.json()) as PromptsSnapshot;
    setPromptsSnapshot(data);
  }, []);

  useEffect(() => {
    void loadProjects();
    void loadSystem();
    void loadSettings();
    void loadPrompts();
  }, [loadProjects, loadSystem, loadSettings, loadPrompts]);

  useEffect(() => {
    if (selectedProjectId) {
      void loadWorkspace(selectedProjectId);
    } else {
      setWorkspace(null);
    }
  }, [selectedProjectId, loadWorkspace]);

  useEffect(() => {
    if (!runningProjectId) return;
    let active = true;
    const poll = async () => {
      const res = await fetch(`/api/projects/${runningProjectId}/workspace`);
      if (!res.ok || !active) return;
      const data = (await res.json()) as ProjectWorkspace;
      if (!active) return;
      setWorkspace((prev) => (prev?.project.id === runningProjectId || !prev ? data : prev));
      void loadSystem();
      if (data.project.status !== 'running') {
        setRunningProjectId(null);
        await loadProjects();
        if (data.project.status === 'failed' && data.project.last_error) {
          setBannerError(data.project.last_error);
          pushToast('error', 'Pipeline failed', data.project.last_error.slice(0, 120));
        } else if (data.project.status === 'waiting_escalation') {
          pushToast('warning', 'Pipeline needs review', `${data.project.name} paused at a quality gate.`);
        } else if (data.project.status === 'completed') {
          const latest = data.master_strategies[0];
          pushToast(
            'success',
            'Strategy optimization complete',
            latest ? `Master Strategy v${latest.version} ready for ${data.project.name}.` : data.project.name
          );
        }
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [runningProjectId, loadProjects, loadSystem, pushToast]);

  useEffect(() => {
    if (workspace?.project.status === 'running' && runningProjectId !== workspace.project.id) {
      setRunningProjectId(workspace.project.id);
    }
  }, [workspace?.project.id, workspace?.project.status, runningProjectId]);

  const handleCreateProject = async (input: ProjectCreateInput) => {
    setBannerError(null);
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setBannerError(err.error ?? 'Failed to create project.');
      return;
    }
    const created = (await res.json()) as Project;
    await loadProjects();
    setSelectedProjectId(created.id);
    await loadWorkspace(created.id);
    setActiveTab('overview');
    pushToast('success', 'Project created', created.name);
  };

  const handleImportWorkspace = async (bundle: unknown) => {
    setBannerError(null);
    const res = await fetch('/api/projects/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bundle),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      project?: Project;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok || !data.project) {
      setBannerError(data.error ?? 'Failed to import workspace JSON.');
      return;
    }
    await loadProjects();
    setSelectedProjectId(data.project.id);
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
  };

  const handleUpdateBudget = async (payload: {
    max_requests: number;
    max_web_fetches: number;
    reserve_for_synthesis_pct: number;
    retention_policy: RetentionPolicy;
  }) => {
    if (!selectedProjectId) return;
    const res = await fetch(`/api/projects/${selectedProjectId}/budget`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const ws = (await res.json()) as ProjectWorkspace;
      setWorkspace(ws);
      await loadProjects();
      await loadSystem();
    }
  };

  const handleDeleteProject = async (id: string) => {
    setBannerError(null);
    const res = await fetch(`/api/projects/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      pushToast('error', 'Failed to delete project');
      return;
    }
    if (runningProjectId === id) setRunningProjectId(null);
    await loadProjects();
    await loadSystem();
    pushToast('info', 'Project deleted');
  };

  const handleRequestDeleteProject = (project: Project) => {
    setConfirmState({
      title: `Delete "${project.name}"?`,
      description:
        'This permanently removes the project along with its evidence ledger, simulations, strategy versions, and outcome history.',
      confirmLabel: 'Delete Project',
      destructive: true,
      onConfirm: () => handleDeleteProject(project.id),
    });
  };

  const handleRunPipeline = async (projectId: string, includeWebResearch = true) => {
    setBannerError(null);
    setRunningProjectId(projectId);
    try {
      const res = await fetch(`/api/projects/${projectId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeWebResearch }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        status?: string;
        workspace?: ProjectWorkspace;
      };
      if (!res.ok) {
        setRunningProjectId(null);
        setBannerError(data.error ?? 'Optimization pipeline failed.');
        return;
      }
      if (data.workspace) {
        setWorkspace(data.workspace);
      }
      if (data.status !== 'running' && data.workspace?.project.status !== 'running') {
        setRunningProjectId(null);
        await loadProjects();
        await loadSystem();
      }
    } catch (err) {
      setRunningProjectId(null);
      setBannerError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCancelPipeline = async (projectId: string) => {
    await fetch(`/api/projects/${projectId}/cancel`, { method: 'POST' });
    await loadWorkspace(projectId);
  };

  const handleRunWebResearch = async (query?: string) => {
    if (!selectedProjectId) return;
    setBannerError(null);
    const res = await fetch(`/api/projects/${selectedProjectId}/research`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      setBannerError(data.error ?? 'Grounded web research failed.');
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
  };

  const handleAddEvidence = async (payload: {
    finding: string;
    source: string;
    source_title?: string;
    published_at?: string;
    extracted_claim?: string;
    epistemic_class: EpistemicClass;
    verification_status: VerificationStatus;
    reliability: number;
    confidence: number;
  }) => {
    if (!selectedProjectId) return;
    setBannerError(null);
    const res = await fetch(`/api/projects/${selectedProjectId}/evidence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      setBannerError(data.error ?? 'Failed to add evidence.');
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
    pushToast('success', 'Evidence added');
  };

  const handleFetchUrl = async (url: string) => {
    if (!selectedProjectId) return;
    setBannerError(null);
    const res = await fetch(`/api/projects/${selectedProjectId}/evidence/fetch-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      added?: EvidenceFinding[];
      contradictionsFound?: number;
      title?: string;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      const msg = data.error ?? 'Failed to fetch web page.';
      setBannerError(msg);
      pushToast('error', 'URL fetch failed', msg);
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
    pushToast(
      'success',
      `Extracted ${data.added?.length ?? 0} finding(s)`,
      data.contradictionsFound
        ? `${data.contradictionsFound} contradiction(s) flagged for review.`
        : data.title || url
    );
  };

  const handleVerifyEvidence = async (evId: string) => {
    if (!selectedProjectId) return;
    const res = await fetch(
      `/api/projects/${selectedProjectId}/evidence/${evId}/verify`,
      { method: 'POST' }
    );
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      check?: { status: string; keyword_overlap_pct: number };
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      pushToast('error', 'Citation check failed', data.error);
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    pushToast(
      data.check?.status === 'matched' ? 'success' : 'info',
      `Citation ${data.check?.status ?? 'checked'}`,
      data.check ? `${data.check.keyword_overlap_pct}% keyword overlap` : undefined
    );
  };

  const handleVerifyAllCitations = async () => {
    if (!selectedProjectId) return;
    const res = await fetch(`/api/projects/${selectedProjectId}/evidence/verify-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 8 }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      summary?: {
        checked: number;
        matched: number;
        partial: number;
        unmatched: number;
        unreachable: number;
      };
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      pushToast('error', 'Batch citation check failed', data.error);
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    if (data.summary) {
      pushToast(
        'success',
        `Checked ${data.summary.checked} citation(s)`,
        `${data.summary.matched} matched · ${data.summary.partial} partial · ${data.summary.unmatched} unmatched`
      );
    }
  };

  const handleUpdateEvidence = async (
    evId: string,
    payload: {
      finding: string;
      source: string;
      published_at?: string;
      extracted_claim?: string;
      epistemic_class: EpistemicClass;
      verification_status: VerificationStatus;
      reliability: number;
    }
  ) => {
    if (!selectedProjectId) return;
    const res = await fetch(`/api/projects/${selectedProjectId}/evidence/${evId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      pushToast('error', 'Failed to update evidence', data.error);
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    pushToast('success', 'Evidence updated');
  };

  const handleSaveCompetitors = async (profiles: CompetitorProfile[]) => {
    if (!selectedProjectId) return;
    const res = await fetch(`/api/projects/${selectedProjectId}/competitors`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ competitor_profiles: profiles }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      pushToast('error', 'Failed to save competitor profiles', data.error);
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    await loadProjects();
    pushToast('success', 'Competitor profiles saved');
  };

  const handleDeleteEvidence = async (evId: string) => {
    if (!selectedProjectId) return;
    const res = await fetch(`/api/projects/${selectedProjectId}/evidence/${evId}`, {
      method: 'DELETE',
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      pushToast('error', 'Failed to delete evidence', data.error);
      return;
    }
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
    pushToast('info', 'Evidence removed');
  };

  const handleRequestDeleteEvidence = (ev: EvidenceFinding) => {
    setConfirmState({
      title: 'Remove evidence record?',
      description: `This removes ${ev.id} from the provenance ledger and clears any references linked to it.`,
      confirmLabel: 'Remove Evidence',
      destructive: true,
      onConfirm: () => handleDeleteEvidence(ev.id),
    });
  };

  const handleResolveContradiction = async (
    cid: string,
    resolution: ContradictionRecord['resolution_status'],
    rationale?: string
  ) => {
    if (!selectedProjectId) return;
    const res = await fetch(
      `/api/projects/${selectedProjectId}/contradictions/${cid}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution, rationale }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { workspace?: ProjectWorkspace };
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
  };

  const handleUpdateQuestionStatus = async (
    qid: string,
    status: 'open' | 'investigating' | 'resolved' | 'unresolvable'
  ) => {
    if (!selectedProjectId) return;
    await fetch(`/api/projects/${selectedProjectId}/questions/${qid}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    await loadWorkspace(selectedProjectId);
  };

  const handleRunSimulation = async (params: {
    trials: number;
    seed: number;
    opponent_aggression: number;
    uncertainty_spread: number;
    reserve_ratio: number;
    custom_formula?: string;
  }) => {
    if (!selectedProjectId) return;
    const res = await fetch(`/api/projects/${selectedProjectId}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      workspace?: ProjectWorkspace;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Simulation failed.');
    }
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
  };

  const handleOverrideEscalation = async (version: number, note: string) => {
    if (!selectedProjectId) return;
    const res = await fetch(
      `/api/projects/${selectedProjectId}/strategies/${version}/override`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { workspace?: ProjectWorkspace };
    if (data.workspace) setWorkspace(data.workspace);
    await loadProjects();
    await loadSystem();
  };

  const handleRecordOutcome = async (payload: {
    strategy_version: number;
    predicted_outcome: string;
    predicted_prob: number;
    actual_actions: string;
    actual_outcome: string;
    actual_success: boolean;
    attribution_tag: AttributionTag;
    prediction_error_notes: string;
  }) => {
    if (!selectedProjectId) return;
    const res = await fetch(`/api/projects/${selectedProjectId}/outcomes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { workspace?: ProjectWorkspace };
    if (data.workspace) setWorkspace(data.workspace);
    await loadSystem();
  };

  const handleRunBenchmarks = async () => {
    await fetch('/api/system/benchmarks/run', { method: 'POST' });
    await loadSystem();
  };

  const handleResetCircuit = async (endpointId: string) => {
    await fetch(`/api/system/circuits/${endpointId}/reset`, { method: 'POST' });
    await loadSystem();
  };

  const handleAckAlert = async (alertId: string) => {
    await fetch(`/api/system/alerts/${alertId}/ack`, { method: 'POST' });
    await loadSystem();
  };

  const handleSaveProvider = async (
    providerId: ProviderId,
    payload: {
      api_key?: string;
      clear_key?: boolean;
      enabled?: boolean;
      default_model?: string;
      base_url?: string;
    }
  ) => {
    const res = await fetch(`/api/settings/providers/${providerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      settings?: RouterSettingsSnapshot;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to save provider settings.');
    }
    if (data.settings) setRouterSettings(data.settings);
    void loadSystem();
  };

  const handleTestProvider = async (providerId: ProviderId, modelName?: string) => {
    const res = await fetch(`/api/settings/providers/${providerId}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model_name: modelName }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      settings?: RouterSettingsSnapshot;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to test provider.');
    }
    if (data.settings) setRouterSettings(data.settings);
    void loadSystem();
  };

  const handleSaveRouting = async (payload: {
    task_routes: Record<TaskRouteId, RoutingTarget[]>;
    constant_backups: RoutingTarget[];
  }) => {
    const res = await fetch('/api/settings/routing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as RouterSettingsSnapshot & {
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to save routing configuration.');
    }
    setRouterSettings(data);
    void loadSystem();
  };

  const handleSavePrompt = async (promptId: PromptId, text: string) => {
    const res = await fetch(`/api/settings/prompts/${promptId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      prompt?: { label: string; is_custom: boolean };
      snapshot?: PromptsSnapshot;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to save prompt.');
    }
    if (data.snapshot) setPromptsSnapshot(data.snapshot);
    pushToast(
      'success',
      data.prompt?.is_custom ? 'Prompt saved' : 'Prompt matches default',
      data.prompt?.label
    );
  };

  const handleResetPrompt = async (promptId: PromptId) => {
    const res = await fetch(`/api/settings/prompts/${promptId}/reset`, {
      method: 'POST',
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      prompt?: { label: string };
      snapshot?: PromptsSnapshot;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to reset prompt.');
    }
    if (data.snapshot) setPromptsSnapshot(data.snapshot);
    pushToast('info', 'Prompt reset to default', data.prompt?.label);
  };

  const handleResetAllPrompts = async () => {
    const res = await fetch('/api/settings/prompts/reset-all', { method: 'POST' });
    if (!res.ok) {
      pushToast('error', 'Failed to reset prompts');
      return;
    }
    const snapshot = (await res.json()) as PromptsSnapshot;
    setPromptsSnapshot(snapshot);
    pushToast('info', 'All prompts reset to defaults');
  };

  const handleRequestResetAllPrompts = () => {
    setConfirmState({
      title: 'Reset all AI prompts to defaults?',
      description:
        'This restores every core system prompt and strategy perspective lens back to the built-in instructions.',
      confirmLabel: 'Reset All',
      destructive: true,
      onConfirm: handleResetAllPrompts,
    });
  };

  const handleJumpToEvidence = (evidenceId: string) => {
    setHighlightedEvidenceId(evidenceId);
    setActiveTab('research');
    window.setTimeout(() => setHighlightedEvidenceId(null), 5000);
  };

  const currentTabLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Overview';

  return (
    <div className="flex min-h-screen bg-[var(--canvas)] text-[var(--text-primary)]">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface-subtle)] lg:flex">
        <div className="flex h-14 items-center border-b border-[var(--border)] px-5">
          <span className="font-display text-sm font-semibold tracking-[0.12em] text-[var(--text-primary)] whitespace-nowrap">
            WIN//ENGINE
          </span>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 space-y-0.5 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id === 'system') void loadSystem();
                  if (item.id === 'settings') void loadSettings();
                }}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]'
                    : 'border border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                  }`}
                />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border)] p-3 space-y-3">
          {projects.length > 0 && (
            <div>
              <label
                htmlFor="sidebar-project"
                className="block px-2 pb-1.5 text-[11px] font-medium text-[var(--text-muted)]"
              >
                Active Project
              </label>
              <select
                id="sidebar-project"
                value={selectedProjectId ?? ''}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-2.5 py-2 text-xs text-[var(--text-primary)] truncate"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Command className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Quick jump
            </span>
            <kbd className="font-mono text-[10px] text-[var(--text-faint)]">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              {theme === 'dark' ? (
                <Moon className="h-3.5 w-3.5 text-[var(--accent-secondary)]" />
              ) : (
                <Sun className="h-3.5 w-3.5 text-[var(--accent)]" />
              )}
              {theme === 'dark' ? 'Obsidian Room' : 'Slate & Bone'}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {theme === 'dark' ? 'Light' : 'Dark'}
            </span>
          </button>
        </div>
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[var(--scrim)]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative flex w-64 flex-col border-r border-[var(--border)] bg-[var(--surface-subtle)]">
            <div className="flex h-14 items-center justify-between border-b border-[var(--border)] px-5">
              <span className="font-display text-sm font-semibold tracking-[0.12em] text-[var(--text-primary)]">
                WIN//ENGINE
              </span>
              <button
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                      if (item.id === 'system') void loadSystem();
                      if (item.id === 'settings') void loadSettings();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]'
                        : 'border border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-[var(--border)] p-3">
              <button
                type="button"
                onClick={toggleTheme}
                className="flex w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  {theme === 'dark' ? (
                    <Moon className="h-3.5 w-3.5 text-[var(--accent-secondary)]" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 text-[var(--accent)]" />
                  )}
                  {theme === 'dark' ? 'Obsidian Room' : 'Slate & Bone'}
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {theme === 'dark' ? 'Light' : 'Dark'}
                </span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-8 border-b border-[var(--border)] bg-[var(--surface)] px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5 text-xs">
            <button
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-[var(--text-muted)] whitespace-nowrap">Workspace</span>
            <span className="text-[var(--text-faint)]" aria-hidden="true">/</span>
            <span className="font-medium text-[var(--text-primary)] whitespace-nowrap">
              {currentTabLabel}
            </span>
            {workspace?.project && (
              <>
                <span className="hidden text-[var(--text-faint)] sm:inline" aria-hidden="true">/</span>
                <span className="hidden truncate text-[var(--text-muted)] sm:inline max-w-[260px]">
                  {workspace.project.name}
                </span>
              </>
            )}
          </div>

          <button
            onClick={() => setNewModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New Project
          </button>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8 lg:py-8">
          {bannerError && (
            <div className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-[var(--status-danger)]/35 bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger)]">
              <span>{bannerError}</span>
              <button
                onClick={() => setBannerError(null)}
                className="font-medium hover:underline cursor-pointer whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewView
              projects={projects}
              workspace={workspace}
              runningProjectId={runningProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              onCreateProject={handleCreateProject}
              onImportWorkspace={handleImportWorkspace}
              onUpdateBudget={handleUpdateBudget}
              onRequestDeleteProject={handleRequestDeleteProject}
              onRunPipeline={handleRunPipeline}
              onCancelPipeline={handleCancelPipeline}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenNewModal={() => setNewModalOpen(true)}
            />
          )}

          {activeTab === 'research' && (
            <ResearchView
              workspace={workspace}
              onRunWebResearch={handleRunWebResearch}
              onFetchUrl={handleFetchUrl}
              onVerifyEvidence={handleVerifyEvidence}
              onVerifyAllCitations={handleVerifyAllCitations}
              onAddEvidence={handleAddEvidence}
              onUpdateEvidence={handleUpdateEvidence}
              onRequestDeleteEvidence={handleRequestDeleteEvidence}
              onSaveCompetitors={handleSaveCompetitors}
              onResolveContradiction={handleResolveContradiction}
              onUpdateQuestionStatus={handleUpdateQuestionStatus}
              highlightedEvidenceId={highlightedEvidenceId}
            />
          )}

          {activeTab === 'lab' && (
            <StrategyLabView
              workspace={workspace}
              onRunSimulation={handleRunSimulation}
              onRunPipeline={() =>
                selectedProjectId
                  ? handleRunPipeline(selectedProjectId, true)
                  : Promise.resolve()
              }
              isRunningPipeline={runningProjectId !== null}
            />
          )}

          {activeTab === 'master' && (
            <MasterStrategyView
              workspace={workspace}
              onRecordOutcome={handleRecordOutcome}
              onOverrideEscalation={handleOverrideEscalation}
              onJumpToEvidence={handleJumpToEvidence}
              onRunPipeline={() =>
                selectedProjectId
                  ? handleRunPipeline(selectedProjectId, true)
                  : Promise.resolve()
              }
              isRunningPipeline={runningProjectId !== null}
            />
          )}

          {activeTab === 'system' && (
            <SystemIntelligenceView
              snapshot={systemSnapshot}
              onRefresh={loadSystem}
              onRunBenchmarks={handleRunBenchmarks}
              onResetCircuit={handleResetCircuit}
              onAckAlert={handleAckAlert}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={routerSettings}
              promptsSnapshot={promptsSnapshot}
              onRefresh={async () => {
                await Promise.all([loadSettings(), loadPrompts()]);
              }}
              onSaveProvider={handleSaveProvider}
              onTestProvider={handleTestProvider}
              onSaveRouting={handleSaveRouting}
              onSavePrompt={handleSavePrompt}
              onResetPrompt={handleResetPrompt}
              onRequestResetAllPrompts={handleRequestResetAllPrompts}
            />
          )}
        </main>
      </div>

      <NewProjectModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onCreate={handleCreateProject}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        projects={projects}
        activeProjectId={selectedProjectId}
        theme={theme}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'system') void loadSystem();
          if (tab === 'settings') void loadSettings();
        }}
        onSelectProject={(id) => setSelectedProjectId(id)}
        onToggleTheme={toggleTheme}
        onOpenNewProject={() => setNewModalOpen(true)}
      />

      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          const action = confirmState?.onConfirm;
          setConfirmState(null);
          if (action) void action();
        }}
      />

      <ToastHost toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
