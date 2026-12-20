import { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Sparkles,
  AlertTriangle,
  Info,
  XCircle,
  Clock,
  Volume2,
  VolumeX,
  Download,
  ArrowUpRight,
  KeyRound,
  Layers,
  TerminalSquare,
  Film,
  Loader2,
  CheckCircle2,
  Wand2,
} from 'lucide-react';
import { calculateKlingPromptLoad } from '../../shared/validation.ts';
import { api, type PreviewResponse } from '../lib/api.ts';
import { renderSimulatedDemoVideo } from '../lib/demoRenderer.ts';
import { formatCueTag } from '../lib/timestamps.ts';
import type {
  DynamicRange,
  GenerationMode,
  GenerationRequest,
  MediaReference,
  OutputFormat,
  ProviderStatus,
  Resolution,
  VideoJob,
} from '../../shared/types.ts';
import { MediaReferencesPanel } from './MediaReferencesPanel.tsx';
import { RequestInspector } from './RequestInspector.tsx';

const MODE_LABELS: Record<GenerationMode, string> = {
  text_to_video: 'Text → Video',
  image_to_video: 'Image → Video',
  reference_to_video: 'Omni Reference',
  video_edit: 'Video Edit',
  video_extend: 'Video Extend',
  draft_to_final: 'Draft → 1080p',
};

const STARTER_PROMPTS: Record<string, string> = {
  seedance_2_6:
    'One continuous anamorphic drone shot sweeping over black volcanic sea stacks at blue hour. Heavy Atlantic swell crashes into mist, a solitary red lighthouse beam sweeps across wet basalt, distant gull cries and deep ocean rumble.',
  happywan_prime:
    'Golden sunrise piercing through cedar forest mist onto a moss-covered stone bridge. A lantern-lit wooden boat drifts underneath, crisp reflections ripple across emerald water, gentle bamboo flute and morning birdsong.',
  kling_4_5:
    'Intimate 35mm dolly shot inside a rain-soaked neon noodle alley at midnight. Steam curls from a copper pot as a chef flips handmade noodles with rhythmic precision; warm amber lantern light contrasts against cool teal rain puddles.',
  pixverse_v7:
    '[0.0s] Locked overhead shot of a clear rain gauge in a sunlit greenhouse. [2.8s] One raindrop hits the rim with a sharp plink. [6.4s] Slow push-in as light refracts into a prism across terracotta pots. [10.0s] Hold still with gentle glasshouse breeze.',
};

interface StudioViewProps {
  providers: ProviderStatus[];
  selectedProviderId: string;
  onSelectProvider: (id: string) => void;
  onJobCreated: (job: VideoJob) => void;
  onOpenKeyVault: () => void;
  draftToLoad?: VideoJob | null;
  onClearLoadedDraft?: () => void;
  demoBlobUrls: Record<string, string>;
  onCacheDemoUrl: (jobId: string, url: string) => void;
}

