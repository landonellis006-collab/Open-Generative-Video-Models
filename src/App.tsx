import { useCallback, useEffect, useState } from 'react';
import {
  Sparkles,
  Clapperboard,
  KeyRound,
  Library,
  GitCompareArrows,
  Film,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { api } from './lib/api.ts';
import type { ProviderStatus, VideoJob } from '../shared/types.ts';
import { StudioView } from './components/StudioView.tsx';
import { DirectorView } from './components/DirectorView.tsx';
import { KeyVaultView } from './components/KeyVaultView.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import { CompareView } from './components/CompareView.tsx';

type ActiveTab = 'studio' | 'director' | 'keys' | 'library' | 'compare';

export function App() {
  const [tab, setTab] = useState<ActiveTab>('studio');
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string>('seedance_2_6');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draftToLoad, setDraftToLoad] = useState<VideoJob | null>(null);
  const [demoBlobUrls, setDemoBlobUrls] = useState<Record<string, string>>({});

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [providerList, jobList] = await Promise.all([api.listProviders(), api.listJobs()]);
      setProviders(providerList);
      setJobs(jobList);
      if (providerList.length > 0 && !providerList.some((p) => p.id === selectedProviderId)) {
        setSelectedProviderId(providerList[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach the backend API server. Is it running?'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedProviderId]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const handleJobCreated = useCallback((job: VideoJob) => {
    setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
  }, []);

  const handleJobUpdated = useCallback((job: VideoJob) => {
    setJobs((prev) => prev.map((j) => (j.id === job.id ? job : j)));
  }, []);

  const handleJobDeleted = useCallback((jobId: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
  }, []);

  const handleCacheDemoUrl = useCallback((jobId: string, url: string) => {
    setDemoBlobUrls((prev) => ({ ...prev, [jobId]: url }));
  }, []);

  const configuredCount = providers.filter((p) => p.keyConfigured).length;
  const activeJobCount = jobs.filter(
    (j) => j.status === 'processing' || j.status === 'queued'
  ).length;

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof Sparkles;
    badge?: string;
  }> = [
    { id: 'studio', label: 'Studio', icon: Sparkles },
    { id: 'director', label: 'Director', icon: Clapperboard },
    {
      id: 'keys',
      label: 'Key Vault',
      icon: KeyRound,
      badge: `${configuredCount}/${providers.length}`,
    },
    {
      id: 'library',
      label: 'Library',
      icon: Library,
      badge: activeJobCount > 0 ? `${activeJobCount} live` : jobs.length > 0 ? `${jobs.length}` : undefined,
    },
    { id: 'compare', label: 'Compare', icon: GitCompareArrows },
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#090b10] text-zinc-100">
      {/* Top Studio Navigation Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0c0f16]/95 px-4 backdrop-blur">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-gradient-to-br from-sky-500/25 via-emerald-500/15 to-amber-500/25">
            <Film className="h-4 w-4 text-white" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2 text-sm font-semibold tracking-tight text-white">
              Open Video Studio
              <span className="hidden rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-emerald-300 sm:inline-block">
                No LTX 2.5
              </span>
            </div>
            <div className="hidden text-[10px] text-zinc-400 md:block">
              BYOK · Seedance 2.6 · HappyWan Prime · Kling 4.5 · PixVerse V7
            </div>
          </div>
        </div>

        {/* Center nav tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-white/[0.12] text-white'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{item.label}</span>
                {item.badge && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                      active ? 'bg-white/15 text-white' : 'bg-white/[0.06] text-zinc-400'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right badge */}
        <div className="hidden items-center gap-2 lg:flex">
          <a
            href="https://github.com/landonellis006-collab/Open-Generative-Video-Models/releases/tag/v1.0.0"
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-sky-400/25 bg-sky-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-sky-300 transition hover:bg-sky-500/20"
          >
            APK · EXE Releases
          </a>
          <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-zinc-400">
            v1.0.0 · MIT
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
            Loading video engine registry…
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6">
            <div className="max-w-md space-y-3 rounded-2xl border border-red-500/25 bg-red-500/10 p-5 text-center">
              <AlertCircle className="mx-auto h-7 w-7 text-red-400" />
              <div className="text-sm font-semibold text-white">API Server Unavailable</div>
              <p className="text-xs text-red-200/90">{error}</p>
              <button
                type="button"
                onClick={loadInitial}
                className="rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-[#090b10]"
              >
                Retry Connection
              </button>
            </div>
          </div>
        ) : tab === 'studio' ? (
          <StudioView
            providers={providers}
            selectedProviderId={selectedProviderId}
            onSelectProvider={setSelectedProviderId}
            onJobCreated={handleJobCreated}
            onOpenKeyVault={() => setTab('keys')}
            draftToLoad={draftToLoad}
            onClearLoadedDraft={() => setDraftToLoad(null)}
            demoBlobUrls={demoBlobUrls}
            onCacheDemoUrl={handleCacheDemoUrl}
          />
        ) : tab === 'director' ? (
          <DirectorView
            providers={providers}
            onJobCreated={handleJobCreated}
            onCacheDemoUrl={handleCacheDemoUrl}
            onGoToLibrary={() => setTab('library')}
          />
        ) : tab === 'keys' ? (
          <KeyVaultView providers={providers} onProvidersChanged={setProviders} />
        ) : tab === 'library' ? (
          <LibraryView
            jobs={jobs}
            providers={providers}
            demoBlobUrls={demoBlobUrls}
            onCacheDemoUrl={handleCacheDemoUrl}
            onJobUpdated={handleJobUpdated}
            onJobCreated={handleJobCreated}
            onJobDeleted={handleJobDeleted}
            onLoadIntoStudio={(job) => {
              setDraftToLoad(job);
              setTab('studio');
            }}
          />
        ) : (
          <CompareView
            providers={providers}
            onUseProvider={(id) => {
              setSelectedProviderId(id);
              setTab('studio');
            }}
          />
        )}
      </main>
    </div>
  );
}

export default App;
