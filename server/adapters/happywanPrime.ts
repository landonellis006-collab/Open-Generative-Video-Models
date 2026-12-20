import {
  buildAuthHeaders,
  formatCurlPreview,
  getByPath,
  isValidRemoteVideoUrl,
  resolveBaseUrl,
} from '../utils.js';
import type { VideoProviderAdapter } from './types.js';

/**
 * Alibaba Cloud Model Studio (DashScope workspace-scoped host)
 * HappyWan Prime / HappyWan Prime US / HappyWan Standard
 * POST https://{WorkspaceId}.{region}.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis
 * Header: X-DashScope-Async: enable
 * GET  https://{WorkspaceId}.{region}.maas.aliyuncs.com/api/v1/tasks/{task_id}
 */
export const happywanPrimeAdapter: VideoProviderAdapter = {
  buildCreateRequest(plan, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const url = `${baseUrl}/api/v1/services/aigc/video-generation/video-synthesis`;
    const pollUrlTemplate = `${baseUrl}/api/v1/tasks/{taskId}`;
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);

    // Mandatory async header for Alibaba Cloud Model Studio HTTP requests
    headers['X-DashScope-Async'] = 'enable';
    previewHeaders['X-DashScope-Async'] = 'enable';

    const media: Array<Record<string, string>> = [];
    for (const ref of plan.references) {
      if (ref.kind === 'image') {
        const type =
          ref.role === 'first_frame'
            ? 'first_frame'
            : ref.role === 'last_frame'
            ? 'last_frame'
            : 'reference_image';
        media.push({ type, url: ref.url });
      } else if (ref.kind === 'video') {
        media.push({ type: 'reference_video', url: ref.url });
      } else if (ref.kind === 'audio') {
        media.push({ type: 'reference_audio', url: ref.url });
      }
    }

    const input: Record<string, unknown> = {};
    if (plan.prompt) input.prompt = plan.prompt;
    if (media.length > 0) input.media = media;

    const referenceTaskType =
      plan.mode === 'video_edit'
        ? 'edit'
        : plan.mode === 'video_extend'
        ? 'extend'
        : plan.mode === 'reference_to_video'
        ? 'reference'
        : 'auto';

    // DashScope uses uppercase resolution labels: 480P, 720P, 1080P, 4K
    const dashRes = plan.resolution === '4k' ? '4K' : plan.resolution.toUpperCase();

    const parameters: Record<string, unknown> = {
      reference_task_type: referenceTaskType,
      resolution: dashRes,
      ratio: plan.ratio,
      duration: plan.durationSec,
      audio: plan.audio,
      output_format: plan.outputFormat,
      watermark: plan.watermark,
    };

    if (plan.resolution === '4k' && plan.dynamicRange === 'hdr') {
      parameters.dynamic_range = 'hdr';
    } else {
      parameters.dynamic_range = 'sdr';
    }

    if (plan.returnLastFrame) {
      parameters.return_last_frame = true;
    }

    const body: Record<string, unknown> = {
      model: plan.modelId,
      input,
      parameters,
    };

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
    const taskId = getByPath(data, 'output.task_id');
    const status = getByPath(data, 'output.task_status');
    const errMsg = getByPath(data, 'message') ?? getByPath(data, 'output.message');

    if (httpStatus >= 400 || (!taskId && errMsg)) {
      return {
        errorMessage: typeof errMsg === 'string' ? errMsg : `HappyWan HTTP ${httpStatus}`,
      };
    }

    return {
      remoteTaskId: typeof taskId === 'string' ? taskId : String(taskId ?? ''),
      remoteStatus: typeof status === 'string' ? status : 'PENDING',
    };
  },

  buildPollRequest(remoteTaskId, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const url = `${baseUrl}/api/v1/tasks/${encodeURIComponent(remoteTaskId)}`;
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);
    return {
      method: 'GET',
      url,
      headers,
      previewHeaders,
      pollUrlTemplate: `${baseUrl}/api/v1/tasks/{taskId}`,
      curlPreview: formatCurlPreview({ method: 'GET', url, previewHeaders }),
    };
  },

  parsePollResponse(data, httpStatus) {
    const rawStatus = String(getByPath(data, 'output.task_status') ?? '').toUpperCase();
    const videoUrl = getByPath(data, 'output.video_url');
    const lastFrameUrl = getByPath(data, 'output.last_frame_url');
    const errMsg = getByPath(data, 'output.message') ?? getByPath(data, 'message');

    if (httpStatus >= 400) {
      return {
        status: 'failed',
        remoteStatus: `HTTP_${httpStatus}`,
        progress: 0,
        errorMessage: typeof errMsg === 'string' ? errMsg : `HappyWan poll HTTP ${httpStatus}`,
      };
    }

    if (rawStatus === 'SUCCEEDED') {
      return {
        status: 'succeeded',
        remoteStatus: rawStatus,
        progress: 100,
        videoUrl: isValidRemoteVideoUrl(videoUrl) ? videoUrl : undefined,
        lastFrameUrl: isValidRemoteVideoUrl(lastFrameUrl) ? lastFrameUrl : undefined,
      };
    }

    if (rawStatus === 'FAILED' || rawStatus === 'CANCELED' || rawStatus === 'UNKNOWN') {
      return {
        status: 'failed',
        remoteStatus: rawStatus,
        progress: 0,
        errorMessage:
          typeof errMsg === 'string' ? errMsg : `HappyWan task ${rawStatus}`,
      };
    }

    const isRunning = rawStatus === 'RUNNING';
    return {
      status: isRunning ? 'processing' : 'queued',
      remoteStatus: rawStatus || 'PENDING',
      progress: isRunning ? 60 : 18,
    };
  },
};
