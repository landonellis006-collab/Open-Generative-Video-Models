import {
  buildAuthHeaders,
  formatCurlPreview,
  getByPath,
  isValidRemoteVideoUrl,
  resolveBaseUrl,
  safeJsonParse,
  setByPath,
} from '../utils.js';
import type { VideoProviderAdapter } from './types.js';

function joinPath(base: string, pathPart: string): string {
  const cleanPath = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  return `${base}${cleanPath}`;
}

export const customProviderAdapter: VideoProviderAdapter = {
  buildCreateRequest(plan, config, apiKey) {
    const mapping = config.customSpec?.mapping;
    const baseUrl = resolveBaseUrl(config);
    const createPath = mapping?.createPath || '/v1/videos';
    const pollPathTemplate = mapping?.pollPathTemplate || '/v1/videos/{taskId}';
    const url = joinPath(baseUrl, createPath);
    const pollUrlTemplate = joinPath(baseUrl, pollPathTemplate);
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);

    const body: Record<string, unknown> = {};
    if (mapping?.bodyExtraJson) {
      const parsed = safeJsonParse(mapping.bodyExtraJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.assign(body, parsed as Record<string, unknown>);
      }
    }

    setByPath(body, mapping?.bodyModelField || 'model', plan.modelId);
    setByPath(body, mapping?.bodyPromptField || 'prompt', plan.prompt);
    setByPath(body, mapping?.bodyDurationField || 'duration', plan.durationSec);
    setByPath(body, mapping?.bodyResolutionField || 'resolution', plan.resolution);
    setByPath(body, mapping?.bodyRatioField || 'aspect_ratio', plan.ratio);
    if (mapping?.bodyAudioField) {
      setByPath(body, mapping.bodyAudioField, plan.audio);
    }

    if (plan.references.length > 0) {
      body.references = plan.references.map((r) => ({
        kind: r.kind,
        role: r.role,
        url: r.url,
      }));
    }

    return {
      method: 'POST',
      url,
      headers,
      previewHeaders,
      body,
      pollUrlTemplate,
      curlPreview: formatCurlPreview({ method: 'POST', url, previewHeaders, body }),
    };
  },

  parseCreateResponse(data, httpStatus) {
    if (httpStatus >= 400) {
      const err = getByPath(data, 'error.message') ?? getByPath(data, 'message');
      return {
        errorMessage: typeof err === 'string' ? err : `Custom provider HTTP ${httpStatus}`,
      };
    }
    const taskId =
      getByPath(data, 'id') ??
      getByPath(data, 'task_id') ??
      getByPath(data, 'data.id') ??
      getByPath(data, 'data.task_id') ??
      getByPath(data, 'output.task_id');
    return {
      remoteTaskId: taskId !== undefined && taskId !== null ? String(taskId) : undefined,
      remoteStatus: 'queued',
    };
  },

  buildPollRequest(remoteTaskId, config, apiKey) {
    const mapping = config.customSpec?.mapping;
    const baseUrl = resolveBaseUrl(config);
    const pollTpl = mapping?.pollPathTemplate || '/v1/videos/{taskId}';
    const url = joinPath(
      baseUrl,
      pollTpl.replace(/\{taskId\}/g, encodeURIComponent(remoteTaskId))
    );
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);
    return {
      method: 'GET',
      url,
      headers,
      previewHeaders,
      pollUrlTemplate: joinPath(baseUrl, pollTpl),
      curlPreview: formatCurlPreview({ method: 'GET', url, previewHeaders }),
    };
  },

  parsePollResponse(data, httpStatus) {
    if (httpStatus >= 400) {
      return {
        status: 'failed',
        remoteStatus: `http_${httpStatus}`,
        progress: 0,
        errorMessage: `Custom provider poll HTTP ${httpStatus}`,
      };
    }

    const statusRaw = String(
      getByPath(data, 'status') ??
        getByPath(data, 'data.status') ??
        getByPath(data, 'data.state') ??
        getByPath(data, 'output.task_status') ??
        ''
    ).toLowerCase();

    const videoUrl =
      getByPath(data, 'video_url') ??
      getByPath(data, 'url') ??
      getByPath(data, 'data.video_url') ??
      getByPath(data, 'output.video_url') ??
      getByPath(data, 'content.video_url');

    if (['succeeded', 'success', 'completed', 'done'].includes(statusRaw)) {
      return {
        status: 'succeeded',
        remoteStatus: statusRaw,
        progress: 100,
        videoUrl: isValidRemoteVideoUrl(videoUrl) ? videoUrl : undefined,
      };
    }

    if (['failed', 'error', 'canceled', 'cancelled', 'expired'].includes(statusRaw)) {
      const err =
        getByPath(data, 'error.message') ??
        getByPath(data, 'message') ??
        getByPath(data, 'error');
      return {
        status: 'failed',
        remoteStatus: statusRaw,
        progress: 0,
        errorMessage: typeof err === 'string' ? err : `Custom task ${statusRaw}`,
      };
    }

    const running = ['processing', 'running', 'generating', 'in_progress'].includes(statusRaw);
    return {
      status: running ? 'processing' : 'queued',
      remoteStatus: statusRaw || 'queued',
      progress: running ? 55 : 20,
    };
  },
};

