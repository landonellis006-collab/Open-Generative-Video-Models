import { buildSpecFromConfig, isExcludedModel } from './models.js';
import { estimateGenerationCost } from './pricing.js';
import type {
  CoercionWarning,
  GenerationRequest,
  NormalizedGenerationPlan,
  ProviderConfig,
  Resolution,
} from './types.js';

export const ENV_VAR_NAME_REGEX = /^[A-Z][A-Z0-9_]{1,63}$/;

export const BLOCKED_ENV_VAR_NAMES = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'PWD',
  'OLDPWD',
  'TMPDIR',
  'TMP',
  'TEMP',
  'NODE_OPTIONS',
  'NODE_PATH',
  'NODE_ENV',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'SSH_AUTH_SOCK',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'NPM_TOKEN',
  'AWS_SESSION_TOKEN',
]);

export function validateEnvVarName(name: string): { valid: boolean; reason?: string } {
  const trimmed = name.trim();
  if (!ENV_VAR_NAME_REGEX.test(trimmed)) {
    return {
      valid: false,
      reason: 'Use UPPER_SNAKE_CASE starting with a letter (2–64 chars, e.g. MY_SEEDANCE_KEY).',
    };
  }
  if (BLOCKED_ENV_VAR_NAMES.has(trimmed)) {
    return {
      valid: false,
      reason: `"${trimmed}" is a reserved system environment variable name. Pick a custom name.`,
    };
  }
  return { valid: true };
}

/**
 * Kling 4.5 weighted character formula:
 * E / 52000 + N / 22000 <= 1
 * where E = ASCII/English chars and N = non-ASCII chars.
 */
export function calculateKlingPromptLoad(text: string): {
  englishChars: number;
  nonEnglishChars: number;
  ratio: number;
  withinLimit: boolean;
} {
  let englishChars = 0;
  let nonEnglishChars = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) <= 0x7f) englishChars += 1;
    else nonEnglishChars += 1;
  }
  const ratio = englishChars / 52000 + nonEnglishChars / 22000;
  return {
    englishChars,
    nonEnglishChars,
    ratio,
    withinLimit: ratio <= 1,
  };
}

