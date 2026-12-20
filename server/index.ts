import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { z } from 'zod';
import { buildSpecFromConfig, isExcludedModel } from '../shared/models.js';
import { normalizeGenerationRequest, validateEnvVarName } from '../shared/validation.js';
import type {
  GenerationRequest,
  ProviderConfig,
  ProviderId,
  ProviderStatus,
  Storyboard,
  VideoJob,
} from '../shared/types.js';
import { getAdapterForProvider } from './adapters/registry.js';
import {
  generateEnvExample,
  loadLocalEnvFiles,
  resolveProviderApiKey,
} from './env.js';
import { clearSessionKey, setSessionKey } from './sessionKeys.js';
import {
  loadJobs,
  loadProviderConfigs,
  loadStoryboards,
  saveJobs,
  saveProviderConfigs,
  saveStoryboards,
} from './store.js';
import {
  formatErrorSnippet,
  newUuid,
  safeJsonParse,
  validateUpstreamBaseUrl,
} from './utils.js';

loadLocalEnvFiles();

const app = express();
app.use(express.json({ limit: '2mb' }));

// Optional CORS header support when self-hosting for a browser client or Android APK
app.use((req, res, next) => {
  if (process.env.OVS_ALLOW_CORS === 'true' || req.headers.origin?.startsWith('capacitor://')) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

// Reject cross-origin mutations cleanly? Keep CORS minimal for same-origin Vite proxy.
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';

let providers: ProviderConfig[] = loadProviderConfigs();
let jobs: VideoJob[] = loadJobs();
let storyboards: Storyboard[] = loadStoryboards();

function toProviderStatus(cfg: ProviderConfig): ProviderStatus {
  const keyInfo = resolveProviderApiKey(cfg);
  return {
    ...cfg,
    keyConfigured: Boolean(keyInfo.value),
    keySource: keyInfo.source,
    spec: buildSpecFromConfig(cfg),
  };
}

function findProvider(id: string): ProviderConfig | undefined {
  return providers.find((p) => p.id === id);
}

const mediaRefSchema = z.object({
  id: z.string(),
  kind: z.enum(['image', 'video', 'audio']),
  role: z.enum(['first_frame', 'last_frame', 'reference']),
  url: z.string().max(4000),
  durationSec: z.number().min(0).max(600).optional(),
  label: z.string().max(120).optional(),
});

const generationRequestSchema = z.object({
  providerId: z.string().min(1),
  mode: z.enum([
    'text_to_video',
    'image_to_video',
    'reference_to_video',
    'video_edit',
    'video_extend',
    'draft_to_final',
  ]),
  prompt: z.string().max(60000).default(''),
  durationSec: z.number().int().min(-1).max(120),
  resolution: z.enum(['480p', '720p', '1080p', '2k', '4k']),
  ratio: z.string().min(1).max(20),
  audio: z.boolean().default(true),
  dynamicRange: z.enum(['sdr', 'hdr']).default('sdr'),
  outputFormat: z.enum(['mp4', 'mov']).default('mp4'),
  returnLastFrame: z.boolean().default(false),
  watermark: z.boolean().default(false),
  seed: z.number().int().optional(),
  draftId: z.string().max(200).optional(),
  draftSourceJobId: z.string().max(200).optional(),
  references: z.array(mediaRefSchema).max(70).default([]),
  executionMode: z.enum(['live', 'demo']).default('demo'),
  notes: z.string().max(1000).optional(),
});

const updateProviderSchema = z.object({
  enabled: z.boolean().optional(),
  displayName: z.string().min(1).max(80).optional(),
  envVarName: z.string().min(2).max(64).optional(),
  modelId: z.string().min(1).max(140).optional(),
  baseUrl: z.string().min(4).max(300).optional(),
  region: z.string().max(64).optional(),
  workspaceId: z.string().max(120).optional(),
  authHeaderName: z.string().min(1).max(64).optional(),
  authScheme: z.enum(['bearer', 'raw', 'custom_prefix']).optional(),
  authPrefix: z.string().max(32).optional(),
});

const createCustomProviderSchema = z.object({
  displayName: z.string().min(2).max(80),
  vendor: z.string().max(80).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  envVarName: z.string().min(2).max(64),
  modelId: z.string().min(1).max(140),
  baseUrl: z.string().min(4).max(300),
  authHeaderName: z.string().min(1).max(64).default('Authorization'),
  authScheme: z.enum(['bearer', 'raw', 'custom_prefix']).default('bearer'),
  authPrefix: z.string().max(32).optional(),
  minDurationSec: z.number().int().min(1).max(60).default(2),
  maxDurationSec: z.number().int().min(2).max(120).default(30),
  supportedResolutions: z
    .array(z.enum(['480p', '720p', '1080p', '2k', '4k']))
    .min(1)
    .default(['720p', '1080p']),
  supportedRatios: z.array(z.string().min(1).max(16)).min(1).default(['16:9', '9:16', '1:1']),
  supportedModes: z
    .array(
      z.enum([
        'text_to_video',
        'image_to_video',
        'reference_to_video',
        'video_edit',
        'video_extend',
      ])
    )
    .min(1)
    .default(['text_to_video', 'image_to_video']),
  supportsNativeAudio: z.boolean().default(true),
  costPerSecUsd: z.number().min(0).max(20).default(0.08),
  mapping: z.object({
    createPath: z.string().min(1).max(200).default('/v1/videos'),
    pollPathTemplate: z.string().min(1).max(200).default('/v1/videos/{taskId}'),
    bodyPromptField: z.string().min(1).max(80).default('prompt'),
    bodyModelField: z.string().min(1).max(80).default('model'),
    bodyDurationField: z.string().min(1).max(80).default('duration'),
    bodyResolutionField: z.string().min(1).max(80).default('resolution'),
    bodyRatioField: z.string().min(1).max(80).default('aspect_ratio'),
    bodyAudioField: z.string().max(80).optional(),
    bodyExtraJson: z.string().max(2000).optional(),
    responseTaskIdPath: z.string().min(1).max(100).default('id'),
    responseStatusPath: z.string().min(1).max(100).default('status'),
    responseVideoUrlPath: z.string().min(1).max(100).default('video_url'),
    responseErrorPath: z.string().max(100).optional(),
    successStatuses: z.array(z.string().min(1)).min(1).default(['succeeded', 'completed', 'success']),
    failedStatuses: z.array(z.string().min(1)).min(1).default(['failed', 'error', 'canceled']),
  }),
});

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 25000
): Promise<{ status: number; data: unknown; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const rawText = await res.text();
    const data = safeJsonParse(rawText) ?? { raw: rawText.slice(0, 1000) };
    return { status: res.status, data, rawText };
  } finally {
    clearTimeout(timer);
  }
}

