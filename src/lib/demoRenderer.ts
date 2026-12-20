import { parseTimestampCues } from './timestamps.ts';
import type { VideoJob } from '../../shared/types.ts';

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function ratioToDimensions(ratio: string): { width: number; height: number } {
  const map: Record<string, [number, number]> = {
    '16:9': [854, 480],
    '21:9': [960, 412],
    '9:16': [420, 746],
    '4:3': [720, 540],
    '3:4': [540, 720],
    '1:1': [600, 600],
    '3:2': [780, 520],
    '2:3': [520, 780],
    '9:21': [384, 896],
    UHD: [854, 480],
    DCI: [908, 480],
    adaptive: [854, 480],
  };
  const [w, h] = map[ratio] ?? [854, 480];
  return { width: w, height: h };
}

const PROVIDER_PALETTES: Record<string, [string, string, string]> = {
  seedance_2_6: ['#0c4a6e', '#0369a1', '#38bdf8'],
  happywan_prime: ['#064e3b', '#047857', '#34d399'],
  kling_4_5: ['#78350f', '#b45309', '#f59e0b'],
  pixverse_v7: ['#881337', '#be123c', '#fb7185'],
};

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) {
    lines.push(line.length > 90 ? `${line.slice(0, 87)}…` : line);
  }
  return lines.slice(0, maxLines);
}

/**
 * Generates an unmistakable, playable procedural WebM animation for
 * SIMULATED DEMO mode using Canvas + MediaRecorder so users can test
 * aspect ratios, duration pacing, PixVerse [0.0s] beat cues, and download
 * flow immediately without paid API keys.
 */
