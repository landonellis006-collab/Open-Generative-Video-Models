import type {
  GenerationRequest,
  NormalizedGenerationPlan,
  ProviderStatus,
  Storyboard,
  VideoJob,
} from '../../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface PreviewResponse {
  plan: NormalizedGenerationPlan;
  request: {
    method: 'POST' | 'GET';
    url: string;
    headers: Record<string, string>;
    body?: Record<string, unknown>;
    pollUrlTemplate: string;
    curlPreview: string;
  };
  provider: ProviderStatus;
}

export const api = {
  async listProviders(): Promise<ProviderStatus[]> {
    const res = await requestJson<{ providers: ProviderStatus[] }>('/api/providers');
    return res.providers;
  },

  async updateProvider(
    id: string,
    patch: Partial<{
      enabled: boolean;
      displayName: string;
      envVarName: string;
      modelId: string;
      baseUrl: string;
      region: string;
      workspaceId: string;
      authHeaderName: string;
      authScheme: 'bearer' | 'raw' | 'custom_prefix';
      authPrefix: string;
    }>
  ): Promise<ProviderStatus> {
    const res = await requestJson<{ provider: ProviderStatus }>(
      `/api/providers/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(patch),
      }
    );
    return res.provider;
  },

  async createCustomProvider(payload: Record<string, unknown>): Promise<ProviderStatus> {
    const res = await requestJson<{ provider: ProviderStatus }>('/api/providers/custom', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.provider;
  },

  async deleteProvider(id: string): Promise<void> {
    await requestJson<{ ok: boolean }>(`/api/providers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async setSessionKey(id: string, apiKey: string): Promise<ProviderStatus> {
    const res = await requestJson<{ provider: ProviderStatus }>(
      `/api/providers/${encodeURIComponent(id)}/session-key`,
      {
        method: 'POST',
        body: JSON.stringify({ apiKey }),
      }
    );
    return res.provider;
  },

  async clearSessionKey(id: string): Promise<ProviderStatus> {
    const res = await requestJson<{ provider: ProviderStatus }>(
      `/api/providers/${encodeURIComponent(id)}/session-key`,
      {
        method: 'DELETE',
      }
    );
    return res.provider;
  },

  async getEnvExample(): Promise<string> {
    const res = await requestJson<{ content: string }>('/api/env-example');
    return res.content;
  },

  async preview(payload: GenerationRequest): Promise<PreviewResponse> {
    return requestJson<PreviewResponse>('/api/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async listJobs(): Promise<VideoJob[]> {
    const res = await requestJson<{ jobs: VideoJob[] }>('/api/jobs');
    return res.jobs;
  },

  async createJob(payload: GenerationRequest): Promise<VideoJob> {
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { job?: VideoJob; error?: string };
    // Even if upstream returned 502 with a recorded failed job, surface job when present
    if (data.job) return data.job;
    if (!res.ok) throw new Error(data.error || `Job creation failed (${res.status})`);
    throw new Error('Server did not return a job.');
  },

  async refreshJob(id: string): Promise<VideoJob> {
    const res = await requestJson<{ job: VideoJob }>(`/api/jobs/${encodeURIComponent(id)}/refresh`, {
      method: 'POST',
    });
    return res.job;
  },

  async promoteKlingDraft(id: string): Promise<VideoJob> {
    const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/promote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = (await res.json().catch(() => ({}))) as { job?: VideoJob; error?: string };
    if (data.job) return data.job;
    if (!res.ok) throw new Error(data.error || `Promotion failed (${res.status})`);
    throw new Error('Server did not return promoted job.');
  },

  async deleteJob(id: string): Promise<void> {
    await requestJson<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async listStoryboards(): Promise<Storyboard[]> {
    const res = await requestJson<{ storyboards: Storyboard[] }>('/api/storyboards');
    return res.storyboards;
  },

  async createStoryboard(payload: Pick<Storyboard, 'name' | 'description' | 'shots'>): Promise<Storyboard> {
    const res = await requestJson<{ storyboard: Storyboard }>('/api/storyboards', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.storyboard;
  },

  async updateStoryboard(
    id: string,
    payload: Pick<Storyboard, 'name' | 'description' | 'shots'>
  ): Promise<Storyboard> {
    const res = await requestJson<{ storyboard: Storyboard }>(
      `/api/storyboards/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    return res.storyboard;
  },

  async deleteStoryboard(id: string): Promise<void> {
    await requestJson<{ ok: boolean }>(`/api/storyboards/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
