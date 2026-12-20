import { useState } from 'react';
import { X, Plus, ShieldCheck } from 'lucide-react';
import { validateEnvVarName } from '../../shared/validation.ts';
import { isExcludedModel } from '../../shared/models.ts';
import { api } from '../lib/api.ts';
import type { ProviderStatus, Resolution } from '../../shared/types.ts';

interface CustomProviderModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (provider: ProviderStatus) => void;
}

export function CustomProviderModal({ open, onClose, onCreated }: CustomProviderModalProps) {
  const [displayName, setDisplayName] = useState('');
  const [vendor, setVendor] = useState('');
  const [envVarName, setEnvVarName] = useState('MY_VIDEO_API_KEY');
  const [modelId, setModelId] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://api.example.com');
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [authScheme, setAuthScheme] = useState<'bearer' | 'raw' | 'custom_prefix'>('bearer');
  const [authPrefix, setAuthPrefix] = useState('Token');
  const [createPath, setCreatePath] = useState('/v1/videos');
  const [pollPathTemplate, setPollPathTemplate] = useState('/v1/videos/{taskId}');
  const [responseTaskIdPath, setResponseTaskIdPath] = useState('id');
  const [responseStatusPath, setResponseStatusPath] = useState('status');
  const [responseVideoUrlPath, setResponseVideoUrlPath] = useState('video_url');
  const [costPerSecUsd, setCostPerSecUsd] = useState('0.08');
  const [maxDurationSec, setMaxDurationSec] = useState('30');
  const [resolutions, setResolutions] = useState<Resolution[]>(['720p', '1080p']);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const toggleResolution = (r: Resolution) => {
    setResolutions((prev) =>
      prev.includes(r) ? (prev.length > 1 ? prev.filter((x) => x !== r) : prev) : [...prev, r]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const envCheck = validateEnvVarName(envVarName);
    if (!envCheck.valid) {
      setError(envCheck.reason || 'Invalid environment variable name.');
      return;
    }

    if (isExcludedModel(displayName) || isExcludedModel(modelId)) {
      setError('LTX 2.5 is explicitly excluded from Open-Generative-Video-Models.');
      return;
    }

    setSaving(true);
    try {
      const created = await api.createCustomProvider({
        displayName,
        vendor: vendor || 'Custom BYOK Provider',
        envVarName: envVarName.trim(),
        modelId: modelId.trim(),
        baseUrl: baseUrl.trim(),
        authHeaderName: authHeaderName.trim(),
        authScheme,
        authPrefix: authScheme === 'custom_prefix' ? authPrefix.trim() : undefined,
        minDurationSec: 2,
        maxDurationSec: Math.max(4, Number(maxDurationSec) || 30),
        supportedResolutions: resolutions,
        supportedRatios: ['16:9', '9:16', '1:1', '4:3', '21:9'],
        supportedModes: ['text_to_video', 'image_to_video', 'reference_to_video'],
        supportsNativeAudio: true,
        costPerSecUsd: Math.max(0, Number(costPerSecUsd) || 0.08),
        mapping: {
          createPath: createPath.trim() || '/v1/videos',
          pollPathTemplate: pollPathTemplate.trim() || '/v1/videos/{taskId}',
          bodyPromptField: 'prompt',
          bodyModelField: 'model',
          bodyDurationField: 'duration',
          bodyResolutionField: 'resolution',
          bodyRatioField: 'aspect_ratio',
          bodyAudioField: 'audio',
          responseTaskIdPath: responseTaskIdPath.trim() || 'id',
          responseStatusPath: responseStatusPath.trim() || 'status',
          responseVideoUrlPath: responseVideoUrlPath.trim() || 'video_url',
          successStatuses: ['succeeded', 'completed', 'success', 'done'],
          failedStatuses: ['failed', 'error', 'canceled', 'cancelled'],
        },
      });
      onCreated(created);
      setDisplayName('');
      setModelId('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create provider.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#0f131b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">Add Custom BYOK Video Provider</h2>
            <p className="text-xs text-zinc-400">
              Wire any async REST video API with your own environment variable name &amp; JSON mappings.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.07] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="text-zinc-300">Provider Name *</span>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. My Studio Gateway"
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 text-zinc-100 outline-none focus:border-violet-400/60"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-300">Vendor Label</span>
              <input
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="e.g. Self-hosted / Gateway"
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 text-zinc-100 outline-none focus:border-violet-400/60"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-300">Your Custom API Key Env Var *</span>
              <input
                required
                value={envVarName}
                onChange={(e) => setEnvVarName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                placeholder="MY_CUSTOM_VIDEO_KEY"
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 font-mono text-sky-300 outline-none focus:border-violet-400/60"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-300">Model ID *</span>
              <input
                required
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder="e.g. veo-3.1-standard"
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 font-mono text-zinc-100 outline-none focus:border-violet-400/60"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="text-zinc-300">Base URL *</span>
              <input
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.example.com"
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 font-mono text-zinc-100 outline-none focus:border-violet-400/60"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-300">Max Duration (sec)</span>
              <input
                type="number"
                min={2}
                max={120}
                value={maxDurationSec}
                onChange={(e) => setMaxDurationSec(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 font-mono text-zinc-100 outline-none focus:border-violet-400/60"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-zinc-300">Auth Header Name</span>
              <input
                value={authHeaderName}
                onChange={(e) => setAuthHeaderName(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 font-mono text-zinc-100 outline-none focus:border-violet-400/60"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-300">Auth Scheme</span>
              <select
                value={authScheme}
                onChange={(e) => setAuthScheme(e.target.value as 'bearer' | 'raw' | 'custom_prefix')}
                className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 text-zinc-100 outline-none focus:border-violet-400/60"
              >
                <option value="bearer">Bearer &lt;key&gt;</option>
                <option value="raw">Raw &lt;key&gt; (e.g. API-KEY)</option>
                <option value="custom_prefix">Custom prefix</option>
              </select>
            </label>
            {authScheme === 'custom_prefix' ? (
              <label className="space-y-1 text-xs">
                <span className="text-zinc-300">Prefix</span>
                <input
                  value={authPrefix}
                  onChange={(e) => setAuthPrefix(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 font-mono text-zinc-100 outline-none focus:border-violet-400/60"
                />
              </label>
            ) : (
              <label className="space-y-1 text-xs">
                <span className="text-zinc-300">Est. Cost / sec (USD)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={costPerSecUsd}
                  onChange={(e) => setCostPerSecUsd(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#151b26] px-3 py-2 font-mono text-zinc-100 outline-none focus:border-violet-400/60"
                />
              </label>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-zinc-300">Supported Resolutions</span>
            <div className="flex flex-wrap gap-2">
              {(['480p', '720p', '1080p', '2k', '4k'] as Resolution[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleResolution(r)}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs transition ${
                    resolutions.includes(r)
                      ? 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07]'
                  }`}
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0b0e14] p-3.5 space-y-3">
            <div className="text-xs font-medium text-zinc-200">REST Endpoint &amp; JSON Response Paths</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="text-zinc-400">Create POST Path</span>
                <input
                  value={createPath}
                  onChange={(e) => setCreatePath(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#151b26] px-2.5 py-1.5 font-mono text-zinc-200 outline-none"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-zinc-400">Poll GET Path (use &#123;taskId&#125;)</span>
                <input
                  value={pollPathTemplate}
                  onChange={(e) => setPollPathTemplate(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#151b26] px-2.5 py-1.5 font-mono text-zinc-200 outline-none"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-zinc-400">Task ID JSON Path</span>
                <input
                  value={responseTaskIdPath}
                  onChange={(e) => setResponseTaskIdPath(e.target.value)}
                  placeholder="id or data.task_id"
                  className="w-full rounded-lg border border-white/10 bg-[#151b26] px-2.5 py-1.5 font-mono text-zinc-200 outline-none"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-zinc-400">Status JSON Path</span>
                <input
                  value={responseStatusPath}
                  onChange={(e) => setResponseStatusPath(e.target.value)}
                  placeholder="status or output.task_status"
                  className="w-full rounded-lg border border-white/10 bg-[#151b26] px-2.5 py-1.5 font-mono text-zinc-200 outline-none"
                />
              </label>
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="text-zinc-400">Video URL JSON Path</span>
                <input
                  value={responseVideoUrlPath}
                  onChange={(e) => setResponseVideoUrlPath(e.target.value)}
                  placeholder="video_url or output.video_url"
                  className="w-full rounded-lg border border-white/10 bg-[#151b26] px-2.5 py-1.5 font-mono text-zinc-200 outline-none"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-200/90">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Zero LTX 2.5 policy enforced — LTX model identifiers are blocked automatically.</span>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-400 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {saving ? 'Adding…' : 'Save Custom Provider'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