export function createMappedCustomAdapter(configMapping: {
  responseTaskIdPath: string;
  responseStatusPath: string;
  responseVideoUrlPath: string;
  responseErrorPath?: string;
  successStatuses: string[];
  failedStatuses: string[];
}): VideoProviderAdapter {
  const successSet = new Set(configMapping.successStatuses.map((s) => s.toLowerCase()));
  const failedSet = new Set(configMapping.failedStatuses.map((s) => s.toLowerCase()));

  return {
    ...customProviderAdapter,
    parseCreateResponse(data, httpStatus) {
      if (httpStatus >= 400) {
        const err = configMapping.responseErrorPath
          ? getByPath(data, configMapping.responseErrorPath)
          : getByPath(data, 'error.message') ?? getByPath(data, 'message');
        return {
          errorMessage: typeof err === 'string' ? err : `Custom provider HTTP ${httpStatus}`,
        };
      }
      const taskId = getByPath(data, configMapping.responseTaskIdPath);
      if (taskId === undefined || taskId === null || String(taskId).trim() === '') {
        return {
          errorMessage: `No task ID found at JSON path "${configMapping.responseTaskIdPath}".`,
        };
      }
      return {
        remoteTaskId: String(taskId),
        remoteStatus: 'queued',
      };
    },
    parsePollResponse(data, httpStatus) {
      if (httpStatus >= 400) {
        const err = configMapping.responseErrorPath
          ? getByPath(data, configMapping.responseErrorPath)
          : getByPath(data, 'error.message') ?? getByPath(data, 'message');
        return {
          status: 'failed',
          remoteStatus: `http_${httpStatus}`,
          progress: 0,
          errorMessage: typeof err === 'string' ? err : `Custom provider poll HTTP ${httpStatus}`,
        };
      }
      const rawStatus = String(getByPath(data, configMapping.responseStatusPath) ?? '').toLowerCase();
      const videoUrl = getByPath(data, configMapping.responseVideoUrlPath);
      if (successSet.has(rawStatus)) {
        return {
          status: 'succeeded',
          remoteStatus: rawStatus,
          progress: 100,
          videoUrl: isValidRemoteVideoUrl(videoUrl) ? videoUrl : undefined,
        };
      }
      if (failedSet.has(rawStatus)) {
        const err = configMapping.responseErrorPath
          ? getByPath(data, configMapping.responseErrorPath)
          : getByPath(data, 'error.message') ?? getByPath(data, 'message');
        return {
          status: 'failed',
          remoteStatus: rawStatus,
          progress: 0,
          errorMessage: typeof err === 'string' ? err : `Task ${rawStatus}`,
        };
      }
      return {
        status: rawStatus ? 'processing' : 'queued',
        remoteStatus: rawStatus || 'queued',
        progress: rawStatus ? 55 : 20,
      };
    },
  };
}