async function pollLiveJob(job: VideoJob): Promise<VideoJob> {
  if (job.executionMode !== 'live' || !job.remoteTaskId) return job;
  if (job.status === 'succeeded' || job.status === 'failed') return job;

  const cfg = findProvider(job.providerId);
  if (!cfg) {
    job.status = 'failed';
    job.errorMessage = 'Provider config no longer exists.';
    job.updatedAt = new Date().toISOString();
    return job;
  }

  const keyInfo = resolveProviderApiKey(cfg);
  if (!keyInfo.value) {
    job.errorMessage = `Missing API key in env var "${cfg.envVarName}" (or session key) to poll task ${job.remoteTaskId}.`;
    job.updatedAt = new Date().toISOString();
    return job;
  }

  const adapter = getAdapterForProvider(cfg);
  const pollReq = adapter.buildPollRequest(job.remoteTaskId, cfg, keyInfo.value);

  try {
    const resp = await fetchJsonWithTimeout(pollReq.url, {
      method: 'GET',
      headers: pollReq.headers,
    });
    const parsed = adapter.parsePollResponse(resp.data, resp.status);
    job.status = parsed.status;
    job.remoteStatus = parsed.remoteStatus;
    job.progress = parsed.progress;
    if (parsed.videoUrl) job.videoUrl = parsed.videoUrl;
    if (parsed.lastFrameUrl) job.lastFrameUrl = parsed.lastFrameUrl;
    if (parsed.draftOutputId) job.draftOutputId = parsed.draftOutputId;
    if (parsed.draftExpiresAt) job.draftExpiresAt = parsed.draftExpiresAt;
    if (parsed.errorMessage) job.errorMessage = parsed.errorMessage;
    if (parsed.status === 'succeeded') {
      job.completedAt = new Date().toISOString();
      job.errorMessage = undefined;
      if (job.providerId === 'kling_4_5' && job.resolution === '480p' && !job.draftExpiresAt) {
        const exp = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
        job.draftExpiresAt = exp.toISOString();
      }
    }
    job.updatedAt = new Date().toISOString();
  } catch (err) {
    job.errorMessage = `Poll error: ${formatErrorSnippet(err)}`;
    job.updatedAt = new Date().toISOString();
  }

  return job;
}