export function normalizeGenerationRequest(
  req: GenerationRequest,
  config: ProviderConfig
): NormalizedGenerationPlan {
  const spec = buildSpecFromConfig(config);
  const warnings: CoercionWarning[] = [];
  const blockingErrors: CoercionWarning[] = [];

  // Hard exclusion policy check
  if (isExcludedModel(config.modelId) || isExcludedModel(config.displayName) || isExcludedModel(req.providerId)) {
    blockingErrors.push({
      field: 'modelId',
      code: 'EXCLUDED_MODEL',
      severity: 'error',
      message: 'This studio explicitly excludes LTX 2.5. Select Seedance 2.6, HappyWan Prime, Kling 4.5 Preview, PixVerse V7, or another custom model.',
    });
  }

  let mode = req.mode;
  if (!spec.supportedModes.includes(mode)) {
    warnings.push({
      field: 'mode',
      code: 'MODE_FALLBACK',
      severity: 'warning',
      from: mode,
      to: spec.supportedModes[0],
      message: `${spec.name} does not support "${mode}". Switching to "${spec.supportedModes[0]}".`,
    });
    mode = spec.supportedModes[0];
  }

  const prompt = req.prompt.trim();
  const refs = req.references.filter((r) => r.url.trim().length > 0);
  const firstFrames = refs.filter((r) => r.kind === 'image' && r.role === 'first_frame');
  const lastFrames = refs.filter((r) => r.kind === 'image' && r.role === 'last_frame');
  const refImages = refs.filter((r) => r.kind === 'image' && r.role === 'reference');
  const refVideos = refs.filter((r) => r.kind === 'video');
  const refAudios = refs.filter((r) => r.kind === 'audio');

  // Prompt presence check
  if (mode !== 'draft_to_final' && !prompt && refs.length === 0) {
    blockingErrors.push({
      field: 'prompt',
      code: 'PROMPT_REQUIRED',
      severity: 'error',
      message: 'Enter a prompt or attach at least one reference asset.',
    });
  }

  // Resolution coercion rules per real Dec 2026 specs
  let resolution: Resolution = req.resolution;
  let ratio = req.ratio || spec.defaultRatio;
  let durationSec = req.durationSec;
  let dynamicRange = req.dynamicRange || 'sdr';
  let outputFormat = req.outputFormat || 'mp4';
  let audio = spec.audioAlwaysOn ? true : req.audio;

  if (spec.id === 'seedance_2_6') {
    const isFlash = config.modelId.includes('flash');
    if (resolution === '480p') {
      warnings.push({
        field: 'resolution',
        code: 'SEEDANCE_480P_UPGRADED',
        severity: 'warning',
        from: '480p',
        to: '720p',
        message: '480p was discontinued in Seedance 2.6 — auto-upgraded to 720p.',
      });
      resolution = '720p';
    } else if (resolution === '2k') {
      warnings.push({
        field: 'resolution',
        code: 'SEEDANCE_2K_MAPPED',
        severity: 'warning',
        from: '2k',
        to: isFlash ? '1080p' : '4k',
        message: `Seedance 2.6 does not list 2K — mapped to ${isFlash ? '1080p' : '4k'}.`,
      });
      resolution = isFlash ? '1080p' : '4k';
    }
    if (isFlash && resolution === '4k') {
      warnings.push({
        field: 'resolution',
        code: 'SEEDANCE_FLASH_NO_4K',
        severity: 'warning',
        from: '4k',
        to: '1080p',
        message: 'Seedance 2.6 Flash caps at 1080p — downgraded to 1080p (switch to Flagship for 4K).',
      });
      resolution = '1080p';
    }
    if ((mode === 'image_to_video' || firstFrames.length > 0) && ratio !== 'adaptive') {
      warnings.push({
        field: 'ratio',
        code: 'SEEDANCE_I2V_ADAPTIVE',
        severity: 'info',
        from: ratio,
        to: 'adaptive',
        message: 'Seedance 2.6 first-frame / first+last-frame I2V requires ratio = "adaptive".',
      });
      ratio = 'adaptive';
    }
    if (lastFrames.length > 0 && firstFrames.length === 0) {
      blockingErrors.push({
        field: 'references',
        code: 'SEEDANCE_MISSING_FIRST_FRAME',
        severity: 'error',
        message: 'Attach a first_frame image when using a last_frame image.',
      });
    }
  } else if (spec.id === 'happywan_prime') {
    const isStandard = config.modelId === 'happywan';
    if (resolution === '2k') {
      warnings.push({
        field: 'resolution',
        code: 'HAPPYWAN_2K_MAPPED',
        severity: 'warning',
        from: '2k',
        to: isStandard ? '1080p' : '4k',
        message: `HappyWan does not offer 2K — mapped to ${isStandard ? '1080p' : '4k'}.`,
      });
      resolution = isStandard ? '1080p' : '4k';
    }
    if (isStandard && resolution === '4k') {
      warnings.push({
        field: 'resolution',
        code: 'HAPPYWAN_STD_NO_4K',
        severity: 'warning',
        from: '4k',
        to: '1080p',
        message: '4K is exclusive to happywan-prime — mapped to 1080p for standard happywan.',
      });
      resolution = '1080p';
    }
    if (dynamicRange === 'hdr' && resolution !== '4k') {
      warnings.push({
        field: 'dynamicRange',
        code: 'HAPPYWAN_HDR_NEEDS_4K',
        severity: 'warning',
        from: 'hdr',
        to: 'sdr',
        message: 'HDR dynamic range is only available at 4K on happywan-prime — reset to SDR.',
      });
      dynamicRange = 'sdr';
    }
    if (resolution === '4k' && outputFormat === 'mov') {
      warnings.push({
        field: 'outputFormat',
        code: 'HAPPYWAN_4K_MP4',
        severity: 'warning',
        from: 'mov',
        to: 'mp4',
        message: '4K HappyWan Prime output requires mp4 container — switched from mov to mp4.',
      });
      outputFormat = 'mp4';
    }
    if ((ratio === 'UHD' || ratio === 'DCI') && resolution !== '4k') {
      warnings.push({
        field: 'ratio',
        code: 'HAPPYWAN_RATIO_NEEDS_4K',
        severity: 'warning',
        from: ratio,
        to: '16:9',
        message: `${ratio} aspect ratio is only available at 4K — switched to 16:9.`,
      });
      ratio = '16:9';
    }
    if (mode === 'video_edit') {
      if (ratio !== 'adaptive') {
        warnings.push({
          field: 'ratio',
          code: 'HAPPYWAN_EDIT_ADAPTIVE',
          severity: 'info',
          from: ratio,
          to: 'adaptive',
          message: 'HappyWan video edit tasks require ratio = "adaptive".',
        });
        ratio = 'adaptive';
      }
      if (durationSec !== -1) {
        warnings.push({
          field: 'durationSec',
          code: 'HAPPYWAN_EDIT_AUTO_DURATION',
          severity: 'info',
          from: `${durationSec}s`,
          to: 'auto (-1)',
          message: 'HappyWan video edit tasks require duration = -1 (auto match source clip).',
        });
        durationSec = -1;
      }
      if (refVideos.length === 0 && req.executionMode === 'live') {
        blockingErrors.push({
          field: 'references',
          code: 'HAPPYWAN_EDIT_NEEDS_VIDEO',
          severity: 'error',
          message: 'HappyWan edit mode requires at least one reference_video URL.',
        });
      }
    }
    if (mode === 'video_extend') {
      if (ratio !== 'adaptive') {
        warnings.push({
          field: 'ratio',
          code: 'HAPPYWAN_EXTEND_ADAPTIVE',
          severity: 'info',
          from: ratio,
          to: 'adaptive',
          message: 'HappyWan video extend tasks require ratio = "adaptive".',
        });
        ratio = 'adaptive';
      }
      if ((firstFrames.length > 0 || lastFrames.length > 0 || refImages.length > 0 || refAudios.length > 0) && req.executionMode === 'live') {
        blockingErrors.push({
          field: 'references',
          code: 'HAPPYWAN_EXTEND_VIDEO_ONLY',
          severity: 'error',
          message: 'HappyWan extend mode accepts reference_video inputs only.',
        });
      }
      if (refVideos.length === 0 && req.executionMode === 'live') {
        blockingErrors.push({
          field: 'references',
          code: 'HAPPYWAN_EXTEND_NEEDS_VIDEO',
          severity: 'error',
          message: 'HappyWan extend mode requires a reference_video URL to continue.',
        });
      }
    }
    const hasKeyframes = firstFrames.length > 0 || lastFrames.length > 0;
    const hasOmniRefs = refImages.length > 0 || refVideos.length > 0 || refAudios.length > 0;
    if (hasKeyframes && hasOmniRefs) {
      blockingErrors.push({
        field: 'references',
        code: 'HAPPYWAN_MUTUAL_EXCLUSION',
        severity: 'error',
        message: 'HappyWan cannot mix first_frame/last_frame with reference_* media in the same call.',
      });
    }
    if (req.executionMode === 'live' && (!config.workspaceId || !config.workspaceId.trim()) && config.baseUrl.includes('{WorkspaceId}')) {
      warnings.push({
        field: 'workspaceId',
        code: 'HAPPYWAN_WORKSPACE_MISSING',
        severity: 'warning',
        message: 'Set your Alibaba Model Studio Workspace ID in Key Vault before sending live HappyWan Prime requests.',
      });
    }
  } else if (spec.id === 'kling_4_5') {
    if (mode === 'draft_to_final') {
      resolution = '1080p';
      if (!req.draftId?.trim()) {
        blockingErrors.push({
          field: 'draftId',
          code: 'KLING_DRAFT_ID_REQUIRED',
          severity: 'error',
          message: 'Provide a draft_id from a succeeded 480p Kling 4.5 Preview task (valid for 14 days).',
        });
      }
    } else if (resolution === '720p') {
      warnings.push({
        field: 'resolution',
        code: 'KLING_720P_MAPPED',
        severity: 'warning',
        from: '720p',
        to: '1080p',
        message: 'Kling 4.5 Preview supports 480p and 1080p only — 720p auto-mapped to 1080p.',
      });
      resolution = '1080p';
    } else if (resolution === '2k' || resolution === '4k') {
      warnings.push({
        field: 'resolution',
        code: 'KLING_MAX_1080P',
        severity: 'warning',
        from: resolution,
        to: '1080p',
        message: `Kling 4.5 Preview omits ${resolution.toUpperCase()} — mapped to 1080p.`,
      });
      resolution = '1080p';
    }
    if (mode === 'image_to_video' && lastFrames.length > 0 && firstFrames.length === 0) {
      blockingErrors.push({
        field: 'references',
        code: 'KLING_LAST_FRAME_ALONE',
        severity: 'error',
        message: 'Kling 4.5 Preview rejects last_frame without a first_frame image.',
      });
    }
    if (mode === 'image_to_video' && firstFrames.length === 0 && req.executionMode === 'live') {
      blockingErrors.push({
        field: 'references',
        code: 'KLING_I2V_NEEDS_FIRST_FRAME',
        severity: 'error',
        message: 'Kling 4.5 Preview Image-to-Video requires a first_frame image URL.',
      });
    }
    if (!req.audio && spec.audioAlwaysOn) {
      warnings.push({
        field: 'audio',
        code: 'KLING_AUDIO_ALWAYS_ON',
        severity: 'info',
        from: 'off',
        to: 'on',
        message: 'Kling 4.5 Preview always generates synchronized native audio.',
      });
    }
    const load = calculateKlingPromptLoad(prompt);
    if (!load.withinLimit) {
      blockingErrors.push({
        field: 'prompt',
        code: 'KLING_PROMPT_OVER_LIMIT',
        severity: 'error',
        message: `Kling 4.5 weighted prompt limit exceeded (${(load.ratio * 100).toFixed(1)}% of E/52000 + N/22000 ≤ 100%).`,
      });
    }
  } else if (spec.id === 'pixverse_v7') {
    if (resolution === '4k') {
      warnings.push({
        field: 'resolution',
        code: 'PIXVERSE_MAX_2K',
        severity: 'warning',
        from: '4k',
        to: '2k',
        message: 'PixVerse V7 caps at native 2K — mapped 4K to lowercase "2k".',
      });
      resolution = '2k';
    }
    if (prompt.length > spec.maxPromptChars) {
      blockingErrors.push({
        field: 'prompt',
        code: 'PIXVERSE_PROMPT_OVER_LIMIT',
        severity: 'error',
        message: `Prompt exceeds PixVerse V7 max length (${spec.maxPromptChars.toLocaleString()} chars).`,
      });
    }
    if (mode === 'image_to_video' && firstFrames.length === 0 && req.executionMode === 'live') {
      warnings.push({
        field: 'references',
        code: 'PIXVERSE_IMG_ID_HINT',
        severity: 'info',
        message: 'Attach a first_frame URL or uploaded PixVerse img_id for live Image-to-Video calls.',
      });
    }
  }

  // Fallback resolution check for custom providers
  if (!spec.supportedResolutions.includes(resolution)) {
    const fallback = spec.defaultResolution;
    warnings.push({
      field: 'resolution',
      code: 'RESOLUTION_FALLBACK',
      severity: 'warning',
      from: resolution,
      to: fallback,
      message: `${spec.name} supports ${spec.supportedResolutions.join(', ')} — mapped to ${fallback}.`,
    });
    resolution = fallback;
  }

  // Aspect ratio fallback
  if (!spec.supportedRatios.includes(ratio)) {
    warnings.push({
      field: 'ratio',
      code: 'RATIO_FALLBACK',
      severity: 'info',
      from: ratio,
      to: spec.defaultRatio,
      message: `${spec.name} does not list ratio "${ratio}" — using "${spec.defaultRatio}".`,
    });
    ratio = spec.defaultRatio;
  }

  // Duration clamping
  if (durationSec === -1 && !spec.supportsAutoDuration) {
    durationSec = Math.min(5, spec.maxDurationSec);
    warnings.push({
      field: 'durationSec',
      code: 'AUTO_DURATION_UNSUPPORTED',
      severity: 'info',
      from: 'auto (-1)',
      to: `${durationSec}s`,
      message: `${spec.name} requires an explicit duration — set to ${durationSec}s.`,
    });
  } else if (durationSec !== -1) {
    if (durationSec < spec.minDurationSec) {
      warnings.push({
        field: 'durationSec',
        code: 'DURATION_CLAMP_MIN',
        severity: 'warning',
        from: `${durationSec}s`,
        to: `${spec.minDurationSec}s`,
        message: `${spec.name} minimum duration is ${spec.minDurationSec}s — clamped up.`,
      });
      durationSec = spec.minDurationSec;
    } else if (durationSec > spec.maxDurationSec) {
      warnings.push({
        field: 'durationSec',
        code: 'DURATION_CLAMP_MAX',
        severity: 'warning',
        from: `${durationSec}s`,
        to: `${spec.maxDurationSec}s`,
        message: `${spec.name} single-pass ceiling is ${spec.maxDurationSec}s — clamped down (use Director for longer videos).`,
      });
      durationSec = spec.maxDurationSec;
    }
  }

  // Media reference cap checks
  const totalImages = firstFrames.length + lastFrames.length + refImages.length;
  if (totalImages > spec.maxImages) {
    blockingErrors.push({
      field: 'references',
      code: 'TOO_MANY_IMAGES',
      severity: 'error',
      message: `${spec.name} accepts at most ${spec.maxImages} image(s); you attached ${totalImages}.`,
    });
  }
  if (refVideos.length > spec.maxVideos) {
    blockingErrors.push({
      field: 'references',
      code: 'TOO_MANY_VIDEOS',
      severity: 'error',
      message: `${spec.name} accepts at most ${spec.maxVideos} reference video(s); you attached ${refVideos.length}.`,
    });
  }
  if (refAudios.length > spec.maxAudio) {
    blockingErrors.push({
      field: 'references',
      code: 'TOO_MANY_AUDIOS',
      severity: 'error',
      message: `${spec.name} accepts at most ${spec.maxAudio} reference audio clip(s); you attached ${refAudios.length}.`,
    });
  }

  const estimatedCost = estimateGenerationCost({
    spec,
    modelId: config.modelId,
    resolution,
    durationSec,
    mode,
    references: refs,
  });

  return {
    providerId: config.id,
    modelId: config.modelId,
    mode,
    durationSec,
    resolution,
    ratio,
    audio,
    dynamicRange,
    outputFormat,
    returnLastFrame: Boolean(spec.supportsReturnLastFrame && req.returnLastFrame),
    watermark: Boolean(spec.supportsWatermark && req.watermark),
    seed: spec.supportsSeed ? req.seed : undefined,
    draftId: req.draftId?.trim() || undefined,
    prompt,
    references: refs,
    warnings,
    blockingErrors,
    estimatedCost,
  };
}
