import {
  buildSpecFromConfig,
  getDefaultProviderConfigs,
  isExcludedModel,
} from '../../shared/models.ts';
import { normalizeGenerationRequest, validateEnvVarName } from '../../shared/validation.ts';
import type {
  BuiltHttpRequest,
  GenerationRequest,
  NormalizedGenerationPlan,
  ProviderConfig,
  ProviderId,
  ProviderStatus,
  Storyboard,
  VideoJob,
} from '../../shared/types.ts';

const LS_PROVIDERS = 'ovs_providers_v1';
const LS_JOBS = 'ovs_jobs_v1';
const LS_STORYBOARDS = 'ovs_storyboards_v1';

// In-memory only on-device keys (never written to localStorage or echoed back)
const memoryKeys = new Map<string, string>();

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function readLs<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLs(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

function getByPath(obj: unknown, pathExpr: string): unknown {
  if (!pathExpr || obj === null || obj === undefined) return undefined;
  const parts = pathExpr.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let curr: unknown = obj;
  for (const part of parts) {
    if (curr === null || curr === undefined) return undefined;
    if (Array.isArray(curr)) curr = curr[Number(part)];
    else if (typeof curr === 'object') curr = (curr as Record<string, unknown>)[part];
    else return undefined;
  }
  return curr;
}

function setByPath(target: Record<string, unknown>, pathExpr: string, value: unknown): void {
  const parts = pathExpr.split('.').filter(Boolean);
  let curr: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
    if (!curr[k] || typeof curr[k] !== 'object' || Array.isArray(curr[k])) curr[k] = {};
    curr = curr[k] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1];
  if (leaf && leaf !== '__proto__' && leaf !== 'constructor' && leaf !== 'prototype') {
    curr[leaf] = value;
  }
}

function resolveBaseUrl(cfg: ProviderConfig): string {
  let base = cfg.baseUrl.trim().replace(/\/+$/, '');
  if (cfg.workspaceId?.trim()) {
    base = base.replace(/\{WorkspaceId\}/gi, cfg.workspaceId.trim());
  }
  return base;
}

function buildAuth(cfg: ProviderConfig, apiKey: string | null) {
  const headerName = cfg.authHeaderName?.trim() || 'Authorization';
  const fmt = (s: string) =>
    cfg.authScheme === 'bearer'
      ? `Bearer ${s}`
      : cfg.authScheme === 'custom_prefix' && cfg.authPrefix
      ? `${cfg.authPrefix} ${s}`
      : s;
  const placeholder = `\${${cfg.envVarName}}`;
  return {
    headers: { 'Content-Type': 'application/json', [headerName]: fmt(apiKey ?? placeholder) },
    previewHeaders: { 'Content-Type': 'application/json', [headerName]: fmt(placeholder) },
  };
}

function formatCurl(method: 'POST' | 'GET', url: string, headers: Record<string, string>, body?: Record<string, unknown>): string {
  const lines = [`curl -X ${method} "${url.replace(/"/g, '\\"')}"`];
  for (const [k, v] of Object.entries(headers)) {
    lines.push(`  -H "${k}: ${v.replace(/"/g, '\\"')}"`);
  }
  if (body && method === 'POST') {
    lines.push(`  -d '${JSON.stringify(body, null, 2).replace(/'/g, "'\\''")}'`);
  }
  return lines.join(' \\\n');
}