// ---------- Routes ----------

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    name: 'Open-Generative-Video-Models',
    version: '1.0.0',
    excludedModels: ['LTX 2.5'],
    providerCount: providers.length,
    jobCount: jobs.length,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/providers', (_req, res) => {
  res.json({ providers: providers.map(toProviderStatus) });
});

app.put('/api/providers/:id', (req, res) => {
  const cfg = findProvider(req.params.id);
  if (!cfg) {
    res.status(404).json({ error: 'Provider not found.' });
    return;
  }

  const parsed = updateProviderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid provider settings.', details: parsed.error.flatten() });
    return;
  }

  const input = parsed.data;
  if (input.envVarName) {
    const check = validateEnvVarName(input.envVarName);
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }
  }
  if (input.modelId && isExcludedModel(input.modelId)) {
    res.status(400).json({ error: 'LTX 2.5 is explicitly excluded from this studio.' });
    return;
  }
  if (input.displayName && isExcludedModel(input.displayName)) {
    res.status(400).json({ error: 'LTX 2.5 is explicitly excluded from this studio.' });
    return;
  }
  if (input.baseUrl) {
    const urlCheck = validateUpstreamBaseUrl(input.baseUrl);
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }
  }

  Object.assign(cfg, {
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.displayName !== undefined ? { displayName: input.displayName.trim() } : {}),
    ...(input.envVarName !== undefined ? { envVarName: input.envVarName.trim() } : {}),
    ...(input.modelId !== undefined ? { modelId: input.modelId.trim() } : {}),
    ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl.trim() } : {}),
    ...(input.region !== undefined ? { region: input.region.trim() } : {}),
    ...(input.workspaceId !== undefined ? { workspaceId: input.workspaceId.trim() } : {}),
    ...(input.authHeaderName !== undefined ? { authHeaderName: input.authHeaderName.trim() } : {}),
    ...(input.authScheme !== undefined ? { authScheme: input.authScheme } : {}),
    ...(input.authPrefix !== undefined ? { authPrefix: input.authPrefix.trim() } : {}),
  });

  saveProviderConfigs(providers);
  res.json({ provider: toProviderStatus(cfg) });
});