export function StudioView({
  providers,
  selectedProviderId,
  onSelectProvider,
  onJobCreated,
  onOpenKeyVault,
  draftToLoad,
  onClearLoadedDraft,
  demoBlobUrls,
  onCacheDemoUrl,
}: StudioViewProps) {
  const activeProvider = useMemo(
    () => providers.find((p) => p.id === selectedProviderId) ?? providers[0],
    [providers, selectedProviderId]
  );

  const [mode, setMode] = useState<GenerationMode>('text_to_video');
  const [prompt, setPrompt] = useState<string>(STARTER_PROMPTS.seedance_2_6);
  const [durationSec, setDurationSec] = useState<number>(10);
  const [autoDuration, setAutoDuration] = useState<boolean>(false);
  const [resolution, setResolution] = useState<Resolution>('1080p');
  const [ratio, setRatio] = useState<string>('16:9');
  const [audio, setAudio] = useState<boolean>(true);
  const [dynamicRange, setDynamicRange] = useState<DynamicRange>('sdr');
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('mp4');
  const [returnLastFrame, setReturnLastFrame] = useState<boolean>(false);
  const [watermark, setWatermark] = useState<boolean>(false);
  const [seed, setSeed] = useState<string>('');
  const [draftId, setDraftId] = useState<string>('');
  const [references, setReferences] = useState<MediaReference[]>([]);
  const [executionMode, setExecutionMode] = useState<'live' | 'demo'>('demo');

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [rightTab, setRightTab] = useState<'stage' | 'inspector'>('stage');

  const [generating, setGenerating] = useState(false);
  const [demoRenderPct, setDemoRenderPct] = useState(0);
  const [activeJob, setActiveJob] = useState<VideoJob | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [promoting, setPromoting] = useState(false);

  // Sync defaults gently when switching providers
  useEffect(() => {
    if (!activeProvider) return;
    const spec = activeProvider.spec;
    if (!spec.supportedModes.includes(mode)) {
      setMode(spec.supportedModes[0]);
    }
    if (!spec.supportsAutoDuration && autoDuration) {
      setAutoDuration(false);
    }
    if (durationSec > spec.maxDurationSec) {
      setDurationSec(spec.maxDurationSec);
    } else if (durationSec < spec.minDurationSec) {
      setDurationSec(spec.minDurationSec);
    }
    if (spec.audioAlwaysOn) {
      setAudio(true);
    }
    if (!spec.supportedResolutions.includes(resolution) && spec.id !== 'seedance_2_6' && spec.id !== 'kling_4_5') {
      setResolution(spec.defaultResolution);
    }
    // Automatically use live mode if key is set, else demo mode for instant preview
    setExecutionMode(activeProvider.keyConfigured ? 'live' : 'demo');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProvider?.id]);

  // Support loading a job from Library back into Composer
  useEffect(() => {
    if (!draftToLoad) return;
    onSelectProvider(draftToLoad.providerId);
    setMode(draftToLoad.mode);
    setPrompt(draftToLoad.prompt);
    setDurationSec(draftToLoad.durationSec > 0 ? draftToLoad.durationSec : 10);
    setAutoDuration(draftToLoad.durationSec === -1);
    setResolution(draftToLoad.resolution);
    setRatio(draftToLoad.ratio);
    setAudio(draftToLoad.audio);
    setDynamicRange(draftToLoad.dynamicRange);
    setOutputFormat(draftToLoad.outputFormat);
    setWatermark(draftToLoad.watermark);
    setReferences(draftToLoad.references);
    setActiveJob(draftToLoad);
    setRightTab('stage');
    onClearLoadedDraft?.();
  }, [draftToLoad, onSelectProvider, onClearLoadedDraft]);

  const requestPayload: GenerationRequest | null = useMemo(() => {
    if (!activeProvider) return null;
    const parsedSeed = seed.trim() !== '' ? Number(seed) : undefined;
    return {
      providerId: activeProvider.id,
      mode,
      prompt,
      durationSec: autoDuration && activeProvider.spec.supportsAutoDuration ? -1 : durationSec,
      resolution,
      ratio,
      audio,
      dynamicRange,
      outputFormat,
      returnLastFrame,
      watermark,
      seed: parsedSeed !== undefined && Number.isFinite(parsedSeed) ? parsedSeed : undefined,
      draftId: draftId.trim() || undefined,
      references,
      executionMode,
    };
  }, [
    activeProvider,
    mode,
    prompt,
    autoDuration,
    durationSec,
    resolution,
    ratio,
    audio,
    dynamicRange,
    outputFormat,
    returnLastFrame,
    watermark,
    seed,
    draftId,
    references,
    executionMode,
  ]);

  // Live debounced dry-run validation & exact payload preview
  useEffect(() => {
    if (!requestPayload) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const res = await api.preview(requestPayload);
        if (!cancelled) setPreview(res);
      } catch {
        // Keep last valid preview if offline briefly
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [requestPayload]);

  const klingLoad = useMemo(() => {
    if (activeProvider?.id !== 'kling_4_5') return null;
    return calculateKlingPromptLoad(prompt);
  }, [activeProvider?.id, prompt]);

  const handleInsertCue = (sec: number) => {
    const tag = formatCueTag(sec);
    setPrompt((prev) => `${prev.trim()}${prev.trim() ? ' ' : ''}${tag} `);
  };

  const handleGenerate = async () => {
    if (!requestPayload || !activeProvider) return;
    setSubmitError('');
    setGenerating(true);
    setDemoRenderPct(0);
    setRightTab('stage');

    try {
      const job = await api.createJob(requestPayload);
      setActiveJob(job);
      onJobCreated(job);

      if (job.executionMode === 'demo' && job.status === 'succeeded') {
        const url = await renderSimulatedDemoVideo(job, (pct) => setDemoRenderPct(pct));
        onCacheDemoUrl(job.id, url);
      } else if (job.status === 'failed') {
        setSubmitError(job.errorMessage || 'Generation failed.');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to launch generation.');
    } finally {
      setGenerating(false);
    }
  };

  const handlePromoteDraft = async (sourceJob: VideoJob) => {
    setPromoting(true);
    setSubmitError('');
    try {
      const promoted = await api.promoteKlingDraft(sourceJob.id);
      setActiveJob(promoted);
      onJobCreated(promoted);
      if (promoted.executionMode === 'demo' && promoted.status === 'succeeded') {
        const url = await renderSimulatedDemoVideo(promoted, (pct) => setDemoRenderPct(pct));
        onCacheDemoUrl(promoted.id, url);
      } else if (promoted.status === 'failed') {
        setSubmitError(promoted.errorMessage || 'Draft promotion failed.');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Promotion failed.');
    } finally {
      setPromoting(false);
    }
  };

  if (!activeProvider) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-zinc-400">
        No providers loaded.
      </div>
    );
  }

  const spec = activeProvider.spec;
  const activeVideoUrl = activeJob
    ? activeJob.videoUrl || demoBlobUrls[activeJob.id]
    : undefined;
  const allResChoices: Resolution[] = spec.builtIn
    ? spec.id === 'seedance_2_6'
      ? ['480p', '720p', '1080p', '4k'] // keep 480p clickable to demonstrate auto-upgrade warning!
      : spec.id === 'kling_4_5'
      ? ['480p', '720p', '1080p'] // keep 720p clickable to demonstrate auto-map warning!
      : spec.supportedResolutions
    : spec.supportedResolutions;

  const warnings = preview?.plan.warnings ?? [];
  const blockingErrors = preview?.plan.blockingErrors ?? [];
  const est = preview?.plan.estimatedCost;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 p-4 lg:grid-cols-[440px_1fr] xl:grid-cols-[480px_1fr]">
      {/* LEFT: COMPOSER */}
      <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto pr-1 pb-6">
        {/* Model selector grid */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Select Video Engine
            </span>
            <button
              type="button"
              onClick={onOpenKeyVault}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
            >
              <KeyRound className="h-3 w-3" />
              Rename API Keys
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {providers
              .filter((p) => p.enabled)
              .map((p) => {
                const selected = p.id === activeProvider.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectProvider(p.id)}
                    className={`group flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                      selected
                        ? 'border-white/25 bg-[#151b26] shadow-sm'
                        : 'border-white/[0.07] bg-[#0f131b] hover:border-white/15 hover:bg-[#131823]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: p.spec.accentColor }}
                        />
                        <span className="truncate">{p.displayName}</span>
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                          p.keyConfigured
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-zinc-700/50 text-zinc-400'
                        }`}
                      >
                        {p.keyConfigured ? (p.keySource === 'session' ? 'MEM' : 'ENV') : 'DEMO'}
                      </span>
                    </div>
                    <span className="mt-1 truncate font-mono text-[10px] text-zinc-500">
                      ${p.envVarName}
                    </span>
                    <span className="mt-0.5 text-[10px] text-zinc-400">
                      up to {p.spec.maxDurationSec}s ·{' '}
                      {p.spec.supportedResolutions[p.spec.supportedResolutions.length - 1].toUpperCase()}
                    </span>
                  </button>
                );
              })}
          </div>
        </section>

        {/* Active provider mode tabs */}
        <section className="flex flex-wrap gap-1.5 rounded-xl border border-white/[0.07] bg-[#0f131b] p-1.5">
          {spec.supportedModes.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
                mode === m
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </section>

        {/* Prompt editor */}
        <section className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0f131b] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-zinc-200">
              {mode === 'draft_to_final' ? 'Draft Promotion ID' : 'Prompt Direction'}
            </label>
            {mode !== 'draft_to_final' && (
              <button
                type="button"
                onClick={() =>
                  setPrompt(
                    STARTER_PROMPTS[activeProvider.id] ??
                      STARTER_PROMPTS.seedance_2_6
                  )
                }
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
              >
                <Wand2 className="h-3 w-3" />
                Sample
              </button>
            )}
          </div>

          {mode === 'draft_to_final' ? (
            <input
              type="text"
              value={draftId}
              onChange={(e) => setDraftId(e.target.value)}
              placeholder="Paste Kling 4.5 480p draft outputs[].id (valid 14 days)"
              className="w-full rounded-lg border border-white/10 bg-[#090b10] px-3 py-2 font-mono text-xs text-amber-200 placeholder:text-zinc-500 outline-none focus:border-amber-400/60"
            />
          ) : (
            <>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe camera movement, framing, lighting, subjects, motion pacing, and native sound..."
                className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#090b10] p-3 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-sky-400/50"
              />

              {/* PixVerse V7 0.1s timestamp chip bar */}
              {spec.supportsTimestamps && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-300/90">
                    <Clock className="h-3 w-3" />
                    0.1s Cues:
                  </span>
                  {[0, 2.5, 5.0, 8.5, 12.0, 20.0].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => handleInsertCue(s)}
                      className="rounded border border-rose-400/25 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-200 hover:bg-rose-500/20"
                    >
                      [{s.toFixed(1)}s]
                    </button>
                  ))}
                </div>
              )}

              {/* Prompt capacity meter */}
              <div className="flex items-center justify-between text-[10px] text-zinc-500">
                <span>{spec.promptLimitNote}</span>
                {klingLoad ? (
                  <span
                    className={`shrink-0 font-mono ${
                      klingLoad.withinLimit ? 'text-amber-300/80' : 'text-red-400'
                    }`}
                  >
                    {(klingLoad.ratio * 100).toFixed(1)}% weighted
                  </span>
                ) : (
                  <span className="shrink-0 font-mono">
                    {prompt.length.toLocaleString()} / {spec.maxPromptChars.toLocaleString()}
                  </span>
                )}
              </div>
            </>
          )}
        </section>

        {/* Reference Media */}
        {(mode !== 'text_to_video' || references.length > 0) && (
          <MediaReferencesPanel
            spec={spec}
            mode={mode}
            references={references}
            onChange={setReferences}
          />
        )}

        {/* Controls */}
        {mode !== 'draft_to_final' && (
          <section className="space-y-4 rounded-xl border border-white/[0.08] bg-[#0f131b] p-3.5">
            {/* Duration */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-200">
                  Duration{' '}
                  <span className="font-mono text-zinc-400">
                    ({spec.minDurationSec}–{spec.maxDurationSec}s)
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  {spec.supportsAutoDuration && (
                    <button
                      type="button"
                      onClick={() => setAutoDuration((v) => !v)}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                        autoDuration
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Auto (-1)
                    </button>
                  )}
                  <span className="w-12 text-right font-mono text-xs font-semibold text-white">
                    {autoDuration && spec.supportsAutoDuration ? 'AUTO' : `${durationSec}s`}
                  </span>
                </div>
              </div>
              {!(autoDuration && spec.supportsAutoDuration) && (
                <input
                  type="range"
                  min={spec.minDurationSec}
                  max={spec.maxDurationSec}
                  value={Math.min(Math.max(durationSec, spec.minDurationSec), spec.maxDurationSec)}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              )}
            </div>

            {/* Resolution */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-200">Resolution</span>
              <div className="flex flex-wrap gap-1.5">
                {allResChoices.map((res) => {
                  const selected = resolution === res;
                  const coerced = !spec.supportedResolutions.includes(res);
                  return (
                    <button
                      key={res}
                      type="button"
                      onClick={() => setResolution(res)}
                      className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs transition ${
                        selected
                          ? coerced
                            ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                            : 'border-white/30 bg-white/[0.14] text-white'
                          : 'border-white/[0.08] bg-[#090b10] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                      }`}
                    >
                      {res.toUpperCase()}
                      {res === '480p' && activeProvider.id === 'kling_4_5' ? ' Draft' : ''}
                      {coerced ? ' *' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Aspect ratio */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-200">Aspect Ratio</span>
              <div className="flex flex-wrap gap-1.5">
                {spec.supportedRatios.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRatio(r)}
                    className={`rounded-lg border px-2 py-1 font-mono text-[11px] transition ${
                      ratio === r
                        ? 'border-white/30 bg-white/[0.14] text-white'
                        : 'border-white/[0.08] bg-[#090b10] text-zinc-400 hover:bg-white/[0.06]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggle row */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={spec.audioAlwaysOn || !spec.supportsNativeAudio}
                onClick={() => setAudio((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  audio || spec.audioAlwaysOn
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-[#090b10] text-zinc-400'
                } disabled:cursor-default disabled:opacity-90`}
              >
                {audio || spec.audioAlwaysOn ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                Native Audio{spec.audioAlwaysOn ? ' (Always On)' : ''}
              </button>

              {spec.supportsHdr && (
                <button
                  type="button"
                  onClick={() => setDynamicRange((d) => (d === 'hdr' ? 'sdr' : 'hdr'))}
                  className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs transition ${
                    dynamicRange === 'hdr'
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-white/10 bg-[#090b10] text-zinc-400'
                  }`}
                >
                  {dynamicRange.toUpperCase()}
                </button>
              )}

              {spec.supportsOutputFormat && (
                <select
                  value={outputFormat}
                  onChange={(e) => setOutputFormat(e.target.value as OutputFormat)}
                  className="rounded-lg border border-white/10 bg-[#090b10] px-2 py-1.5 font-mono text-xs text-zinc-200 outline-none"
                >
                  <option value="mp4">MP4</option>
                  <option value="mov">MOV</option>
                </select>
              )}

              {spec.supportsReturnLastFrame && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={returnLastFrame}
                    onChange={(e) => setReturnLastFrame(e.target.checked)}
                    className="accent-emerald-400"
                  />
                  Last frame
                </label>
              )}

              {spec.supportsWatermark && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={watermark}
                    onChange={(e) => setWatermark(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Watermark
                </label>
              )}

              {spec.supportsSeed && (
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  placeholder="Seed (optional)"
                  className="w-28 rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 font-mono text-xs text-zinc-200 placeholder:text-zinc-500 outline-none"
                />
              )}
            </div>
          </section>
        )}

        {/* Execution mode + warnings + Generate CTA */}
        <section className="space-y-2.5 rounded-xl border border-white/[0.1] bg-[#121722] p-3.5">
          {/* Live/Demo switch */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-white/10 bg-[#090b10] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setExecutionMode('demo')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  executionMode === 'demo'
                    ? 'bg-sky-500/25 text-sky-200'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Simulated Demo
              </button>
              <button
                type="button"
                onClick={() => setExecutionMode('live')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  executionMode === 'live'
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Live API (${activeProvider.envVarName})
              </button>
            </div>
            {est && (
              <div className="text-right">
                <div className="font-mono text-sm font-semibold text-white">
                  {executionMode === 'demo' ? '$0.00' : `~$${est.totalUsd.toFixed(2)}`}
                </div>
                <div className="text-[10px] text-zinc-400">
                  {executionMode === 'demo'
                    ? `Live est. ~$${est.totalUsd.toFixed(2)}`
                    : `$${est.ratePerSecUsd.toFixed(3)}/s ref`}
                </div>
              </div>
            )}
          </div>

          {/* Warnings */}
          {warnings.length > 0 && (
            <div className="space-y-1.5">
              {warnings.map((w, idx) => (
                <div
                  key={`${w.code}-${idx}`}
                  className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    w.severity === 'warning'
                      ? 'border-amber-500/25 bg-amber-500/10 text-amber-200'
                      : 'border-sky-500/20 bg-sky-500/10 text-sky-200'
                  }`}
                >
                  {w.severity === 'warning' ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{w.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* Blocking errors */}
          {blockingErrors.length > 0 && (
            <div className="space-y-1.5">
              {blockingErrors.map((err, idx) => (
                <div
                  key={`${err.code}-${idx}`}
                  className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200"
                >
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{err.message}</span>
                </div>
              ))}
            </div>
          )}

          {submitError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {submitError}
            </div>
          )}

          <button
            type="button"
            disabled={generating || blockingErrors.length > 0}
            onClick={handleGenerate}
            style={{
              backgroundColor:
                generating || blockingErrors.length > 0 ? undefined : spec.accentColor,
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#090b10] shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {executionMode === 'demo'
                  ? `Rendering Simulated Preview… ${demoRenderPct}%`
                  : `Submitting to ${activeProvider.displayName}…`}
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                {executionMode === 'demo'
                  ? `Generate Simulated Demo (${activeProvider.displayName})`
                  : `Generate with ${activeProvider.displayName}`}
              </>
            )}
          </button>

          {executionMode === 'live' && !activeProvider.keyConfigured && (
            <p className="text-center text-[11px] text-amber-300/90">
              <button
                type="button"
                onClick={onOpenKeyVault}
                className="underline hover:text-amber-200"
              >
                Configure <code className="font-mono">{activeProvider.envVarName}</code> in Key Vault
              </button>{' '}
              or switch to Simulated Demo to test instantly.
            </p>
          )}
        </section>
      </div>

      {/* RIGHT: PREVIEW STAGE & LIVE INSPECTOR */}
      <div className="flex min-h-[460px] flex-col gap-3">
        {/* Stage / Inspector switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0f131b] px-3 py-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setRightTab('stage')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                rightTab === 'stage'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              <Film className="h-3.5 w-3.5" />
              Preview Stage
            </button>
            <button
              type="button"
              onClick={() => setRightTab('inspector')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                rightTab === 'inspector'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              <TerminalSquare className="h-3.5 w-3.5" />
              Live Request Inspector
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: spec.accentColor }}
            />
            <span className="font-medium text-zinc-200">{activeProvider.displayName}</span>
            <span className="font-mono text-zinc-500">{activeProvider.modelId}</span>
          </div>
        </div>

        {/* Main right area */}
        <div className="min-h-0 flex-1">
          {rightTab === 'inspector' ? (
            <RequestInspector preview={preview} loading={previewLoading} />
          ) : (
            <div className="studio-grid-bg flex h-full flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0b0e14] p-4">
              {/* Viewport */}
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border border-white/[0.07] bg-black/50 p-3">
                {activeVideoUrl && activeJob ? (
                  activeVideoUrl.startsWith('data:image') ? (
                    <img
                      src={activeVideoUrl}
                      alt="Simulated preview frame"
                      className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
                    />
                  ) : (
                    <video
                      key={activeVideoUrl}
                      src={activeVideoUrl}
                      controls
                      autoPlay
                      loop
                      playsInline
                      className="max-h-full max-w-full rounded-lg shadow-2xl"
                    />
                  )
                ) : (
                  <div className="flex max-w-md flex-col items-center gap-3 text-center">
                    <div
                      className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10"
                      style={{ backgroundColor: `${spec.accentColor}1a` }}
                    >
                      <Play className="h-6 w-6" style={{ color: spec.accentColor }} />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-white">
                        {activeJob && activeJob.status === 'processing'
                          ? `Job submitted to ${activeJob.providerName} (${activeJob.remoteTaskId})`
                          : `${activeProvider.displayName} Stage Ready`}
                      </h3>
                      <p className="text-xs leading-relaxed text-zinc-400">
                        {activeJob && activeJob.status === 'processing'
                          ? 'Polling happens in Library. Open Library to refresh status or continue drafting shots.'
                          : activeProvider.spec.tagline}
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                      {activeProvider.spec.notes.slice(0, 2).map((note, idx) => (
                        <span
                          key={idx}
                          className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-[10px] text-zinc-400"
                        >
                          {note}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Stage telemetry bar */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0f131b] px-3.5 py-2.5">
                {activeJob ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          activeJob.status === 'succeeded'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : activeJob.status === 'failed'
                            ? 'bg-red-500/15 text-red-300'
                            : 'bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {activeJob.executionMode === 'demo'
                          ? 'SIMULATED DEMO'
                          : activeJob.status}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-300">
                        {activeJob.resolution.toUpperCase()}
                        {activeJob.dynamicRange === 'hdr' ? ' HDR' : ''} · {activeJob.ratio} ·{' '}
                        {activeJob.durationSec === -1 ? 'Auto' : `${activeJob.durationSec}s`}
                      </span>
                      {activeJob.draftOutputId && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                          draft_id: {activeJob.draftOutputId.slice(0, 14)}…
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Kling 4.5 Draft -> 1080p Final Cut CTA */}
                      {activeJob.providerId === 'kling_4_5' &&
                        activeJob.resolution === '480p' &&
                        activeJob.draftOutputId &&
                        activeJob.status === 'succeeded' && (
                          <button
                            type="button"
                            disabled={promoting}
                            onClick={() => handlePromoteDraft(activeJob)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#090b10] transition hover:bg-amber-400 disabled:opacity-50"
                          >
                            <Layers className="h-3.5 w-3.5" />
                            {promoting ? 'Promoting…' : 'Promote → 1080p Final Cut'}
                          </button>
                        )}

                      {activeVideoUrl && (
                        <a
                          href={activeVideoUrl}
                          download={`${activeJob.providerId}-${activeJob.resolution}-${activeJob.id}.${
                            activeVideoUrl.startsWith('data:image') ? 'png' : 'webm'
                          }`}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.12]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </a>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[11px] text-zinc-400">
                      {est?.note || 'Select a model and click Generate or inspect the exact cURL request.'}
                    </div>
                    <a
                      href={spec.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-300 hover:text-white"
                    >
                      Official Docs
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