function buildCreateReq(
  plan: NormalizedGenerationPlan,
  cfg: ProviderConfig,
  apiKey: string | null
): BuiltHttpRequest {
  const baseUrl = resolveBaseUrl(cfg);
  const { headers, previewHeaders } = buildAuth(cfg, apiKey);

  if (cfg.id === 'seedance_2_6') {
    const url = `${baseUrl}/api/v3/contents/generations/tasks`;
    const content: Array<Record<string, unknown>> = [];
    if (plan.prompt) content.push({ type: 'text', text: plan.prompt });
    for (const ref of plan.references) {
      if (ref.kind === 'image') {
        content.push({
          type: 'image_url',
          role: ref.role === 'reference' ? 'reference_image' : ref.role,
          image_url: { url: ref.url },
        });
      } else if (ref.kind === 'video') {
        content.push({ type: 'video_url', role: 'reference_video', video_url: { url: ref.url } });
      } else {
        content.push({ type: 'audio_url', role: 'reference_audio', audio_url: { url: ref.url } });
      }
    }
    const body: Record<string, unknown> = {
      model: plan.modelId,
      content,
      resolution: plan.resolution,
      ratio: plan.ratio,
      duration: plan.durationSec,
      generate_audio: plan.audio,
      watermark: plan.watermark,
    };
    if (typeof plan.seed === 'number') body.seed = plan.seed;
    return {
      method: 'POST',
      url,
      headers,
      previewHeaders,
      body,
      pollUrlTemplate: `${baseUrl}/api/v3/contents/generations/tasks/{taskId}`,
      curlPreview: formatCurl('POST', url, previewHeaders, body),
    };
  }

  if (cfg.id === 'happywan_prime') {
    const url = `${baseUrl}/api/v1/services/aigc/video-generation/video-synthesis`;
    headers['X-DashScope-Async'] = 'enable';
    previewHeaders['X-DashScope-Async'] = 'enable';
    const media = plan.references.map((r) => ({
      type:
        r.kind === 'image'
          ? r.role === 'reference'
            ? 'reference_image'
            : r.role
          : r.kind === 'video'
          ? 'reference_video'
          : 'reference_audio',
      url: r.url,
    }));
    const body: Record<string, unknown> = {
      model: plan.modelId,
      input: { ...(plan.prompt ? { prompt: plan.prompt } : {}), ...(media.length ? { media } : {}) },
      parameters: {
        reference_task_type:
          plan.mode === 'video_edit'
            ? 'edit'
            : plan.mode === 'video_extend'
            ? 'extend'
            : plan.mode === 'reference_to_video'
            ? 'reference'
            : 'auto',
        resolution: plan.resolution === '4k' ? '4K' : plan.resolution.toUpperCase(),
        ratio: plan.ratio,
        duration: plan.durationSec,
        audio: plan.audio,
        dynamic_range: plan.resolution === '4k' && plan.dynamicRange === 'hdr' ? 'hdr' : 'sdr',
        output_format: plan.outputFormat,
        watermark: plan.watermark,
        ...(plan.returnLastFrame ? { return_last_frame: true } : {}),
      },
    };
    return {
      method: 'POST',
      url,
      headers,
      previewHeaders,
      body,
      pollUrlTemplate: `${baseUrl}/api/v1/tasks/{taskId}`,
      curlPreview: formatCurl('POST', url, previewHeaders, body),
    };
  }

  if (cfg.id === 'kling_4_5') {
    const slug = plan.modelId || 'kling-4.5-preview';
    if (plan.mode === 'draft_to_final') {
      const url = `${baseUrl}/draft-to-video/${slug}`;
      const body = {
        draft_id: plan.draftId,
        settings: { resolution: '1080p' },
        options: { watermark_info: { enabled: plan.watermark } },
      };
      return {
        method: 'POST',
        url,
        headers,
        previewHeaders,
        body,
        pollUrlTemplate: `${baseUrl}/tasks/{taskId}`,
        curlPreview: formatCurl('POST', url, previewHeaders, body),
      };
    }
    const url =
      plan.mode === 'image_to_video'
        ? `${baseUrl}/image-to-video/${slug}`
        : `${baseUrl}/text-to-video/${slug}`;
    const body: Record<string, unknown> =
      plan.mode === 'image_to_video'
        ? {
            contents: [
              ...(plan.prompt ? [{ type: 'prompt', text: plan.prompt }] : []),
              ...plan.references
                .filter((r) => r.kind === 'image' && r.role !== 'reference')
                .map((r) => ({ type: r.role, url: r.url })),
            ],
            settings: {
              duration: plan.durationSec,
              resolution: plan.resolution,
              aspect_ratio: plan.ratio,
            },
            options: { watermark_info: { enabled: plan.watermark } },
          }
        : {
            prompt: plan.prompt,
            settings: {
              duration: plan.durationSec,
              resolution: plan.resolution,
              aspect_ratio: plan.ratio,
            },
            options: { watermark_info: { enabled: plan.watermark } },
          };
    return {
      method: 'POST',
      url,
      headers,
      previewHeaders,
      body,
      pollUrlTemplate: `${baseUrl}/tasks/{taskId}`,
      curlPreview: formatCurl('POST', url, previewHeaders, body),
    };
  }

  if (cfg.id === 'pixverse_v7') {
    const traceId = uuid();
    headers['Ai-trace-id'] = traceId;
    previewHeaders['Ai-trace-id'] = traceId;
    const quality = plan.resolution === '4k' ? '2k' : plan.resolution;
    const url =
      plan.mode === 'image_to_video'
        ? `${baseUrl}/openapi/v2/video/img/generate`
        : plan.mode === 'reference_to_video'
        ? `${baseUrl}/openapi/v2/video/fusion/generate`
        : `${baseUrl}/openapi/v2/video/text/generate`;
    const body: Record<string, unknown> = {
      model: plan.modelId || 'v7',
      prompt: plan.prompt,
      duration: plan.durationSec,
      quality,
      aspect_ratio: plan.ratio,
      generate_audio_switch: plan.audio,
      ...(typeof plan.seed === 'number' ? { seed: plan.seed } : {}),
    };
    return {
      method: 'POST',
      url,
      headers,
      previewHeaders,
      body,
      pollUrlTemplate: `${baseUrl}/openapi/v2/video/result/{taskId}`,
      curlPreview: formatCurl('POST', url, previewHeaders, body),
    };
  }

  // Custom provider
  const mapping = cfg.customSpec?.mapping;
  const createPath = mapping?.createPath || '/v1/videos';
  const pollTpl = mapping?.pollPathTemplate || '/v1/videos/{taskId}';
  const url = `${baseUrl}${createPath.startsWith('/') ? createPath : `/${createPath}`}`;
  const body: Record<string, unknown> = {};
  setByPath(body, mapping?.bodyModelField || 'model', plan.modelId);
  setByPath(body, mapping?.bodyPromptField || 'prompt', plan.prompt);
  setByPath(body, mapping?.bodyDurationField || 'duration', plan.durationSec);
  setByPath(body, mapping?.bodyResolutionField || 'resolution', plan.resolution);
  setByPath(body, mapping?.bodyRatioField || 'aspect_ratio', plan.ratio);
  if (mapping?.bodyAudioField) setByPath(body, mapping.bodyAudioField, plan.audio);
  return {
    method: 'POST',
    url,
    headers,
    previewHeaders,
    body,
    pollUrlTemplate: `${baseUrl}${pollTpl.startsWith('/') ? pollTpl : `/${pollTpl}`}`,
    curlPreview: formatCurl('POST', url, previewHeaders, body),
  };
}