app.post('/api/providers/custom', (req, res) => {
  const parsed = createCustomProviderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid custom provider config.', details: parsed.error.flatten() });
    return;
  }

  const input = parsed.data;
  const envCheck = validateEnvVarName(input.envVarName);
  if (!envCheck.valid) {
    res.status(400).json({ error: envCheck.reason });
    return;
  }
  const urlCheck = validateUpstreamBaseUrl(input.baseUrl);
  if (!urlCheck.valid) {
    res.status(400).json({ error: urlCheck.reason });
    return;
  }
  if (isExcludedModel(input.displayName) || isExcludedModel(input.modelId)) {
    res.status(400).json({ error: 'LTX 2.5 is explicitly excluded from this studio.' });
    return;
  }

  const id = `custom_${newUuid().replace(/-/g, '').slice(0, 10)}` as ProviderId;
  const newCfg: ProviderConfig = {
    id,
    builtIn: false,
    enabled: true,
    displayName: input.displayName.trim(),
    vendor: input.vendor?.trim() || 'Custom BYOK Provider',
    accentColor: input.accentColor || '#a78bfa',
    envVarName: input.envVarName.trim(),
    modelId: input.modelId.trim(),
    baseUrl: input.baseUrl.trim(),
    authHeaderName: input.authHeaderName.trim(),
    authScheme: input.authScheme,
    authPrefix: input.authPrefix?.trim(),
    customSpec: {
      minDurationSec: input.minDurationSec,
      maxDurationSec: input.maxDurationSec,
      supportedResolutions: input.supportedResolutions,
      supportedRatios: input.supportedRatios,
      supportedModes: input.supportedModes,
      supportsNativeAudio: input.supportsNativeAudio,
      costPerSecUsd: input.costPerSecUsd,
      mapping: input.mapping,
    },
  };

  providers.push(newCfg);
  saveProviderConfigs(providers);
  res.status(201).json({ provider: toProviderStatus(newCfg) });
});

app.delete('/api/providers/:id', (req, res) => {
  const idx = providers.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Provider not found.' });
    return;
  }
  if (providers[idx].builtIn) {
    res.status(400).json({ error: 'Built-in flagship providers cannot be deleted (disable instead).' });
    return;
  }
  clearSessionKey(providers[idx].id);
  providers.splice(idx, 1);
  saveProviderConfigs(providers);
  res.json({ ok: true });
});

app.post('/api/providers/:id/session-key', (req, res) => {
  const cfg = findProvider(req.params.id);
  if (!cfg) {
    res.status(404).json({ error: 'Provider not found.' });
    return;
  }
  const schema = z.object({ apiKey: z.string().min(1).max(2048) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a non-empty apiKey string.' });
    return;
  }
  // Strictly memory-only; never logged, persisted, or echoed back.
  setSessionKey(cfg.id, parsed.data.apiKey);
  res.json({ provider: toProviderStatus(cfg) });
});

app.delete('/api/providers/:id/session-key', (req, res) => {
  const cfg = findProvider(req.params.id);
  if (!cfg) {
    res.status(404).json({ error: 'Provider not found.' });
    return;
  }
  clearSessionKey(cfg.id);
  res.json({ provider: toProviderStatus(cfg) });
});

app.get('/api/env-example', (_req, res) => {
  res.json({ content: generateEnvExample(providers) });
});

app.post('/api/preview', (req, res) => {
  const parsed = generationRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid generation request.', details: parsed.error.flatten() });
    return;
  }

  const cfg = findProvider(parsed.data.providerId);
  if (!cfg) {
    res.status(404).json({ error: 'Selected provider not found.' });
    return;
  }

  const plan = normalizeGenerationRequest(parsed.data as GenerationRequest, cfg);
  const adapter = getAdapterForProvider(cfg);
  // Preview ALWAYS passes null secret so preview headers only reference ${USER_ENV_VAR}
  const built = adapter.buildCreateRequest(plan, cfg, null);

  res.json({
    plan,
    request: {
      method: built.method,
      url: built.url,
      headers: built.previewHeaders,
      body: built.body,
      pollUrlTemplate: built.pollUrlTemplate,
      curlPreview: built.curlPreview,
    },
    provider: toProviderStatus(cfg),
  });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ jobs });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  res.json({ job });
});

