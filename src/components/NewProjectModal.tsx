import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { CompetitorProfile, ProjectCreateInput } from '../types.ts';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: ProjectCreateInput) => Promise<void>;
}

const INPUT_CLASS =
  'w-full rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[var(--border-strong)]';

export function NewProjectModal({ open, onClose, onCreate }: NewProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [integrityMode, setIntegrityMode] = useState<
    'standard' | 'strict_human_authorship' | 'supervised'
  >('standard');
  const [rulesText, setRulesText] = useState('');
  const [competitorsText, setCompetitorsText] = useState('');
  const [showDetailedRivals, setShowDetailedRivals] = useState(false);
  const [draftProfiles, setDraftProfiles] = useState<
    Array<{
      name: string;
      threat_level: CompetitorProfile['threat_level'];
      capabilities: string;
      incentives: string;
      likely_responses: string;
    }>
  >([]);
  const [constraintsText, setConstraintsText] = useState('');
  const [objectiveName, setObjectiveName] = useState('');
  const [objectiveMetric, setObjectiveMetric] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      const parsedProfiles: CompetitorProfile[] = draftProfiles
        .filter((d) => d.name.trim().length > 0)
        .map((d) => ({
          name: d.name.trim(),
          threat_level: d.threat_level,
          capabilities: d.capabilities.split(',').map((s) => s.trim()).filter(Boolean),
          incentives: d.incentives.trim(),
          likely_responses: d.likely_responses.split(',').map((s) => s.trim()).filter(Boolean),
        }));

      await onCreate({
        name: name.trim(),
        description: description.trim(),
        reference_url: referenceUrl.trim() || undefined,
        integrity_mode: integrityMode,
        rules_text: rulesText.trim(),
        competitors: competitorsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        competitor_profiles: parsedProfiles,
        constraints: constraintsText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        objectives: objectiveName.trim()
          ? [
              {
                name: objectiveName.trim(),
                metric: objectiveMetric.trim() || 'Primary score',
                direction: 'maximize',
                weight: 1.0,
                is_proxy: false,
              },
            ]
          : [],
      });
      setName('');
      setDescription('');
      setReferenceUrl('');
      setIntegrityMode('standard');
      setRulesText('');
      setCompetitorsText('');
      setDraftProfiles([]);
      setShowDetailedRivals(false);
      setConstraintsText('');
      setObjectiveName('');
      setObjectiveMetric('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
    >
      <div className="w-full max-w-2xl rounded-lg border border-[var(--border-strong)] bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
          <h2 id="new-project-title" className="text-base font-semibold text-[var(--text-primary)]">
            New Competitive Project
          </h2>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] space-y-4 overflow-y-auto p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Competition Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Regional Spectrum Auction 2027"
                className={INPUT_CLASS}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Environment & Objective Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the competitive format, stakes, and what constitutes winning."
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Reference URL (optional)
              </label>
              <input
                type="url"
                value={referenceUrl}
                onChange={(e) => setReferenceUrl(e.target.value)}
                placeholder="https://official-rules.example.com"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Integrity Mode
              </label>
              <select
                value={integrityMode}
                onChange={(e) =>
                  setIntegrityMode(
                    e.target.value as 'standard' | 'strict_human_authorship' | 'supervised'
                  )
                }
                className={INPUT_CLASS}
              >
                <option value="standard">Standard (rule-compliant tactics allowed)</option>
                <option value="supervised">Supervised (heightened review)</option>
                <option value="strict_human_authorship">Strict Human Authorship</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Competitors (comma-separated names)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowDetailedRivals((prev) => !prev);
                    if (!showDetailedRivals && draftProfiles.length === 0) {
                      setDraftProfiles([
                        {
                          name: '',
                          threat_level: 'high',
                          capabilities: '',
                          incentives: '',
                          likely_responses: '',
                        },
                      ]);
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-secondary)] hover:underline cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  {showDetailedRivals ? 'Hide structured profiles' : 'Add documented profiles'}
                </button>
              </div>
              <input
                type="text"
                value={competitorsText}
                onChange={(e) => setCompetitorsText(e.target.value)}
                placeholder="Team Alpha, Incumbent Corp, Vanguard Labs"
                className={INPUT_CLASS}
              />
              {showDetailedRivals && (
                <div className="mt-3 divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--surface-subtle)]">
                  {draftProfiles.map((row, idx) => (
                    <div key={idx} className="space-y-2 p-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) =>
                            setDraftProfiles((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, name: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Competitor name"
                          className={`${INPUT_CLASS} flex-1`}
                        />
                        <select
                          value={row.threat_level}
                          onChange={(e) =>
                            setDraftProfiles((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      threat_level: e.target.value as CompetitorProfile['threat_level'],
                                    }
                                  : item
                              )
                            )
                          }
                          className="rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                        >
                          <option value="low">Low threat</option>
                          <option value="medium">Medium threat</option>
                          <option value="high">High threat</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftProfiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove competitor profile"
                          className="rounded p-1.5 text-[var(--text-faint)] hover:text-[var(--status-danger)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={row.capabilities}
                          onChange={(e) =>
                            setDraftProfiles((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, capabilities: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Capabilities (comma-separated)"
                          className={INPUT_CLASS}
                        />
                        <input
                          type="text"
                          value={row.likely_responses}
                          onChange={(e) =>
                            setDraftProfiles((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, likely_responses: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Likely responses (comma-separated)"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <input
                        type="text"
                        value={row.incentives}
                        onChange={(e) =>
                          setDraftProfiles((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, incentives: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Strategic incentive (e.g., defend margin, maximize top-8 finish)"
                        className={INPUT_CLASS}
                      />
                    </div>
                  ))}
                  <div className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDraftProfiles((prev) => [
                          ...prev,
                          {
                            name: '',
                            threat_level: 'medium',
                            capabilities: '',
                            incentives: '',
                            likely_responses: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-secondary)] hover:underline cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      Add another competitor
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Primary Objective
              </label>
              <input
                type="text"
                value={objectiveName}
                onChange={(e) => setObjectiveName(e.target.value)}
                placeholder="e.g., Net Expected Surplus"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Metric
              </label>
              <input
                type="text"
                value={objectiveMetric}
                onChange={(e) => setObjectiveMetric(e.target.value)}
                placeholder="e.g., Value minus winning bid"
                className={INPUT_CLASS}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Known Rules (one per line · leave blank to trigger autonomous gap detection)
              </label>
              <textarea
                rows={3}
                value={rulesText}
                onChange={(e) => setRulesText(e.target.value)}
                placeholder={'Highest bid wins; winner pays own bid.\nTotal budget cap is strictly enforced.'}
                className={INPUT_CLASS}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Constraints (one per line)
              </label>
              <textarea
                rows={2}
                value={constraintsText}
                onChange={(e) => setConstraintsText(e.target.value)}
                placeholder={'Budget cap $10M\nSubmission deadline Friday 17:00 UTC'}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-[var(--border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-4 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