function getStarterStoryboards(): Storyboard[] {
  return [
    {
      id: 'sb_mobile_showcase',
      name: 'Midnight Coastal Train — 4-Model Showcase',
      description: 'Standalone multi-model storyboard across Seedance 2.6, PixVerse V7, Kling 4.5, and HappyWan Prime.',
      updatedAt: new Date().toISOString(),
      shots: [
        {
          id: 'shot_1',
          title: 'Establishing Drone Approach',
          providerId: 'seedance_2_6',
          mode: 'text_to_video',
          prompt: 'Sweeping aerial drone tracking shot along a misty Pacific cliffside as a vintage sleeper train curves over a stone viaduct at twilight.',
          durationSec: 8,
          resolution: '4k',
          ratio: '21:9',
          audio: true,
          dynamicRange: 'sdr',
        },
        {
          id: 'shot_2',
          title: 'Dining Car Precision Beats',
          providerId: 'pixverse_v7',
          mode: 'text_to_video',
          prompt: '[0.0s] Wide shot inside a glowing timber dining car. [3.5s] Cut to espresso rippling as the train banks. [7.2s] Rack focus to harbor lights through rain.',
          durationSec: 12,
          resolution: '2k',
          ratio: '21:9',
          audio: true,
          dynamicRange: 'sdr',
        },
        {
          id: 'shot_3',
          title: 'Platform Farewell (Draft → 1080p)',
          providerId: 'kling_4_5',
          mode: 'text_to_video',
          prompt: 'Slow-motion eye-level shot on a wet coastal station platform as crimson tail lights glide past in sodium mist.',
          durationSec: 10,
          resolution: '480p',
          ratio: '16:9',
          audio: true,
          dynamicRange: 'sdr',
        },
        {
          id: 'shot_4',
          title: 'Dawn Horizon Finale (4K HDR)',
          providerId: 'happywan_prime',
          mode: 'text_to_video',
          prompt: 'Continuous shot exiting a mountain tunnel into crisp golden sunrise over mirror-flat alpine water, uplifting cello swell.',
          durationSec: 10,
          resolution: '4k',
          ratio: 'UHD',
          audio: true,
          dynamicRange: 'hdr',
        },
      ],
    },
  ];
}

