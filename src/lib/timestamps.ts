import type { ProviderId, StoryboardShot } from '../../shared/types.ts';

export interface TimestampCue {
  timeSec: number;
  label: string;
}

/**
 * Parses PixVerse V7 0.1s timing cues like `[0.0s]`, `[3.5s]`, or `[12.8s]`.
 */
export function parseTimestampCues(prompt: string): TimestampCue[] {
  const re = /\[(\d+(?:\.\d+)?)s\]\s*([^\[]*)/g;
  const cues: TimestampCue[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(prompt)) !== null) {
    const timeSec = Number(match[1]);
    const label = match[2].trim();
    if (Number.isFinite(timeSec) && label) {
      cues.push({ timeSec, label: label.slice(0, 120) });
    }
  }
  return cues.sort((a, b) => a.timeSec - b.timeSec);
}

export function formatCueTag(sec: number): string {
  return `[${sec.toFixed(1)}s]`;
}

const CAMERA_MOVES = [
  'Aerial tracking push-in',
  'Slow dolly forward',
  'Hand-held intimate pan',
  'Locked macro rack focus',
  'Steadicam orbit reveal',
  'Wide crane tilt-up',
];

/**
 * Deterministic, free local beat splitter — requires zero external LLM API key.
 * Splits a concept sentence into multi-shot segments distributed across the
 * studio's 4 flagship models (never LTX 2.5).
 */
export function splitConceptIntoStoryboardShots(params: {
  concept: string;
  totalDurationSec: number;
  ratio: string;
  availableProviderIds: ProviderId[];
}): StoryboardShot[] {
  const cleaned = params.concept.trim();
  if (!cleaned) return [];

  const pool =
    params.availableProviderIds.length > 0
      ? params.availableProviderIds
      : (['seedance_2_6', 'pixverse_v7', 'kling_4_5', 'happywan_prime'] as ProviderId[]);

  const segmentTarget = params.totalDurationSec <= 20 ? 6 : params.totalDurationSec <= 45 ? 10 : 12;
  const shotCount = Math.max(2, Math.min(8, Math.round(params.totalDurationSec / segmentTarget)));
  const baseDur = Math.max(4, Math.floor(params.totalDurationSec / shotCount));
  const phases = [
    {
      title: 'Opening Establishing Beat',
      dir: 'Establish atmosphere, environment scale, lighting mood, and main subject silhouette.',
    },
    {
      title: 'Subject Introduction & Motion',
      dir: 'Close in on protagonist action, textures, and ambient sound design.',
    },
    {
      title: 'Mid-Sequence Momentum',
      dir: 'Dynamic visual transition with layered depth, camera movement, and natural rhythm.',
    },
    {
      title: 'Key Climax Moment',
      dir: 'Peak emotional or visual spectacle with crisp focal contrast and dramatic framing.',
    },
    {
      title: 'Aftermath & Breather',
      dir: 'Slow the tempo, hold on subtle environmental detail, lingering light rays.',
    },
    {
      title: 'Final Resolution Shot',
      dir: 'Pull back cleanly to resolve the arc with balanced composition and fading ambiance.',
    },
    {
      title: 'Epilogue Texture',
      dir: 'Quiet closing visual callback with gentle particle motion.',
    },
    {
      title: 'End Card Hold',
      dir: 'Steady wide horizon with crisp atmospheric depth.',
    },
  ];

  const shots: StoryboardShot[] = [];
  for (let i = 0; i < shotCount; i++) {
    const providerId = pool[i % pool.length];
    const phase = phases[i % phases.length];
    const cameraMove = CAMERA_MOVES[i % CAMERA_MOVES.length];
    const duration =
      i === shotCount - 1
        ? Math.max(4, params.totalDurationSec - baseDur * (shotCount - 1))
        : baseDur;

    const isPixverse = providerId === 'pixverse_v7';
    const isKling = providerId === 'kling_4_5';
    const isHappywan = providerId === 'happywan_prime';
    const isSeedance = providerId === 'seedance_2_6';

    const promptBody = isPixverse
      ? `[0.0s] ${cameraMove}: ${cleaned}. [2.5s] ${phase.dir} [${Math.max(4, duration - 2).toFixed(1)}s] Hold on key visual detail with crisp native audio.`
      : `${cameraMove}. ${cleaned}. ${phase.dir} Cohesive color grading, natural lighting, authentic ambient sound.`;

    const resolution = isKling
      ? '480p' // showcase draft-first workflow
      : isPixverse
      ? '2k'
      : isSeedance || isHappywan
      ? '1080p'
      : '720p';

    shots.push({
      id: `shot_${Date.now()}_${i + 1}`,
      title: `Shot ${i + 1}: ${phase.title}`,
      providerId,
      mode: 'text_to_video',
      prompt: promptBody,
      durationSec: Math.min(duration, isSeedance ? 30 : 45),
      resolution,
      ratio: params.ratio,
      audio: true,
      dynamicRange: 'sdr',
      cameraMove,
    });
  }
  return shots;
}
