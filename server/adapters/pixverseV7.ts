import {
  buildAuthHeaders,
  formatCurlPreview,
  getByPath,
  isValidRemoteVideoUrl,
  newUuid,
  resolveBaseUrl,
} from '../utils.js';
import type { VideoProviderAdapter } from './types.js';

/**
 * AISphere — PixVerse V7 OpenAPI
 * T2V:    POST /openapi/v2/video/text/generate
 * I2V:    POST /openapi/v2/video/img/generate
 * Fusion: POST /openapi/v2/video/fusion/generate
 * Poll:   GET  /openapi/v2/video/result/{video_id}
 * Headers: API-KEY + fresh UUID v4 Ai-trace-id on EVERY call
 */
export const pixverseV7Adapter: VideoProviderAdapter = {
  buildCreateRequest(plan, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);
    const traceId = newUuid();

    headers['Ai-trace-id'] = traceId;
    previewHeaders['Ai-trace-id'] = traceId;

    const quality = plan.resolution === '4k' ? '2k' : plan.resolution; // lowercase 2k
    const pollUrlTemplate = `${baseUrl}/openapi/v2/video/result/{taskId}`;

    let url = `${baseUrl}/openapi/v2/video/text/generate`;
    let body: Record<string, unknown> = {
      model: plan.modelId || 'v7',
      prompt: plan.prompt,
      duration: plan.durationSec,
      quality,
      aspect_ratio: plan.ratio,
      generate_audio_switch: plan.audio,
    };

    if (typeof plan.seed === 'number' && Number.isFinite(plan.seed)) {
      body.seed = plan.seed;
    }

    if (plan.mode === 'image_to_video') {
      url = `${baseUrl}/openapi/v2/video/img/generate`;
      const firstFrame = plan.references.find((r) => r.kind === 'image' && r.role === 'first_frame');
      const imgValue = firstFrame?.url ?? '';
      const numericId = Number(imgValue);
      body = {
        model: plan.modelId || 'v7',
        prompt: plan.prompt,
        duration: plan.durationSec,
        quality,
        generate_audio_switch: plan.audio,
        ...(Number.isInteger(numericId) && numericId > 0
          ? { img_id: numericId }
          : imgValue
          ? { img_url: imgValue }
          : {}),
        ...(typeof plan.seed === 'number' ? { seed: plan.seed } : {}),
      };
    } else if (plan.mode === 'reference_to_video') {
      url = `${baseUrl}/openapi/v2/video/fusion/generate`;
      body = {
        model: plan.modelId || 'v7',
        prompt: plan.prompt,
        duration: plan.durationSec,
        quality,
        aspect_ratio: plan.ratio,
        generate_audio_switch: plan.audio,
        references: plan.references.map((ref) => ({
          type: ref.kind,
          url: ref.url,
          label: ref.label,
        })),
        ...(typeof plan.seed === 'number' ? { seed: plan.seed } : {}),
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
    const errCode = getByPath(data, 'ErrCode');
    const errMsg = getByPath(data, 'ErrMsg');
    const videoId = getByPath(data, 'Resp.video_id');

    if (httpStatus >= 400 || (typeof errCode === 'number' && errCode !== 0)) {
      return {
        errorMessage:
          typeof errMsg === 'string' && errMsg
            ? `PixVerse error (${errCode}): ${errMsg}`
            : `PixVerse HTTP ${httpStatus}`,
      };
    }

    return {
      remoteTaskId: videoId !== undefined && videoId !== null ? String(videoId) : undefined,
      remoteStatus: 'status_5_generating',
    };
  },

  buildPollRequest(remoteTaskId, config, apiKey) {
    const baseUrl = resolveBaseUrl(config);
    const url = `${baseUrl}/openapi/v2/video/result/${encodeURIComponent(remoteTaskId)}`;
    const { headers, previewHeaders } = buildAuthHeaders(config, apiKey);
    const traceId = newUuid();
    headers['Ai-trace-id'] = traceId;
    previewHeaders['Ai-trace-id'] = traceId;

    return {
      method: 'GET',
      url,
      headers,
      previewHeaders,
      pollUrlTemplate: `${baseUrl}/openapi/v2/video/result/{taskId}`,
      curlPreview: formatCurlPreview({ method: 'GET', url, previewHeaders }),
    };
  },

  parsePollResponse(data, httpStatus) {
    const errCode = getByPath(data, 'ErrCode');
    const errMsg = getByPath(data, 'ErrMsg');
    const statusCode = Number(getByPath(data, 'Resp.status'));
    const videoUrl = getByPath(data, 'Resp.url');

    if (httpStatus >= 400 || (typeof errCode === 'number' && errCode !== 0)) {
      return {
        status: 'failed',
        remoteStatus: `err_${errCode ?? httpStatus}`,
        progress: 0,
        errorMessage:
          typeof errMsg === 'string' && errMsg
            ? `PixVerse error (${errCode}): ${errMsg}`
            : `PixVerse poll HTTP ${httpStatus}`,
      };
    }

    // PixVerse status codes: 1 = succeeded, 5 = generating, 7 = moderation failed, 8 = failed
    if (statusCode === 1) {
      return {
        status: 'succeeded',
        remoteStatus: 'status_1_succeeded',
        progress: 100,
        videoUrl: isValidRemoteVideoUrl(videoUrl) ? videoUrl : undefined,
      };
    }

    if (statusCode === 7) {
      return {
        status: 'failed',
        remoteStatus: 'status_7_moderation_failed',
        progress: 0,
        errorMessage: 'Content moderation failed (status=7). Credits are refunded automatically by PixVerse.',
      };
    }

    if (statusCode === 8) {
      return {
        status: 'failed',
        remoteStatus: 'status_8_generation_failed',
        progress: 0,
        errorMessage: 'PixVerse generation failed (status=8).',
      };
    }

    return {
      status: 'processing',
      remoteStatus: Number.isFinite(statusCode) ? `status_${statusCode}_generating` : 'generating',
      progress: 52,
    };
  },
};