function loadConfigs(): ProviderConfig[] {
  const saved = readLs<ProviderConfig[]>(LS_PROVIDERS, []);
  if (!saved.length) return getDefaultProviderConfigs();
  return saved.filter(
    (p) => !isExcludedModel(p.id) && !isExcludedModel(p.modelId) && !isExcludedModel(p.displayName)
  );
}

function toStatus(cfg: ProviderConfig): ProviderStatus {
  const key = memoryKeys.get(cfg.id);
  return {
    ...cfg,
    keyConfigured: Boolean(key),
    keySource: key ? 'session' : 'none',
    spec: buildSpecFromConfig(cfg),
  };
}

export const localRuntime = {
  async listProviders(): Promise<ProviderStatus[]> {
    return loadConfigs().map(toStatus);
  },

  async updateProvider(id: string, patch: Partial<ProviderConfig>): Promise<ProviderStatus> {
    const list = loadConfigs();
    const cfg = list.find((p) => p.id === id);
    if (!cfg) throw new Error('Provider not found.');
    if (patch.envVarName) {
      const check = validateEnvVarName(patch.envVarName);
      if (!check.valid) throw new Error(check.reason || 'Invalid env var name.');
    }
    if ((patch.modelId && isExcludedModel(patch.modelId)) || (patch.displayName && isExcludedModel(patch.displayName))) {
      throw new Error('LTX 2.5 is explicitly excluded from Open Video Studio.');
    }
    Object.assign(cfg, patch);
    writeLs(LS_PROVIDERS, list);
    return toStatus(cfg);
  },

  async createCustomProvider(payload: Record<string, unknown>): Promise<ProviderStatus> {
    const displayName = String(payload.displayName || '').trim();
    const modelId = String(payload.modelId || '').trim();
    const envVarName = String(payload.envVarName || '').trim();
    const check = validateEnvVarName(envVarName);
    if (!check.valid) throw new Error(check.reason || 'Invalid env var name.');
    if (isExcludedModel(displayName) || isExcludedModel(modelId)) {
      throw new Error('LTX 2.5 is explicitly excluded from Open Video Studio.');
    }
    const list = loadConfigs();
    const cfg: ProviderConfig = {
      id: `custom_${uuid().replace(/-/g, '').slice(0, 10)}` as ProviderId,
      builtIn: false,
      enabled: true,
      displayName,
      vendor: String(payload.vendor || 'Custom BYOK Provider'),
      accentColor: '#a78bfa',
      envVarName,
      modelId,
      baseUrl: String(payload.baseUrl || ''),
      authHeaderName: String(payload.authHeaderName || 'Authorization'),
      authScheme: (payload.authScheme as ProviderConfig['authScheme']) || 'bearer',
      authPrefix: payload.authPrefix ? String(payload.authPrefix) : undefined,
      customSpec: {
        minDurationSec: Number(payload.minDurationSec) || 2,
        maxDurationSec: Number(payload.maxDurationSec) || 30,
        supportedResolutions: (payload.supportedResolutions as NonNullable<ProviderConfig['customSpec']>['supportedResolutions']) || ['720p', '1080p'],
        supportedRatios: (payload.supportedRatios as string[]) || ['16:9', '9:16', '1:1'],
        supportedModes: (payload.supportedModes as NonNullable<ProviderConfig['customSpec']>['supportedModes']) || ['text_to_video', 'image_to_video'],
        supportsNativeAudio: Boolean(payload.supportsNativeAudio ?? true),
        costPerSecUsd: Number(payload.costPerSecUsd) || 0.08,
        mapping: payload.mapping as NonNullable<ProviderConfig['customSpec']>['mapping'],
      },
    };
    list.push(cfg);
    writeLs(LS_PROVIDERS, list);
    return toStatus(cfg);
  },

  async deleteProvider(id: string): Promise<void> {
    const list = loadConfigs().filter((p) => p.builtIn || p.id !== id);
    memoryKeys.delete(id);
    writeLs(LS_PROVIDERS, list);
  },

  async setSessionKey(id: string, apiKey: string): Promise<ProviderStatus> {
    const cfg = loadConfigs().find((p) => p.id === id);
    if (!cfg) throw new Error('Provider not found.');
    memoryKeys.set(id, apiKey.trim());
    return toStatus(cfg);
  },

  async clearSessionKey(id: string): Promise<ProviderStatus> {
    const cfg = loadConfigs().find((p) => p.id === id);
    if (!cfg) throw new Error('Provider not found.');
    memoryKeys.delete(id);
    return toStatus(cfg);
  },

  async getEnvExample(): Promise<string> {
    const list = loadConfigs();
    const lines = [
      '# Open Video Studio — Custom BYOK Env Template (Zero LTX 2.5)',
      'PORT=8787',
      '',
    ];
    for (const p of list) {
      lines.push(`# ${p.displayName} (${p.modelId})`);
      lines.push(`${p.envVarName}=`);
      lines.push('');
    }
    return lines.join('\n');
  },

  async preview(payload: GenerationRequest) {
    const cfg = loadConfigs().find((p) => p.id === payload.providerId);
    if (!cfg) throw new Error('Provider not found.');
    const plan = normalizeGenerationRequest(payload, cfg);
    const built = buildCreateReq(plan, cfg, null);
    return {
      plan,
      request: {
        method: built.method,
        url: built.url,
        headers: built.previewHeaders,
        body: built.body,
        pollUrlTemplate: built.pollUrlTemplate,
        curlPreview: built.curlPreview,
      },
      provider: toStatus(cfg),
    };
  },

  async listJobs(): Promise<VideoJob[]> {
    return readLs<VideoJob[]>(LS_JOBS, []);
  },

  async createJob(payload: GenerationRequest): Promise<VideoJob> {
    const cfg = loadConfigs().find((p) => p.id === payload.providerId);
    if (!cfg) throw new Error('Provider not found.');
    const plan = normalizeGenerationRequest(payload, cfg);
    if (plan.blockingErrors.length > 0) throw new Error(plan.blockingErrors[0].message);

    const previewBuilt = buildCreateReq(plan, cfg, null);
    const now = new Date().toISOString();
    const job: VideoJob = {
      id: `job_${uuid().replace(/-/g, '').slice(0, 12)}`,
      providerId: cfg.id,
      providerName: cfg.displayName,
      modelId: cfg.modelId,
      mode: plan.mode,
      executionMode: payload.executionMode,
      status: 'queued',
      progress: 12,
      prompt: plan.prompt,
      durationSec: plan.durationSec,
      resolution: plan.resolution,
      ratio: plan.ratio,
      audio: plan.audio,
      dynamicRange: plan.dynamicRange,
      outputFormat: plan.outputFormat,
      watermark: plan.watermark,
      references: plan.references,
      warnings: plan.warnings,
      estimatedCostUsd: plan.estimatedCost.totalUsd,
      promotedFromJobId: payload.draftSourceJobId,
      createdAt: now,
      updatedAt: now,
      requestPreview: {
        url: previewBuilt.url,
        method: previewBuilt.method,
        headers: previewBuilt.previewHeaders,
        body: previewBuilt.body,
      },
    };

    if (payload.executionMode === 'demo') {
      job.status = 'succeeded';
      job.progress = 100;
      job.remoteTaskId = `demo_${uuid().replace(/-/g, '').slice(0, 10)}`;
      job.remoteStatus = 'simulated_succeeded';
      job.completedAt = now;
      if (cfg.id === 'kling_4_5' && plan.resolution === '480p' && plan.mode !== 'draft_to_final') {
        job.draftOutputId = `draft_${uuid().replace(/-/g, '').slice(0, 12)}`;
        job.draftExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      }
    } else {
      const key = memoryKeys.get(cfg.id);
      if (!key) {
        throw new Error(`Load a session key for ${cfg.displayName} (${cfg.envVarName}) in Key Vault, or switch to Simulated Demo mode.`);
      }
      const liveBuilt = buildCreateReq(plan, cfg, key);
      const res = await fetch(liveBuilt.url, {
        method: liveBuilt.method,
        headers: liveBuilt.headers,
        body: liveBuilt.body ? JSON.stringify(liveBuilt.body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      const taskId =
        getByPath(data, 'id') ??
        getByPath(data, 'output.task_id') ??
        getByPath(data, 'data.id') ??
        getByPath(data, 'Resp.video_id');
      if (!res.ok || !taskId) {
        job.status = 'failed';
        job.progress = 0;
        job.errorMessage = String(
          getByPath(data, 'error.message') ??
            getByPath(data, 'message') ??
            getByPath(data, 'ErrMsg') ??
            `HTTP ${res.status}`
        );
      } else {
        job.status = 'processing';
        job.progress = 20;
        job.remoteTaskId = String(taskId);
        job.remoteStatus = 'submitted';
      }
    }

    const jobs = readLs<VideoJob[]>(LS_JOBS, []);
    jobs.unshift(job);
    writeLs(LS_JOBS, jobs.slice(0, 150));
    return job;
  },

  async refreshJob(id: string): Promise<VideoJob> {
    const jobs = readLs<VideoJob[]>(LS_JOBS, []);
    const job = jobs.find((j) => j.id === id);
    if (!job) throw new Error('Job not found.');
    if (job.executionMode !== 'live' || !job.remoteTaskId) return job;
    const cfg = loadConfigs().find((p) => p.id === job.providerId);
    const key = cfg ? memoryKeys.get(cfg.id) : undefined;
    if (!cfg || !key) return job;
    const baseUrl = resolveBaseUrl(cfg);
    const { headers } = buildAuth(cfg, key);
    let url = '';
    if (cfg.id === 'seedance_2_6') url = `${baseUrl}/api/v3/contents/generations/tasks/${job.remoteTaskId}`;
    else if (cfg.id === 'happywan_prime') url = `${baseUrl}/api/v1/tasks/${job.remoteTaskId}`;
    else if (cfg.id === 'kling_4_5') url = `${baseUrl}/tasks/${job.remoteTaskId}`;
    else if (cfg.id === 'pixverse_v7') {
      url = `${baseUrl}/openapi/v2/video/result/${job.remoteTaskId}`;
      headers['Ai-trace-id'] = uuid();
    } else {
      const tpl = cfg.customSpec?.mapping.pollPathTemplate || '/v1/videos/{taskId}';
      url = `${baseUrl}${tpl.replace('{taskId}', encodeURIComponent(job.remoteTaskId))}`;
    }

    const res = await fetch(url, { method: 'GET', headers });
    const data = await res.json().catch(() => ({}));
    const rawStatus = String(
      getByPath(data, 'status') ??
        getByPath(data, 'output.task_status') ??
        getByPath(data, 'data.status') ??
        getByPath(data, 'data[0].status') ??
        getByPath(data, 'Resp.status') ??
        ''
    ).toLowerCase();
    const videoUrl =
      getByPath(data, 'content.video_url') ??
      getByPath(data, 'output.video_url') ??
      getByPath(data, 'data[0].outputs[0].url') ??
      getByPath(data, 'Resp.url') ??
      getByPath(data, 'video_url');

    if (['succeeded', 'completed', 'success', '1'].includes(rawStatus)) {
      job.status = 'succeeded';
      job.progress = 100;
      if (typeof videoUrl === 'string') job.videoUrl = videoUrl;
      job.completedAt = new Date().toISOString();
    } else if (['failed', 'error', 'canceled', 'cancelled', '7', '8'].includes(rawStatus)) {
      job.status = 'failed';
      job.progress = 0;
      job.errorMessage = `Upstream status: ${rawStatus}`;
    } else {
      job.status = 'processing';
      job.progress = 55;
      job.remoteStatus = rawStatus || 'processing';
    }
    job.updatedAt = new Date().toISOString();
    writeLs(LS_JOBS, jobs);
    return job;
  },

  async promoteKlingDraft(id: string): Promise<VideoJob> {
    const jobs = readLs<VideoJob[]>(LS_JOBS, []);
    const src = jobs.find((j) => j.id === id);
    if (!src || !src.draftOutputId) throw new Error('Draft job not found.');
    return localRuntime.createJob({
      providerId: 'kling_4_5',
      mode: 'draft_to_final',
      prompt: src.prompt,
      durationSec: src.durationSec,
      resolution: '1080p',
      ratio: src.ratio,
      audio: true,
      dynamicRange: 'sdr',
      outputFormat: 'mp4',
      returnLastFrame: false,
      watermark: src.watermark,
      draftId: src.draftOutputId,
      draftSourceJobId: src.id,
      references: [],
      executionMode: src.executionMode,
    });
  },

  async deleteJob(id: string): Promise<void> {
    writeLs(
      LS_JOBS,
      readLs<VideoJob[]>(LS_JOBS, []).filter((j) => j.id !== id)
    );
  },

  async listStoryboards(): Promise<Storyboard[]> {
    const list = readLs<Storyboard[]>(LS_STORYBOARDS, []);
    return list.length ? list : getStarterStoryboards();
  },

  async createStoryboard(payload: Pick<Storyboard, 'name' | 'description' | 'shots'>): Promise<Storyboard> {
    const list = await localRuntime.listStoryboards();
    const board: Storyboard = {
      id: `sb_${uuid().replace(/-/g, '').slice(0, 10)}`,
      ...payload,
      updatedAt: new Date().toISOString(),
    };
    list.unshift(board);
    writeLs(LS_STORYBOARDS, list);
    return board;
  },

  async updateStoryboard(id: string, payload: Pick<Storyboard, 'name' | 'description' | 'shots'>): Promise<Storyboard> {
    const list = await localRuntime.listStoryboards();
    const board = list.find((s) => s.id === id);
    if (!board) throw new Error('Storyboard not found.');
    Object.assign(board, payload, { updatedAt: new Date().toISOString() });
    writeLs(LS_STORYBOARDS, list);
    return board;
  },

  async deleteStoryboard(id: string): Promise<void> {
    const list = (await localRuntime.listStoryboards()).filter((s) => s.id !== id);
    writeLs(LS_STORYBOARDS, list);
  },
};
