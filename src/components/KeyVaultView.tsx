import { useEffect, useState } from 'react';
import {
  KeyRound,
  Plus,
  Copy,
  Check,
  Download,
  Save,
  Trash2,
  ShieldCheck,
  EyeOff,
  Lock,
  Smartphone,
  Monitor,
  ExternalLink,
  FolderOpen,
} from 'lucide-react';
import { validateEnvVarName } from '../../shared/validation.ts';
import {
  api,
  getSavedServerUrl,
  isCapacitorNative,
  isOnDeviceMode,
  setSavedServerUrl,
} from '../lib/api.ts';
import type { ProviderStatus } from '../../shared/types.ts';
import { CustomProviderModal } from './CustomProviderModal.tsx';

const RELEASES_URL =
  'https://github.com/landonellis006-collab/Open-Generative-Video-Models/releases/tag/v1.0.0';

interface KeyVaultViewProps {
  providers: ProviderStatus[];
  onProvidersChanged: (next: ProviderStatus[]) => void;
}

interface DraftFields {
  envVarName: string;
  modelId: string;
  baseUrl: string;
  region: string;
  workspaceId: string;
  authHeaderName: string;
  authScheme: 'bearer' | 'raw' | 'custom_prefix';
  enabled: boolean;
}

export function KeyVaultView({ providers, onProvidersChanged }: KeyVaultViewProps) {
  const [drafts, setDrafts] = useState<Record<string, DraftFields>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ id: string; text: string; isError?: boolean } | null>(
    null
  );
  const [sessionInputs, setSessionInputs] = useState<Record<string, string>>({});
  const [envExample, setEnvExample] = useState('');
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getSavedServerUrl());
  const [serverNote, setServerNote] = useState('');
  const desktopBridge =
    typeof window !== 'undefined'
      ? (window as unknown as {
          OVS_DESKTOP?: { isDesktop?: boolean; openDataDir?: () => Promise<string> };
        }).OVS_DESKTOP
      : undefined;
  const isNativeMobile = isCapacitorNative();

  useEffect(() => {
    const next: Record<string, DraftFields> = {};
    for (const p of providers) {
      next[p.id] = {
        envVarName: p.envVarName,
        modelId: p.modelId,
        baseUrl: p.baseUrl,
        region: p.region || '',
        workspaceId: p.workspaceId || '',
        authHeaderName: p.authHeaderName,
        authScheme: p.authScheme,
        enabled: p.enabled,
      };
    }
    setDrafts(next);
  }, [providers]);

  const refreshEnvExample = async () => {
    const text = await api.getEnvExample();
    setEnvExample(text);
  };

  useEffect(() => {
    refreshEnvExample().catch(() => {});
  }, [providers]);

  const updateDraft = (id: string, patch: Partial<DraftFields>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }));
  };

  const handleSave = async (provider: ProviderStatus) => {
    const d = drafts[provider.id];
    if (!d) return;
    const envCheck = validateEnvVarName(d.envVarName);
    if (!envCheck.valid) {
      setStatusMsg({ id: provider.id, text: envCheck.reason || 'Invalid env var name', isError: true });
      return;
    }

    setSavingId(provider.id);
    setStatusMsg(null);
    try {
      const updated = await api.updateProvider(provider.id, {
        envVarName: d.envVarName.trim(),
        modelId: d.modelId.trim(),
        baseUrl: d.baseUrl.trim(),
        region: d.region.trim() || undefined,
        workspaceId: d.workspaceId.trim(),
        authHeaderName: d.authHeaderName.trim(),
        authScheme: d.authScheme,
        enabled: d.enabled,
      });
      onProvidersChanged(providers.map((p) => (p.id === updated.id ? updated : p)));
      setStatusMsg({ id: provider.id, text: `Saved! Now reading $${updated.envVarName}` });
      await refreshEnvExample();
    } catch (err) {
      setStatusMsg({
        id: provider.id,
        text: err instanceof Error ? err.message : 'Save failed',
        isError: true,
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleSetSessionKey = async (providerId: string) => {
    const val = (sessionInputs[providerId] || '').trim();
    if (!val) return;
    try {
      const updated = await api.setSessionKey(providerId, val);
      onProvidersChanged(providers.map((p) => (p.id === updated.id ? updated : p)));
      setSessionInputs((prev) => ({ ...prev, [providerId]: '' }));
      setStatusMsg({
        id: providerId,
        text: 'Session key loaded in RAM only (cleared on server restart).',
      });
    } catch (err) {
      setStatusMsg({
        id: providerId,
        text: err instanceof Error ? err.message : 'Failed to store session key',
        isError: true,
      });
    }
  };

  const handleClearSessionKey = async (providerId: string) => {
    const updated = await api.clearSessionKey(providerId);
    onProvidersChanged(providers.map((p) => (p.id === updated.id ? updated : p)));
    setStatusMsg({ id: providerId, text: 'In-memory session key cleared.' });
  };

  const handleDeleteCustom = async (providerId: string) => {
    await api.deleteProvider(providerId);
    onProvidersChanged(providers.filter((p) => p.id !== providerId));
  };

  const handleDownloadEnv = () => {
    const blob = new Blob([envExample], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '.env.example';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyEnv = async () => {
    await navigator.clipboard.writeText(envExample);
    setCopiedEnv(true);
    setTimeout(() => setCopiedEnv(false), 1600);
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto max-w-6xl space-y-6 pb-10">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
              <KeyRound className="h-5 w-5 text-sky-400" />
              BYOK API Key Vault
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-zinc-400">
              Name your own environment variables for every model (for example{' '}
              <code className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-sky-300">
                MY_SEEDANCE_TOKEN
              </code>{' '}
              instead of <code className="font-mono text-zinc-300">ARK_API_KEY</code>). Raw API
              keys never leave your backend and are never echoed back to the browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-500 px-4 py-2 text-xs font-semibold text-white shadow-lg transition hover:bg-violet-400"
          >
            <Plus className="h-4 w-4" />
            Add Custom Provider
          </button>
        </div>

        {/* Policy strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] px-4 py-2.5 text-xs text-emerald-200/90">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              100% Free &amp; Open Source (MIT) · Zero LTX 2.5 dependency · Supports custom
              self-hosted or gateway REST endpoints.
            </span>
          </div>
          {desktopBridge?.openDataDir && (
            <button
              type="button"
              onClick={() => desktopBridge.openDataDir?.()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/[0.12]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Open Data Folder
            </button>
          )}
        </div>

        {/* Desktop EXE & Android APK Release Links + Mobile Server Switch */}
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0f131b] p-3.5">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Monitor className="h-3.5 w-3.5 text-sky-400" />
                <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                Windows (.exe) &amp; Android (.apk) Launch Releases
              </div>
              <p className="text-[11px] text-zinc-400">
                Built from branch <code className="font-mono text-zinc-300">arena/6f2557f0-open-generative-video-models</code> via GitHub Actions.
              </p>
            </div>
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.12]"
            >
              Releases
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="flex flex-col justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0f131b] p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                Runtime Mode:{' '}
                <span className="font-mono text-sky-300">
                  {isOnDeviceMode()
                    ? 'On-Device Standalone (APK)'
                    : desktopBridge?.isDesktop
                    ? 'Local Embedded Server (EXE)'
                    : getSavedServerUrl()
                    ? 'Remote Self-Hosted Server'
                    : 'Local Server (/api)'}
                </span>
              </span>
              {serverNote && <span className="text-[10px] text-emerald-300">{serverNote}</span>}
            </div>
            {(isNativeMobile || getSavedServerUrl()) && (
              <div className="flex gap-2">
                <input
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                  placeholder="Optional self-hosted URL (e.g. http://192.168.1.50:8787)"
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    setSavedServerUrl(serverUrlInput);
                    const fresh = await api.listProviders().catch(() => null);
                    if (fresh) {
                      onProvidersChanged(fresh);
                      setServerNote('Switched & synced');
                    } else {
                      setServerNote('Saved (check server reachability)');
                    }
                  }}
                  className="rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-semibold text-[#090b10] hover:bg-sky-400"
                >
                  Apply
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Provider cards */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {providers.map((p) => {
            const d = drafts[p.id];
            if (!d) return null;
            const envCheck = validateEnvVarName(d.envVarName);
            const msg = statusMsg?.id === p.id ? statusMsg : null;

            return (
              <div
                key={p.id}
                className="flex flex-col gap-3.5 rounded-2xl border border-white/[0.08] bg-[#0f131b] p-4"
              >
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: p.spec.accentColor }}
                      />
                      <h2 className="text-sm font-semibold text-white">{p.displayName}</h2>
                      {!p.builtIn && (
                        <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                          CUSTOM
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">{p.spec.vendor}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        p.keyConfigured
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {p.keySource === 'env'
                        ? 'ENV SET'
                        : p.keySource === 'session'
                        ? 'RAM KEY SET'
                        : 'KEY MISSING'}
                    </span>
                    {!p.builtIn && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustom(p.id)}
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-500/15 hover:text-red-300"
                        title="Delete custom provider"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Custom Env Var Name */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-zinc-300">Custom API Key Env Var Name</span>
                    <input
                      value={d.envVarName}
                      onChange={(e) =>
                        updateDraft(p.id, {
                          envVarName: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''),
                        })
                      }
                      className={`w-full rounded-lg border bg-[#090b10] px-2.5 py-2 font-mono text-xs text-sky-300 outline-none ${
                        envCheck.valid
                          ? 'border-white/10 focus:border-sky-400/60'
                          : 'border-red-500/50'
                      }`}
                    />
                    {!envCheck.valid && (
                      <span className="block text-[10px] text-red-300">{envCheck.reason}</span>
                    )}
                  </label>

                  {/* Model Variant / ID */}
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-zinc-300">Model ID</span>
                    {p.spec.variants.length > 1 ? (
                      <select
                        value={d.modelId}
                        onChange={(e) => updateDraft(p.id, { modelId: e.target.value })}
                        className="w-full rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-sky-400/60"
                      >
                        {p.spec.variants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} ({v.id})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={d.modelId}
                        onChange={(e) => updateDraft(p.id, { modelId: e.target.value })}
                        className="w-full rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-sky-400/60"
                      />
                    )}
                  </label>
                </div>

                {/* Region + Workspace ID (HappyWan Prime / Kling) */}
                {p.spec.availableRegions && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs">
                      <span className="text-zinc-400">Region Host</span>
                      <select
                        value={d.region}
                        onChange={(e) => {
                          const regionId = e.target.value;
                          const matched = p.spec.availableRegions?.find((r) => r.id === regionId);
                          updateDraft(p.id, {
                            region: regionId,
                            baseUrl: matched ? matched.hostTemplate : d.baseUrl,
                          });
                        }}
                        className="w-full rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
                      >
                        {p.spec.availableRegions.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    {p.spec.requiresWorkspaceId && (
                      <label className="space-y-1 text-xs">
                        <span className="text-zinc-400">Workspace ID (Model Studio)</span>
                        <input
                          value={d.workspaceId}
                          onChange={(e) => updateDraft(p.id, { workspaceId: e.target.value })}
                          placeholder="ws-xxxxxxxx"
                          className="w-full rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 font-mono text-xs text-emerald-300 placeholder:text-zinc-600 outline-none"
                        />
                      </label>
                    )}
                  </div>
                )}

                {/* Base URL & Auth header */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
                  <label className="space-y-1 text-xs">
                    <span className="text-zinc-400">Base Endpoint URL</span>
                    <input
                      value={d.baseUrl}
                      onChange={(e) => updateDraft(p.id, { baseUrl: e.target.value })}
                      className="w-full rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 outline-none"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-zinc-400">Auth Header</span>
                    <input
                      value={d.authHeaderName}
                      onChange={(e) => updateDraft(p.id, { authHeaderName: e.target.value })}
                      className="w-full rounded-lg border border-white/10 bg-[#090b10] px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 outline-none"
                    />
                  </label>
                </div>

                {/* Optional Session-Only Key Input */}
                <div className="rounded-xl border border-white/[0.06] bg-[#090b10] p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[10px] text-zinc-400">
                    <span className="inline-flex items-center gap-1 font-medium text-zinc-300">
                      <Lock className="h-3 w-3 text-amber-400" />
                      Optional Session-Only Key (RAM only — never written to disk)
                    </span>
                    {p.keySource === 'session' && (
                      <button
                        type="button"
                        onClick={() => handleClearSessionKey(p.id)}
                        className="text-red-300 hover:text-red-200"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      autoComplete="off"
                      value={sessionInputs[p.id] || ''}
                      onChange={(e) =>
                        setSessionInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      placeholder={`Paste temporary key for ${d.envVarName}…`}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#141923] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                    <button
                      type="button"
                      disabled={!(sessionInputs[p.id] || '').trim()}
                      onClick={() => handleSetSessionKey(p.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.12] disabled:opacity-40"
                    >
                      <EyeOff className="h-3 w-3" />
                      Load
                    </button>
                  </div>
                </div>

                {/* Footer save bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={d.enabled}
                        onChange={(e) => updateDraft(p.id, { enabled: e.target.checked })}
                        className="accent-sky-400"
                      />
                      Enabled in Studio
                    </label>
                    {msg && (
                      <span
                        className={`text-[11px] ${
                          msg.isError ? 'text-red-300' : 'text-emerald-300'
                        }`}
                      >
                        {msg.text}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={savingId === p.id || !envCheck.valid}
                    onClick={() => handleSave(p)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#090b10] transition hover:bg-zinc-200 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingId === p.id ? 'Saving…' : 'Save Config'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Dynamic .env.example Export */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f131b] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Dynamic <code className="font-mono text-sky-300">.env.example</code> Generator
              </h3>
              <p className="text-[11px] text-zinc-400">
                Updates live whenever you rename a variable or add a custom provider. Copy to{' '}
                <code className="font-mono text-zinc-300">.env</code> (gitignored) on your server.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyEnv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1]"
              >
                {copiedEnv ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadEnv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-[#090b10] hover:bg-sky-400"
              >
                <Download className="h-3.5 w-3.5" />
                Download .env.example
              </button>
            </div>
          </div>
          <pre className="max-h-72 overflow-auto bg-[#090b10] p-4 font-mono text-[11px] leading-relaxed text-zinc-300">
            {envExample}
          </pre>
        </section>
      </div>

      <CustomProviderModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(created) => {
          onProvidersChanged([...providers, created]);
          refreshEnvExample().catch(() => {});
        }}
      />
    </div>
  );
}