app.post('/api/jobs', async (req, res) => {
  const parsed = generationRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid generation request.', details: parsed.error.flatten() });
    return;
  }

  const cfg = findProvider(parsed.data.providerId);
  if (!cfg) {
    res.status(404).json({ error: 'Provider not found.' });
    return;
  }

  const genReq = parsed.data as GenerationRequest;
  const plan = normalizeGenerationRequest(genReq, cfg);

  if (plan.blockingErrors.length > 0) {
    res.status(400).json({
      error: plan.blockingErrors[0].message,
      blockingErrors: plan.blockingErrors,
      warnings: plan.warnings,
    });
    return;
  }

  const adapter = getAdapterForProvider(cfg);
  const previewBuilt = adapter.buildCreateRequest(plan, cfg, null);
  const now = new Date().toISOString();

  const job: VideoJob = {
    id: `job_${newUuid().replace(/-/g, '').slice(0, 12)}`,
    providerId: cfg.id,
    providerName: cfg.displayName,
    modelId: cfg.modelId,
    mode: plan.mode,
    executionMode: genReq.executionMode,
    status: 'queued',
    progress: 10,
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
    promotedFromJobId: genReq.draftSourceJobId,
    createdAt: now,
    updatedAt: now,
    requestPreview: {
      url: previewBuilt.url,
      method: previewBuilt.method,
      headers: previewBuilt.previewHeaders,
      body: previewBuilt.body,
    },
  };

  if (genReq.executionMode === 'live') {
    const keyInfo = resolveProviderApiKey(cfg);
    if (!keyInfo.value) {
      res.status(400).json({
        error: `No API key configured for ${cfg.displayName}. Set environment variable "${cfg.envVarName}" (or add a session-only key in Key Vault), or switch to Simulated Demo mode.`,
      });
      return;
    }

    if (cfg.baseUrl.includes('{WorkspaceId}') && (!cfg.workspaceId || !cfg.workspaceId.trim())) {
      res.status(400).json({
        error: `${cfg.displayName} requires your Alibaba Cloud Model Studio Workspace ID in Key Vault.`,
      });
      return;
    }

    const liveBuilt = adapter.buildCreateRequest(plan, cfg, keyInfo.value);
    try {
      const resp = await fetchJsonWithTimeout(liveBuilt.url, {
        method: liveBuilt.method,
        headers: liveBuilt.headers,
        body: liveBuilt.body ? JSON.stringify(liveBuilt.body) : undefined,
      });

      const created = adapter.parseCreateResponse(resp.data, resp.status);
      if (created.errorMessage || !created.remoteTaskId) {
        job.status = 'failed';
        job.errorMessage = created.errorMessage || 'Upstream provider did not return a task ID.';
        job.progress = 0;
      } else {
        job.status = 'processing';
        job.remoteTaskId = created.remoteTaskId;
        job.remoteStatus = created.remoteStatus;
        job.progress = 20;
      }
    } catch (err) {
      job.status = 'failed';
      job.progress = 0;
      job.errorMessage = `Network error reaching ${cfg.displayName}: ${formatErrorSnippet(err)}`;
    }
  } else {
    // Explicit SIMULATED DEMO mode: transitions cleanly in-process for instant end-to-end testing
    job.status = 'succeeded';
    job.progress = 100;
    job.remoteTaskId = `demo_${newUuid().replace(/-/g, '').slice(0, 10)}`;
    job.remoteStatus = 'simulated_succeeded';
    job.completedAt = now;
    if (cfg.id === 'kling_4_5' && plan.resolution === '480p' && plan.mode !== 'draft_to_final') {
      job.draftOutputId = `draft_${newUuid().replace(/-/g, '').slice(0, 12)}`;
      job.draftExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    }
  }

  jobs.unshift(job);
  saveJobs(jobs);
  res.status(job.status === 'failed' ? 502 : 201).json({ job });
});

app.post('/api/jobs/:id/refresh', async (req, res) => {
  const job = jobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  await pollLiveJob(job);
  saveJobs(jobs);
  res.json({ job });
});

