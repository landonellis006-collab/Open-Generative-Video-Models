import { useEffect, useState } from 'react';
import {
  Clapperboard,
  Plus,
  Trash2,
  Play,
  Sparkles,
  Download,
  Save,
  Loader2,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { splitConceptIntoStoryboardShots } from '../lib/timestamps.ts';
import { renderSimulatedDemoVideo } from '../lib/demoRenderer.ts';
import type {
  ProviderId,
  ProviderStatus,
  Resolution,
  Storyboard,
  StoryboardShot,
  VideoJob,
} from '../../shared/types.ts';

interface DirectorViewProps {
  providers: ProviderStatus[];
  onJobCreated: (job: VideoJob) => void;
  onCacheDemoUrl: (jobId: string, url: string) => void;
  onGoToLibrary: () => void;
}

export function DirectorView({
  providers,
  onJobCreated,
  onCacheDemoUrl,
  onGoToLibrary,
}: DirectorViewProps) {
  const [storyboards, setStoryboards] = useState<Storyboard[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [concept, setConcept] = useState('');
  const [totalTargetSec, setTotalTargetSec] = useState(40);
  const [queueing, setQueueing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  useEffect(() => {
    api
      .listStoryboards()
      .then((list) => {
        setStoryboards(list);
        if (list[0]) setActiveId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const active = storyboards.find((s) => s.id === activeId) ?? storyboards[0];

  const updateActive = (patch: Partial<Storyboard>) => {
    if (!active) return;
    setStoryboards((prev) =>
      prev.map((s) => (s.id === active.id ? { ...s, ...patch } : s))
    );
  };

  const updateShot = (shotId: string, patch: Partial<StoryboardShot>) => {
    if (!active) return;
    updateActive({
      shots: active.shots.map((sh) => (sh.id === shotId ? { ...sh, ...patch } : sh)),
    });
  };

  const handleAddShot = () => {
    if (!active) return;
    const p = providers[active.shots.length % providers.length];
    const next: StoryboardShot = {
      id: `shot_${Date.now()}`,
      title: `Shot ${active.shots.length + 1}`,
      providerId: (p?.id ?? 'seedance_2_6') as ProviderId,
      mode: 'text_to_video',
      prompt: '',
      durationSec: 8,
      resolution: p?.spec.defaultResolution ?? '1080p',
      ratio: '16:9',
      audio: true,
      dynamicRange: 'sdr',
      cameraMove: 'Slow dolly forward',
    };
    updateActive({ shots: [...active.shots, next] });
  };

  const handleRemoveShot = (shotId: string) => {
    if (!active) return;
    updateActive({ shots: active.shots.filter((sh) => sh.id !== shotId) });
  };

  const handleAutoSplit = () => {
    if (!active || !concept.trim()) return;
    const generated = splitConceptIntoStoryboardShots({
      concept,
      totalDurationSec: totalTargetSec,
      ratio: '16:9',
      availableProviderIds: providers.filter((p) => p.enabled).map((p) => p.id),
    });
    updateActive({
      shots: generated,
      description: `Generated ${generated.length} shots totaling ~${totalTargetSec}s across active models (zero external LLM key required).`,
    });
    setStatusNote(`Split into ${generated.length} multi-model shots.`);
  };

  const handleSave = async () => {
    if (!active) return;
    setSaving(true);
    try {
      const updated = await api.updateStoryboard(active.id, {
        name: active.name,
        description: active.description,
        shots: active.shots,
      });
      setStoryboards((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setStatusNote('Storyboard saved locally.');
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleQueueAll = async (execMode: 'demo' | 'live') => {
    if (!active || active.shots.length === 0) return;
    setQueueing(true);
    setStatusNote('');
    let queuedCount = 0;

    try {
      for (const shot of active.shots) {
        const job = await api.createJob({
          providerId: shot.providerId,
          mode: shot.mode,
          prompt: shot.prompt,
          durationSec: shot.durationSec,
          resolution: shot.resolution,
          ratio: shot.ratio,
          audio: shot.audio,
          dynamicRange: shot.dynamicRange,
          outputFormat: 'mp4',
          returnLastFrame: false,
          watermark: false,
          references: [],
          executionMode: execMode,
        });
        onJobCreated(job);
        if (execMode === 'demo' && job.status === 'succeeded') {
          const url = await renderSimulatedDemoVideo(job);
          onCacheDemoUrl(job.id, url);
        }
        queuedCount += 1;
      }
      setStatusNote(`Queued ${queuedCount} shot(s) in ${execMode.toUpperCase()} mode.`);
      onGoToLibrary();
    } catch (err) {
      setStatusNote(
        `Queued ${queuedCount} before error: ${
          err instanceof Error ? err.message : 'Request failed'
        }`
      );
    } finally {
      setQueueing(false);
    }
  };

  const handleExportJson = () => {
    if (!active) return;
    const blob = new Blob([JSON.stringify(active, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${active.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalSec = active?.shots.reduce((acc, s) => acc + Math.max(0, s.durationSec), 0) ?? 0;

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto max-w-6xl space-y-5 pb-10">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
              <Clapperboard className="h-5 w-5 text-emerald-400" />
              Multi-Segment Director &amp; Storyboard
            </h1>
            <p className="max-w-2xl text-xs text-zinc-400">
              Plan 4–120+ second multi-shot sequences and mix Seedance 2.6, HappyWan Prime, Kling 4.5
              Preview, PixVerse V7, or custom models shot-by-shot. Deterministic beat splitter works
              100% free with zero LLM API key required.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09]"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              disabled={saving || !active}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.12] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>

        {/* Smart Beat Splitter bar */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f131b] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" />
              Local Beat Splitter (Free · Zero External Key)
            </span>
            <span className="font-mono text-[11px] text-zinc-400">
              Total Timeline: <strong className="text-white">{totalSec}s</strong> across{' '}
              {active?.shots.length ?? 0} shots
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_110px_auto]">
            <input
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              placeholder="e.g. A lone deep-sea diver discovers a sunken glass observatory lit by bioluminescent jellyfish..."
              className="rounded-lg border border-white/10 bg-[#090b10] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-sky-400/50"
            />
            <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5">
              <input
                type="number"
                min={10}
                max={120}
                value={totalTargetSec}
                onChange={(e) => setTotalTargetSec(Number(e.target.value) || 40)}
                className="w-full bg-transparent font-mono text-xs text-zinc-100 outline-none"
              />
              <span className="text-[10px] text-zinc-500">sec</span>
            </div>
            <button
              type="button"
              onClick={handleAutoSplit}
              disabled={!concept.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-[#090b10] hover:bg-sky-400 disabled:opacity-40"
            >
              Split Beats
            </button>
          </div>
        </section>

        {/* Visual timeline ribbon */}
        {active && active.shots.length > 0 && (
          <div className="flex h-10 w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#090b10]">
            {active.shots.map((shot) => {
              const p = providers.find((x) => x.id === shot.providerId);
              const pct = totalSec > 0 ? (Math.max(2, shot.durationSec) / totalSec) * 100 : 25;
              return (
                <div
                  key={shot.id}
                  style={{
                    width: `${pct}%`,
                    backgroundColor: `${p?.spec.accentColor ?? '#38bdf8'}26`,
                    borderRight: '1px solid rgba(255,255,255,0.12)',
                  }}
                  className="flex min-w-[44px] flex-col justify-center overflow-hidden px-2"
                  title={`${shot.title} · ${p?.displayName} (${shot.durationSec}s)`}
                >
                  <span className="truncate text-[10px] font-semibold text-white">
                    {shot.title}
                  </span>
                  <span className="truncate font-mono text-[9px] text-zinc-300">
                    {shot.durationSec}s · {shot.resolution.toUpperCase()}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Shots list */}
        {active && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">{active.name}</h2>
                <p className="text-[11px] text-zinc-400">{active.description}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddShot}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Shot
                </button>
                <button
                  type="button"
                  disabled={queueing || active.shots.length === 0}
                  onClick={() => handleQueueAll('demo')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-[#090b10] hover:bg-emerald-400 disabled:opacity-50"
                >
                  {queueing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Queue All (Demo)
                </button>
              </div>
            </div>

            {statusNote && (
              <div className="rounded-lg border border-sky-500/20 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                {statusNote}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {active.shots.map((shot, idx) => {
                const p = providers.find((x) => x.id === shot.providerId);
                return (
                  <div
                    key={shot.id}
                    className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0f131b] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold text-[#090b10]"
                          style={{ backgroundColor: p?.spec.accentColor ?? '#38bdf8' }}
                        >
                          {idx + 1}
                        </span>
                        <input
                          value={shot.title}
                          onChange={(e) => updateShot(shot.id, { title: e.target.value })}
                          className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-white outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveShot(shot.id)}
                        className="rounded p-1 text-zinc-500 hover:bg-red-500/15 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <select
                        value={shot.providerId}
                        onChange={(e) =>
                          updateShot(shot.id, { providerId: e.target.value as ProviderId })
                        }
                        className="rounded-lg border border-white/10 bg-[#090b10] px-2 py-1.5 text-[11px] text-zinc-200 outline-none"
                      >
                        {providers.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.displayName}
                          </option>
                        ))}
                      </select>

                      <select
                        value={shot.resolution}
                        onChange={(e) =>
                          updateShot(shot.id, { resolution: e.target.value as Resolution })
                        }
                        className="rounded-lg border border-white/10 bg-[#090b10] px-2 py-1.5 font-mono text-[11px] text-zinc-200 outline-none"
                      >
                        {(p?.spec.supportedResolutions ?? ['480p', '720p', '1080p']).map((r) => (
                          <option key={r} value={r}>
                            {r.toUpperCase()}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#090b10] px-2 py-1">
                        <input
                          type="number"
                          min={2}
                          max={p?.spec.maxDurationSec ?? 60}
                          value={shot.durationSec}
                          onChange={(e) =>
                            updateShot(shot.id, { durationSec: Number(e.target.value) || 5 })
                          }
                          className="w-full bg-transparent text-right font-mono text-[11px] text-zinc-100 outline-none"
                        />
                        <span className="text-[10px] text-zinc-500">s</span>
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      value={shot.prompt}
                      onChange={(e) => updateShot(shot.id, { prompt: e.target.value })}
                      placeholder="Prompt for this segment..."
                      className="w-full resize-none rounded-lg border border-white/[0.08] bg-[#090b10] p-2.5 text-[11px] leading-relaxed text-zinc-200 placeholder:text-zinc-600 outline-none"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
