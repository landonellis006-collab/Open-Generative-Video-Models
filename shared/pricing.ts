import type {
  CostEstimate,
  GenerationMode,
  MediaReference,
  ProviderSpec,
  Resolution,
} from './types.js';

export function estimateGenerationCost(params: {
  spec: ProviderSpec;
  modelId: string;
  resolution: Resolution;
  durationSec: number;
  mode: GenerationMode;
  references: MediaReference[];
}): CostEstimate {
  const { spec, modelId, resolution, durationSec, mode, references } = params;

  const variant = spec.variants.find((v) => v.id === modelId);
  const multiplier = variant?.costMultiplier ?? 1;
  const fallbackRate =
    spec.ratesUsdPerSec[resolution] ??
    spec.ratesUsdPerSec[spec.defaultResolution] ??
    0.1;
  const ratePerSecUsd = Number((fallbackRate * multiplier).toFixed(4));

  const isAuto = durationSec === -1;
  const effectiveDuration = isAuto ? Math.min(10, spec.maxDurationSec) : Math.max(1, durationSec);

  const refVideos = references.filter((r) => r.kind === 'video');
  const rawRefSec = refVideos.reduce((sum, r) => sum + (r.durationSec ?? 5), 0);
  const billableRefVideoSec = spec.referenceVideoBilled ? Math.ceil(rawRefSec) : 0;

  const baseUsd = Number((effectiveDuration * ratePerSecUsd).toFixed(3));
  const refVideoUsd = Number((billableRefVideoSec * ratePerSecUsd).toFixed(3));
  const totalUsd = Number((baseUsd + refVideoUsd).toFixed(3));

  const noteParts: string[] = ['Estimated from Dec 2026 public reference rates'];
  if (isAuto) {
    noteParts.push(`smart duration assumed ~${effectiveDuration}s`);
  }
  if (spec.id === 'kling_4_5' && mode === 'draft_to_final') {
    noteParts.push('1080p promotion billed separately from prior 480p draft');
  } else if (spec.id === 'kling_4_5' && resolution === '480p') {
    noteParts.push('480p Draft rate; later 1080p promotion billed separately');
  }
  if (billableRefVideoSec > 0) {
    noteParts.push(`includes ${billableRefVideoSec}s rounded ref-video input`);
  }
  if (spec.id === 'pixverse_v7') {
    noteParts.push('output audio adds $0 surcharge');
  }

  return {
    currency: 'USD',
    baseUsd,
    refVideoUsd,
    totalUsd,
    ratePerSecUsd,
    billableOutputSec: effectiveDuration,
    billableRefVideoSec,
    isRange: isAuto,
    note: noteParts.join(' · '),
  };
}