app.post('/api/jobs/:id/promote', async (req, res) => {
  const sourceJob = jobs.find((j) => j.id === req.params.id);
  if (!sourceJob) {
    res.status(404).json({ error: 'Draft job not found.' });
    return;
  }
  if (sourceJob.providerId !== 'kling_4_5') {
    res.status(400).json({ error: 'Draft → 1080p Final Cut promotion is a Kling 4.5 Preview workflow.' });
    return;
  }
  if (sourceJob.resolution !== '480p' || !sourceJob.draftOutputId) {
    res.status(400).json({ error: 'This job is not a completed 480p Kling draft with a draft_id.' });
    return;
  }

  const cfg = findProvider('kling_4_5');
  if (!cfg) {
    res.status(404).json({ error: 'Kling 4.5 provider config not found.' });
    return;
  }

  const promoteReq: GenerationRequest = {
    providerId: 'kling_4_5',
    mode: 'draft_to_final',
    prompt: sourceJob.prompt,
    durationSec: sourceJob.durationSec,
    resolution: '1080p',
    ratio: sourceJob.ratio,
    audio: true,
    dynamicRange: 'sdr',
    outputFormat: 'mp4',
    returnLastFrame: false,
    watermark: sourceJob.watermark,
    draftId: sourceJob.draftOutputId,
    draftSourceJobId: sourceJob.id,
    references: [],
    executionMode: sourceJob.executionMode,
  };

  const plan = normalizeGenerationRequest(promoteReq, cfg);
  const adapter = getAdapterForProvider(cfg);
  const previewBuilt = adapter.buildCreateRequest(plan, cfg, null);
  const now = new Date().toISOString();

  const finalJob: VideoJob = {
    id: `job_${newUuid().replace(/-/g, '').slice(0, 12)}`,
    providerId: 'kling_4_5',
    providerName: cfg.displayName,
    modelId: cfg.modelId,
    mode: 'draft_to_final',
    executionMode: sourceJob.executionMode,
    status: 'queued',
    progress: 12,
    prompt: sourceJob.prompt,
    durationSec: sourceJob.durationSec,
    resolution: '1080p',
    ratio: sourceJob.ratio,
    audio: true,
    dynamicRange: 'sdr',
    outputFormat: 'mp4',
    watermark: sourceJob.watermark,
    references: [],
    warnings: plan.warnings,
    estimatedCostUsd: plan.estimatedCost.totalUsd,
    promotedFromJobId: sourceJob.id,
    createdAt: now,
    updatedAt: now,
    requestPreview: {
      url: previewBuilt.url,
      method: previewBuilt.method,
      headers: previewBuilt.previewHeaders,
      body: previewBuilt.body,
    },
  };

  if (sourceJob.executionMode === 'live') {
    const keyInfo = resolveProviderApiKey(cfg);
    if (!keyInfo.value) {
      res.status(400).json({
        error: `Set "${cfg.envVarName}" (or session key) before promoting a live Kling 4.5 draft.`,
      });
      return;
    }
    const liveBuilt = adapter.buildCreateRequest(plan, cfg, keyInfo.value);
    try {
      const resp = await fetchJsonWithTimeout(liveBuilt.url, {
        method: liveBuilt.method,
        headers: liveBuilt.headers,
        body: liveBuilt.body ? JSON.stringify(liveBuilt.body) : undefined,
      });
      const created = adapter.parseCreateResponse(resp.data, resp.status);
      if (created.errorMessage || !created.remoteTaskId) {
        finalJob.status = 'failed';
        finalJob.progress = 0;
        finalJob.errorMessage = created.errorMessage || 'Kling promotion failed.';
      } else {
        finalJob.status = 'processing';
        finalJob.progress = 24;
        finalJob.remoteTaskId = created.remoteTaskId;
        finalJob.remoteStatus = created.remoteStatus;
      }
    } catch (err) {
      finalJob.status = 'failed';
      finalJob.progress = 0;
      finalJob.errorMessage = formatErrorSnippet(err);
    }
  } else {
    finalJob.status = 'succeeded';
    finalJob.progress = 100;
    finalJob.remoteTaskId = `demo_final_${newUuid().replace(/-/g, '').slice(0, 8)}`;
    finalJob.remoteStatus = 'simulated_promoted_1080p';
    finalJob.completedAt = now;
  }

  jobs.unshift(finalJob);
  saveJobs(jobs);
  res.status(finalJob.status === 'failed' ? 502 : 201).json({ job: finalJob });
});

