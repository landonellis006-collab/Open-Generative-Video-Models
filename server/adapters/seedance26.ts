import {
  buildAuthHeaders,
  formatCurlPreview,
  getByPath,
  isValidRemoteVideoUrl,
  resolveBaseUrl,
} from '../utils.js';
import type { VideoProviderAdapter } from './types.js';

/**
 * ByteDance / BytePlus ModelArk — Seedance 2.6 & Seedance 2.6 Flash
 * POST /api/v3/contents/generations/tasks
 * GET  /api/v3/contents/generations/tasks/{id}
 */
export const seedance26Adapter: VideoProviderAdapter = {
  buildCreateRequest(plan, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const url = `${baseUrl}/api/v3/contents/generations/tasks`;
    const pollUrlTemplate = `${baseUrl}/api/v3/contents/generations/tasks/{taskId}`;
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);

    const content: Array<Record<string, unknown>> = [];
    if (plan.prompt) {
      content.push({ type: 'text', text: plan.prompt });
    }

    for (const ref of plan.references) {
      if (ref.kind === 'image') {
        const role =
          ref.role === 'first_frame'
            ? 'first_frame'
            : ref.role === 'last_frame'
            ? 'last_frame'
            : 'reference_image';
        content.push({
          type: 'image_url',
          role,
          image_url: { url: ref.url },
        });
      } else if (ref.kind === 'video') {
        content.push({
          type: 'video_url',
          role: 'reference_video',
          video_url: { url: ref.url },
        });
      } else if (ref.kind === 'audio') {
        content.push({
          type: 'audio_url',
          role: 'reference_audio',
          audio_url: { url: ref.url },
        });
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

    if (typeof plan.seed === 'number' && Number.isFinite(plan.seed)) {
      body.seed = plan.seed;
    }

    if (plan.mode === 'video_edit') {
      body.omni_reference_task_type = 'edit';
    } else if (plan.mode === 'video_extend') {
      body.omni_reference_task_type = 'extend';
    } else if (plan.mode === 'reference_to_video') {
      body.omni_reference_task_type = 'reference';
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
    const taskId = getByPath(data, 'id') ?? getByPath(data, 'data.id');
    const status = getByPath(data, 'status') ?? getByPath(data, 'data.status');
    const errMsg =
      getByPath(data, 'error.message') ??
      getByPath(data, 'message');

    if (httpStatus >= 400 || (!taskId && errMsg)) {
      return {
        errorMessage: typeof errMsg === 'string' ? errMsg : `Seedance HTTP ${httpStatus}`,
      };
    }

    return {
      remoteTaskId: typeof taskId === 'string' ? taskId : String(taskId ?? ''),
      remoteStatus: typeof status === 'string' ? status : 'queued',
    };
  },

  buildPollRequest(remoteTaskId, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const url = `${baseUrl}/api/v3/contents/generations/tasks/${encodeURIComponent(remoteTaskId)}`;
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);
    return {
      method: 'GET',
      url,
      headers,
      previewHeaders,
      pollUrlTemplate: `${baseUrl}/api/v3/contents/generations/tasks/{taskId}`,
      curlPreview: formatCurlPreview({ method: 'GET', url, previewHeaders }),
    };
  },

  parsePollResponse(data, httpStatus) {
    const rawStatus = String(getByPath(data, 'status') ?? '').toLowerCase();
    const videoUrl =
      getByPath(data, 'content.video_url') ??
      getByPath(data, 'output.video_url');
    const lastFrameUrl = getByPath(data, 'content.last_frame_url');
    const errMsg = getByPath(data, 'error.message') ?? getByPath(data, 'message');

    if (httpStatus >= 400) {
      return {
        status: 'failed',
        remoteStatus: `http_${httpStatus}`,
        progress: 0,
        errorMessage: typeof errMsg === 'string' ? errMsg : `Seedance poll HTTP ${httpStatus}`,
      };
    }

    if (rawStatus === 'succeeded' || rawStatus === 'completed') {
      return {
        status: 'succeeded',
        remoteStatus: rawStatus,
        progress: 100,
        videoUrl: isValidRemoteVideoUrl(videoUrl) ? videoUrl : undefined,
        lastFrameUrl: isValidRemoteVideoUrl(lastFrameUrl) ? lastFrameUrl : undefined,
      };
    }

    if (rawStatus === 'failed' || rawStatus === 'expired' || rawStatus === 'cancelled' || rawStatus === 'canceled') {
      return {
        status: 'failed',
        remoteStatus: rawStatus,
        progress: 0,
        errorMessage: typeof errMsg === 'string' ? errMsg : `Seedance task ${rawStatus}`,
      };
    }

    const isRunning = rawStatus === 'running' || rawStatus === 'processing';
    return {
      status: isRunning ? 'processing' : 'queued',
      remoteStatus: rawStatus || 'queued',
      progress: isRunning ? 55 : 15,
    };
  },
};
