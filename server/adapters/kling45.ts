import {
  buildAuthHeaders,
  formatCurlPreview,
  getByPath,
  isValidRemoteVideoUrl,
  resolveBaseUrl,
} from '../utils.js';
import type { VideoProviderAdapter } from './types.js';

/**
 * Kuaishou — Kling 4.5 Preview
 * T2V:   POST /text-to-video/kling-4.5-preview
 * I2V:   POST /image-to-video/kling-4.5-preview
 * Draft: POST /draft-to-video/kling-4.5-preview  (480p draft -> 1080p final within 14d)
 * Poll:  GET  /tasks/{taskId}
 */
export const kling45Adapter: VideoProviderAdapter = {
  buildCreateRequest(plan, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const modelSlug = plan.modelId || 'kling-4.5-preview';
    const pollUrlTemplate = `${baseUrl}/tasks/{taskId}`;
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);

    let url = `${baseUrl}/text-to-video/${modelSlug}`;
    let body: Record<string, unknown>;

    if (plan.mode === 'draft_to_final') {
      url = `${baseUrl}/draft-to-video/${modelSlug}`;
      body = {
        draft_id: plan.draftId,
        settings: {
          resolution: '1080p',
        },
        options: {
          watermark_info: {
            enabled: plan.watermark,
          },
        },
      };
    } else if (plan.mode === 'image_to_video') {
      url = `${baseUrl}/image-to-video/${modelSlug}`;
      const contents: Array<Record<string, unknown>> = [];
      if (plan.prompt) {
        contents.push({ type: 'prompt', text: plan.prompt });
      }
      const firstFrame = plan.references.find((r) => r.kind === 'image' && r.role === 'first_frame');
      const lastFrame = plan.references.find((r) => r.kind === 'image' && r.role === 'last_frame');
      if (firstFrame) contents.push({ type: 'first_frame', url: firstFrame.url });
      if (lastFrame) contents.push({ type: 'last_frame', url: lastFrame.url });

      body = {
        contents,
        settings: {
          duration: plan.durationSec,
          resolution: plan.resolution,
          aspect_ratio: plan.ratio,
        },
        options: {
          watermark_info: {
            enabled: plan.watermark,
          },
        },
      };
    } else {
      body = {
        prompt: plan.prompt,
        settings: {
          duration: plan.durationSec,
          resolution: plan.resolution,
          aspect_ratio: plan.ratio,
        },
        options: {
          watermark_info: {
            enabled: plan.watermark,
          },
        },
      };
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
    const code = getByPath(data, 'code');
    const taskId = getByPath(data, 'data.id') ?? getByPath(data, 'id');
    const status = getByPath(data, 'data.status') ?? getByPath(data, 'status');
    const message = getByPath(data, 'message');

    if (httpStatus >= 400 || (typeof code === 'number' && code !== 0)) {
      return {
        errorMessage:
          typeof message === 'string' && message
            ? `Kling error (${code}): ${message}`
            : `Kling HTTP ${httpStatus}`,
      };
    }

    return {
      remoteTaskId: typeof taskId === 'string' ? taskId : String(taskId ?? ''),
      remoteStatus: typeof status === 'string' ? status : 'submitted',
    };
  },

  buildPollRequest(remoteTaskId, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const url = `${baseUrl}/tasks/${encodeURIComponent(remoteTaskId)}`;
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);
    return {
      method: 'GET',
      url,
      headers,
      previewHeaders,
      pollUrlTemplate: `${baseUrl}/tasks/{taskId}`,
      curlPreview: formatCurlPreview({ method: 'GET', url, previewHeaders }),
    };
  },

  parsePollResponse(data, httpStatus) {
    const taskObj = Array.isArray(getByPath(data, 'data'))
      ? getByPath(data, 'data[0]')
      : getByPath(data, 'data');

    const rawStatus = String(getByPath(taskObj, 'status') ?? '').toLowerCase();
    const output0 = getByPath(taskObj, 'outputs[0]');
    const videoUrl = getByPath(output0, 'url') ?? getByPath(taskObj, 'video_url');
    const draftOutputId = getByPath(output0, 'id');
    const draftExpiresAt = getByPath(output0, 'expires_at');
    const errMsg = getByPath(taskObj, 'message') ?? getByPath(data, 'message');

    if (httpStatus >= 400) {
      return {
        status: 'failed',
        remoteStatus: `http_${httpStatus}`,
        progress: 0,
        errorMessage: typeof errMsg === 'string' ? errMsg : `Kling poll HTTP ${httpStatus}`,
      };
    }

    if (rawStatus === 'succeeded' || rawStatus === 'completed') {
      return {
        status: 'succeeded',
        remoteStatus: rawStatus,
        progress: 100,
        videoUrl: isValidRemoteVideoUrl(videoUrl) ? videoUrl : undefined,
        draftOutputId: typeof draftOutputId === 'string' ? draftOutputId : undefined,
        draftExpiresAt: typeof draftExpiresAt === 'string' ? draftExpiresAt : undefined,
      };
    }

    if (rawStatus === 'failed' || rawStatus === 'canceled' || rawStatus === 'cancelled') {
      return {
        status: 'failed',
        remoteStatus: rawStatus,
        progress: 0,
        errorMessage: typeof errMsg === 'string' ? errMsg : `Kling task ${rawStatus}`,
      };
    }

    const isProcessing = rawStatus === 'processing' || rawStatus === 'running';
    return {
      status: isProcessing ? 'processing' : 'queued',
      remoteStatus: rawStatus || 'submitted',
      progress: isProcessing ? 58 : 16,
    };
  },
};