app.delete('/api/jobs/:id', (req, res) => {
  const idx = jobs.findIndex((j) => j.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  jobs.splice(idx, 1);
  saveJobs(jobs);
  res.json({ ok: true });
});

// Storyboards
const shotSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(120),
  providerId: z.string().min(1),
  mode: z.enum([
    'text_to_video',
    'image_to_video',
    'reference_to_video',
    'video_edit',
    'video_extend',
    'draft_to_final',
  ]),
  prompt: z.string().max(60000),
  durationSec: z.number().int().min(-1).max(60),
  resolution: z.enum(['480p', '720p', '1080p', '2k', '4k']),
  ratio: z.string().min(1).max(20),
  audio: z.boolean(),
  dynamicRange: z.enum(['sdr', 'hdr']),
  cameraMove: z.string().max(120).optional(),
  lastQueuedJobId: z.string().optional(),
});

const storyboardSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(600).default(''),
  shots: z.array(shotSchema).max(40),
});

app.get('/api/storyboards', (_req, res) => {
  res.json({ storyboards });
});

app.post('/api/storyboards', (req, res) => {
  const parsed = storyboardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid storyboard payload.' });
    return;
  }
  const board: Storyboard = {
    id: `sb_${newUuid().replace(/-/g, '').slice(0, 10)}`,
    name: parsed.data.name,
    description: parsed.data.description,
    shots: parsed.data.shots as Storyboard['shots'],
    updatedAt: new Date().toISOString(),
  };
  storyboards.unshift(board);
  saveStoryboards(storyboards);
  res.status(201).json({ storyboard: board });
});

app.put('/api/storyboards/:id', (req, res) => {
  const board = storyboards.find((s) => s.id === req.params.id);
  if (!board) {
    res.status(404).json({ error: 'Storyboard not found.' });
    return;
  }
  const parsed = storyboardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid storyboard payload.' });
    return;
  }
  board.name = parsed.data.name;
  board.description = parsed.data.description;
  board.shots = parsed.data.shots as Storyboard['shots'];
  board.updatedAt = new Date().toISOString();
  saveStoryboards(storyboards);
  res.json({ storyboard: board });
});

app.delete('/api/storyboards/:id', (req, res) => {
  const idx = storyboards.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Storyboard not found.' });
    return;
  }
  storyboards.splice(idx, 1);
  saveStoryboards(storyboards);
  res.json({ ok: true });
});

// Serve static production build when present
const staticDir = process.env.OVS_STATIC_DIR?.trim() || path.join(process.cwd(), 'dist');
if (fs.existsSync(staticDir)) {
  app.use(express.static(staticDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(staticDir, 'index.html'));
  });
}

export interface StartedServer {
  app: express.Express;
  server: http.Server;
  host: string;
  port: number;
  url: string;
}

export function startServer(options?: {
  host?: string;
  port?: number;
  dataDir?: string;
  staticDir?: string;
  envDirs?: string[];
}): Promise<StartedServer> {
  if (options?.dataDir) {
    process.env.OVS_DATA_DIR = options.dataDir;
    providers = loadProviderConfigs();
    jobs = loadJobs();
    storyboards = loadStoryboards();
  }
  if (options?.envDirs) {
    for (const dir of options.envDirs) {
      loadLocalEnvFiles(dir);
    }
  }
  if (options?.staticDir && fs.existsSync(options.staticDir) && options.staticDir !== staticDir) {
    app.use(express.static(options.staticDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(options.staticDir!, 'index.html'));
    });
  }

  const listenHost = options?.host ?? HOST;
  const listenPort = options?.port ?? PORT;

  return new Promise((resolve, reject) => {
    const server = app.listen(listenPort, listenHost, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;
      const url = `http://${listenHost === '0.0.0.0' ? '127.0.0.1' : listenHost}:${actualPort}`;
      console.log(
        `[Open-Generative-Video-Models] API ready at http://${listenHost}:${actualPort} (zero LTX 2.5)`
      );
      resolve({ app, server, host: listenHost, port: actualPort, url });
    });
    server.on('error', reject);
  });
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('[Open-Generative-Video-Models] Failed to start server:', err);
    process.exit(1);
  });
}
