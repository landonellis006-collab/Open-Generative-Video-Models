import { useMemo, useState } from 'react';
import {
  Library,
  RefreshCw,
  Trash2,
  Download,
  Layers,
  ArrowUpLeft,
  Play,
  Film,
  Loader2,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { renderSimulatedDemoVideo } from '../lib/demoRenderer.ts';
import type { ProviderStatus, VideoJob } from '../../shared/types.ts';

interface LibraryViewProps {
  jobs: VideoJob[];
  providers: ProviderStatus[];
  demoBlobUrls: Record<string, string>;
  onCacheDemoUrl: (jobId: string, url: string) => void;
  onJobUpdated: (job: VideoJob) => void;
  onJobCreated: (job: VideoJob) => void;
  onJobDeleted: (jobId: string) => void;
  onLoadIntoStudio: (job: VideoJob) => void;
}

export function LibraryView({
  jobs,
  providers,
  demoBlobUrls,
  onCacheDemoUrl,
  onJobUpdated,
  onJobCreated,
  onJobDeleted,
  onLoadIntoStudio,
}: LibraryViewProps) {
  const [filterProvider, setFilterProvider] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const filtered = useMemo(() => {
    return jobs.filter((j) => {
      if (filterProvider !== 'all' && j.providerId !== filterProvider) return false;
      if (filterStatus !== 'all' && j.status !== filterStatus) return false;
      return true;
    });
  }, [jobs, filterProvider, filterStatus]);

  const handleRefresh = async (job: VideoJob) => {
    setBusyId(job.id);
    setErrorMsg('');
    try {
      const updated = await api.refreshJob(job.id);
      onJobUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Refresh failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRenderPreview = async (job: VideoJob) => {
    setBusyId(job.id);
    setErrorMsg('');
    try {
      const url = await renderSimulatedDemoVideo(job);
      onCacheDemoUrl(job.id, url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Preview render failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePromote = async (job: VideoJob) => {
    setBusyId(job.id);
    setErrorMsg('');
    try {
      const finalJob = await api.promoteKlingDraft(job.id);
      onJobCreated(finalJob);
      if (finalJob.executionMode === 'demo' && finalJob.status === 'succeeded') {
        const url = await renderSimulatedDemoVideo(finalJob);
        onCacheDemoUrl(finalJob.id, url);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Promotion failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (jobId: string) => {
    await api.deleteJob(jobId);
    onJobDeleted(jobId);
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto max-w-6xl space-y-5 pb-10">
        {/* Header & filters */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
              <Library className="h-5 w-5 text-amber-400" />
              Generation Queue &amp; Library
            </h1>
            <p className="text-xs text-zinc-400">
              {jobs.length} recorded job{jobs.length === 1 ? '' : 's'} persisted locally in{' '}
              <code className="font-mono text-zinc-300">data/jobs.json</code> (gitignored).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterProvider}
              onChange={(e) => setFilterProvider(e.target.value)}
              className="rounded-lg border border-white/10 bg-[#0f131b] px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
            >
              <option value="all">All models</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-lg border border-white/10 bg-[#0f131b] px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
            >
              <option value="all">All statuses</option>
              <option value="succeeded">Succeeded</option>
              <option value="processing">Processing</option>
              <option value="queued">Queued</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-[#0f131b]/50 py-20 text-center">
            <Film className="h-9 w-9 text-zinc-600" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-200">No video jobs yet</p>
              <p className="text-xs text-zinc-500">
                Launch a shot from Studio or queue a multi-segment sequence in Director.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((job) => {
              const p = providers.find((x) => x.id === job.providerId);
              const mediaUrl = job.videoUrl || demoBlobUrls[job.id];
              const isBusy = busyId === job.id;

              return (
                <article
                  key={job.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0f131b]"
                >
                  {/* Media preview area */}
                  <div className="relative flex aspect-video items-center justify-center bg-black/70">
                    {mediaUrl ? (
                      mediaUrl.startsWith('data:image') ? (
                        <img
                          src={mediaUrl}
                          alt={job.prompt}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <video
                          src={mediaUrl}
                          controls
                          loop
                          playsInline
                          className="h-full w-full object-contain"
                        />
                      )
                    ) : job.executionMode === 'demo' && job.status === 'succeeded' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRenderPreview(job)}
                        className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.15]"
                      >
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                        Render Simulated Preview
                      </button>
                    ) : (
                      <div className="px-4 text-center text-xs text-zinc-400">
                        {job.status === 'failed'
                          ? job.errorMessage || 'Task failed.'
                          : job.remoteTaskId
                          ? `Remote task ${job.remoteTaskId} (${job.remoteStatus || job.status})`
                          : 'Waiting for upstream video URL…'}
                      </div>
                    )}

                    {/* Top badges */}
                    <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      <span
                        className="rounded-md px-2 py-0.5 text-[10px] font-bold text-[#090b10]"
                        style={{ backgroundColor: p?.spec.accentColor ?? '#38bdf8' }}
                      >
                        {job.providerName}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase backdrop-blur ${
                          job.status === 'succeeded'
                            ? 'bg-emerald-950/80 text-emerald-300'
                            : job.status === 'failed'
                            ? 'bg-red-950/80 text-red-300'
                            : 'bg-sky-950/80 text-sky-300'
                        }`}
                      >
                        {job.executionMode === 'demo' ? 'DEMO' : job.status}
                      </span>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="flex flex-1 flex-col gap-3 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
                      <span>
                        {job.resolution.toUpperCase()}
                        {job.dynamicRange === 'hdr' ? ' HDR' : ''} · {job.ratio} ·{' '}
                        {job.durationSec === -1 ? 'Auto' : `${job.durationSec}s`}
                      </span>
                      <span>
                        {job.executionMode === 'demo'
                          ? '$0.00 (sim)'
                          : `~$${job.estimatedCostUsd.toFixed(2)}`}
                      </span>
                    </div>

                    <p className="line-clamp-2 text-xs leading-relaxed text-zinc-200">
                      {job.prompt || `Promoted from draft ${job.promotedFromJobId}`}
                    </p>

                    {job.draftOutputId && (
                      <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 font-mono text-[10px] text-amber-200">
                        Draft ID: {job.draftOutputId} (14-day promotion window)
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoadIntoStudio(job)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.1]"
                        >
                          <ArrowUpLeft className="h-3 w-3" />
                          Load
                        </button>

                        {job.executionMode === 'live' &&
                          (job.status === 'processing' || job.status === 'queued') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRefresh(job)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                            >
                              <RefreshCw className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`} />
                              Poll
                            </button>
                          )}

                        {job.providerId === 'kling_4_5' &&
                          job.resolution === '480p' &&
                          job.draftOutputId &&
                          job.status === 'succeeded' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePromote(job)}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-[#090b10] hover:bg-amber-400 disabled:opacity-50"
                            >
                              <Layers className="h-3 w-3" />
                              → 1080p Final
                            </button>
                          )}

                        {mediaUrl && (
                          <a
                            href={mediaUrl}
                            download={`${job.providerId}-${job.id}.${
                              mediaUrl.startsWith('data:image') ? 'png' : 'webm'
                            }`}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.1]"
                          >
                            <Download className="h-3 w-3" />
                            Save
                          </a>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDelete(job.id)}
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-500/15 hover:text-red-300"
                        title="Delete job"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