export async function renderSimulatedDemoVideo(
  job: VideoJob,
  onProgress?: (pct: number) => void
): Promise<string> {
  const { width, height } = ratioToDimensions(job.ratio);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const palette = PROVIDER_PALETTES[job.providerId] ?? ['#2e1065', '#5b21b6', '#a78bfa'];
  const seed = hashString(`${job.id}:${job.prompt}`);
  const cues = parseTimestampCues(job.prompt);

  // Keep real-time rendering snappy (3.5s–6s actual playback loop) while displaying target duration
  const renderDurationMs = Math.max(3200, Math.min(5500, (job.durationSec > 0 ? job.durationSec : 8) * 450));
  const logicalDurationSec = job.durationSec > 0 ? job.durationSec : 10;

  const particles = Array.from({ length: 34 }, (_, i) => ({
    x: ((seed + i * 73) % 1000) / 1000,
    y: ((seed + i * 197) % 1000) / 1000,
    r: 1.5 + ((seed + i * 31) % 28) / 6,
    speedX: (((seed + i * 17) % 100) / 100 - 0.5) * 0.08,
    speedY: -0.02 - ((seed + i * 13) % 60) / 900,
    alpha: 0.16 + ((seed + i * 41) % 45) / 100,
  }));

  const mimeTypes = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const chosenMime =
    typeof MediaRecorder !== 'undefined'
      ? mimeTypes.find((m) => MediaRecorder.isTypeSupported(m))
      : undefined;

  if (!chosenMime) {
    // Fallback to static animated poster data URL if MediaRecorder unavailable
    drawFrame(ctx, width, height, palette, particles, job, cues, 0.35, logicalDurationSec);
    return canvas.toDataURL('image/png');
  }

  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, { mimeType: chosenMime });
  const chunks: BlobPart[] = [];

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const done = new Promise<string>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: chosenMime });
      resolve(URL.createObjectURL(blob));
    };
  });

  recorder.start();
  const start = performance.now();

  await new Promise<void>((resolve) => {
    const tick = () => {
      const elapsed = performance.now() - start;
      const t = Math.min(1, elapsed / renderDurationMs);
      drawFrame(ctx, width, height, palette, particles, job, cues, t, logicalDurationSec);
      onProgress?.(Math.round(t * 100));
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        recorder.stop();
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });

  return done;
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: [string, string, string],
  particles: Array<{ x: number; y: number; r: number; speedX: number; speedY: number; alpha: number }>,
  job: VideoJob,
  cues: Array<{ timeSec: number; label: string }>,
  t: number,
  logicalDurationSec: number
): void {
  const [dark, mid, bright] = palette;

  // Atmospheric gradient background with smooth camera drift
  const driftX = Math.sin(t * Math.PI * 2) * w * 0.1;
  const driftY = Math.cos(t * Math.PI * 1.5) * h * 0.08;
  const grad = ctx.createRadialGradient(
    w * 0.5 + driftX,
    h * 0.42 + driftY,
    w * 0.05,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.85
  );
  grad.addColorStop(0, mid);
  grad.addColorStop(0.5, dark);
  grad.addColorStop(1, '#06080d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizon light sweep
  const sweepX = -w * 0.25 + t * w * 1.5;
  const beam = ctx.createLinearGradient(sweepX - 180, 0, sweepX + 180, h);
  beam.addColorStop(0, 'rgba(255,255,255,0)');
  beam.addColorStop(0.5, `${bright}22`);
  beam.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 0, w, h);

  // Parallax horizon waves (cinematic silhouette)
  ctx.save();
  ctx.fillStyle = 'rgba(6, 8, 13, 0.52)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 24) {
    const wave =
      Math.sin((x / w) * 4.5 + t * 2.4) * h * 0.04 +
      Math.cos((x / w) * 9.0 - t * 1.4) * h * 0.02;
    ctx.lineTo(x, h * 0.72 + wave);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Bokeh particles
  for (const p of particles) {
    const px = ((p.x + p.speedX * t * 4) % 1 + 1) % 1;
    const py = ((p.y + p.speedY * t * 4) % 1 + 1) % 1;
    ctx.beginPath();
    ctx.arc(px * w, py * h, p.r, 0, Math.PI * 2);
    ctx.fillStyle = `${bright}${Math.round(p.alpha * 255)
      .toString(16)
      .padStart(2, '0')}`;
    ctx.fill();
  }

  // Subtle letterbox viewfinder marks
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  const pad = 18;
  const arm = 16;
  ctx.beginPath();
  ctx.moveTo(pad, pad + arm);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + arm, pad);
  ctx.moveTo(w - pad - arm, pad);
  ctx.lineTo(w - pad, pad);
  ctx.lineTo(w - pad, pad + arm);
  ctx.moveTo(pad, h - pad - arm);
  ctx.lineTo(pad, h - pad);
  ctx.lineTo(pad + arm, h - pad);
  ctx.moveTo(w - pad - arm, h - pad);
  ctx.lineTo(w - pad, h - pad);
  ctx.lineTo(w - pad, h - pad - arm);
  ctx.stroke();

  // Unmistakable top-left SIMULATED DEMO badge
  const badgeText = 'SIMULATED DEMO PREVIEW · NO API KEY USED';
  ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
  const bw = ctx.measureText(badgeText).width + 20;
  ctx.fillStyle = 'rgba(9, 11, 16, 0.78)';
  ctx.fillRect(pad + 10, pad + 8, bw, 24);
  ctx.strokeStyle = bright;
  ctx.lineWidth = 1;
  ctx.strokeRect(pad + 10, pad + 8, bw, 24);
  ctx.fillStyle = bright;
  ctx.fillText(badgeText, pad + 20, pad + 24);

  // Top-right spec telemetry
  const specText = `${job.resolution.toUpperCase()}${job.dynamicRange === 'hdr' ? ' HDR' : ''} · ${job.ratio} · ${logicalDurationSec}s`;
  const sw = ctx.measureText(specText).width;
  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.fillText(specText, w - pad - 12 - sw, pad + 24);

  // Center prompt / active timestamp cue
  const simSec = t * logicalDurationSec;
  let activeCaption = job.prompt || 'Kling 4.5 1080p Final Cut Promotion';
  let cueBadge = '';
  if (cues.length > 0) {
    const active = [...cues].reverse().find((c) => simSec >= c.timeSec) ?? cues[0];
    activeCaption = active.label;
    cueBadge = `[${active.timeSec.toFixed(1)}s] BEAT`;
  }

  ctx.textAlign = 'center';
  if (cueBadge) {
    ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace';
    ctx.fillStyle = bright;
    ctx.fillText(cueBadge, w / 2, h * 0.42);
  }

  ctx.font = `600 ${Math.max(15, Math.min(22, Math.floor(w / 34)))}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  const lines = wrapText(ctx, activeCaption, w * 0.78, 3);
  const startY = h * 0.5 - ((lines.length - 1) * 26) / 2;
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, w / 2, startY + idx * 28);
  });

  // Bottom provider line + progress bar
  ctx.textAlign = 'left';
  ctx.font = '500 12px ui-monospace, SFMono-Regular, monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.fillText(`${job.providerName} (${job.modelId})`, pad + 10, h - pad - 20);

  ctx.textAlign = 'right';
  ctx.fillText(`${simSec.toFixed(1)}s / ${logicalDurationSec.toFixed(1)}s`, w - pad - 10, h - pad - 20);

  const barX = pad + 10;
  const barW = w - (pad + 10) * 2;
  const barY = h - pad - 10;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(barX, barY, barW, 4);
  ctx.fillStyle = bright;
  ctx.fillRect(barX, barY, barW * t, 4);
  ctx.textAlign = 'left';
}
