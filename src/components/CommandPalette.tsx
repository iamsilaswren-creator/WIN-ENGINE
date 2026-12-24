import {
  Activity,
  Award,
  CornerDownLeft,
  FlaskConical,
  FolderKanban,
  LayoutDashboard,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../types';

export type NavTabId = 'overview' | 'research' | 'lab' | 'master' | 'system' | 'settings';

interface CommandAction {
  id: string;
  group: 'Navigation' | 'Actions' | 'Projects';
  label: string;
  hint?: string;
  icon: typeof LayoutDashboard;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  activeProjectId: string | null;
  theme: 'light' | 'dark';
  onSelectTab: (tab: NavTabId) => void;
  onSelectProject: (projectId: string) => void;
  onToggleTheme: () => void;
  onOpenNewProject: () => void;
}

export function CommandPalette({
  open,
  onClose,
  projects,
  activeProjectId,
  theme,
  onSelectTab,
  onSelectProject,
  onToggleTheme,
  onOpenNewProject,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo<CommandAction[]>(() => {
    const base: CommandAction[] = [
      {
        id: 'nav-overview',
        group: 'Navigation',
        label: 'Overview',
        hint: 'Workspace ledger & projects',
        icon: LayoutDashboard,
        run: () => onSelectTab('overview'),
      },
      {
        id: 'nav-research',
        group: 'Navigation',
        label: 'Research & Intel',
        hint: 'Evidence, web fetch & citation checks',
        icon: Search,
        run: () => onSelectTab('research'),
      },
      {
        id: 'nav-lab',
        group: 'Navigation',
        label: 'Strategy Lab',
        hint: 'Monte Carlo & Pareto frontier',
        icon: FlaskConical,
        run: () => onSelectTab('lab'),
      },
      {
        id: 'nav-master',
        group: 'Navigation',
        label: 'Master Strategy',
        hint: 'Playbook, quality gates & outcomes',
        icon: Award,
        run: () => onSelectTab('master'),
      },
      {
        id: 'nav-system',
        group: 'Navigation',
        label: 'System Health',
        hint: 'Model routes, benchmarks & alerts',
        icon: Activity,
        run: () => onSelectTab('system'),
      },
      {
        id: 'nav-settings',
        group: 'Navigation',
        label: 'Settings',
        hint: 'API keys, task ranking & backups',
        icon: SlidersHorizontal,
        run: () => onSelectTab('settings'),
      },
      {
        id: 'act-new-project',
        group: 'Actions',
        label: 'New Competitive Project',
        hint: 'Open intake modal',
        icon: Plus,
        run: () => onOpenNewProject(),
      },
      {
        id: 'act-theme',
        group: 'Actions',
        label:
          theme === 'light'
            ? 'Switch to Obsidian Room (Dark)'
            : 'Switch to Slate & Bone (Light)',
        hint: 'Appearance',
        icon: theme === 'light' ? Moon : Sun,
        run: () => onToggleTheme(),
      },
    ];

    const projectItems: CommandAction[] = projects.map((p) => ({
      id: `proj-${p.id}`,
      group: 'Projects',
      label: p.name,
      hint: p.id === activeProjectId ? 'Current' : p.status.replace(/_/g, ' '),
      icon: FolderKanban,
      run: () => {
        onSelectProject(p.id);
        onSelectTab('overview');
      },
    }));

    return [...base, ...projectItems];
  }, [
    projects,
    activeProjectId,
    theme,
    onSelectTab,
    onSelectProject,
    onToggleTheme,
    onOpenNewProject,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        (a.hint && a.hint.toLowerCase().includes(q)) ||
        a.group.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  const grouped: Array<{ group: CommandAction['group']; items: Array<{ action: CommandAction; idx: number }> }> = [];
  filtered.forEach((action, idx) => {
    let bucket = grouped.find((g) => g.group === action.group);
    if (!bucket) {
      bucket = { group: action.group, items: [] };
      grouped.push(bucket);
    }
    bucket.items.push({ action, idx });
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--scrim)] pt-[12vh] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick jump command palette"
    >
      <div
        className="w-full max-w-lg rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a view, project, or action..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)] shrink-0">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border)]">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              No matching views, projects, or actions.
            </div>
          ) : (
            grouped.map((g) => (
              <div key={g.group} className="py-1.5">
                <div className="px-4 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  {g.group}
                </div>
                {g.items.map(({ action, idx }) => {
                  const Icon = action.icon;
                  const selected = idx === activeIndex;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        action.run();
                        onClose();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-2 text-left text-sm transition-colors ${
                        selected
                          ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                        <span className="truncate font-medium">{action.label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0 text-xs text-[var(--text-muted)]">
                        {action.hint && <span className="truncate max-w-[140px]">{action.hint}</span>}
                        {selected && <CornerDownLeft className="h-3 w-3 text-[var(--text-faint)]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
