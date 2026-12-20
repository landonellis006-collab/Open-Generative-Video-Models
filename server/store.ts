import fs from 'node:fs';
import path from 'node:path';
import { getDefaultProviderConfigs, isExcludedModel } from '../shared/models.js';
import type { ProviderConfig, Storyboard, VideoJob } from '../shared/types.js';

function getDataDir(): string {
  return process.env.OVS_DATA_DIR?.trim() || path.join(process.cwd(), 'data');
}

function getConfigFile(): string {
  return path.join(getDataDir(), 'config.json');
}

function getJobsFile(): string {
  return path.join(getDataDir(), 'jobs.json');
}

function getStoryboardsFile(): string {
  return path.join(getDataDir(), 'storyboards.json');
}

function ensureDataDir(): void {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonOrFallback<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getStarterStoryboards(): Storyboard[] {
  return [
    {
      id: 'sb_neon_rain_showcase',
      name: 'Midnight Coastal Train — 4-Model Showcase',
      description: 'Chains Seedance 2.6, PixVerse V7, Kling 4.5 Preview, and HappyWan Prime across a 40s sequence with zero LTX 2.5.',
      updatedAt: new Date().toISOString(),
      shots: [
        {
          id: 'shot_1',
          title: 'Establishing Drone Approach',
          providerId: 'seedance_2_6',
          mode: 'text_to_video',
          prompt: 'Sweeping aerial drone tracking shot along a misty Pacific cliffside as a vintage sleeper train with warm glowing windows curves over a stone viaduct at twilight. Ocean surf below, subtle rain haze, anamorphic lens flare, rhythmic rail clatter and distant waves.',
          durationSec: 8,
          resolution: '4k',
          ratio: '21:9',
          audio: true,
          dynamicRange: 'sdr',
          cameraMove: 'Aerial tracking push-in',
        },
        {
          id: 'shot_2',
          title: 'Dining Car Precision Beats',
          providerId: 'pixverse_v7',
          mode: 'text_to_video',
          prompt: '[0.0s] Wide shot inside a timber-paneled dining car glowing with brass table lamps. [3.5s] Cut to a ceramic espresso cup rippling as the train banks smoothly. [7.2s] Rack focus to rain streaking across the window revealing harbor lights outside. Gentle jazz vinyl crackle and distant rain.',
          durationSec: 12,
          resolution: '2k',
          ratio: '21:9',
          audio: true,
          dynamicRange: 'sdr',
          cameraMove: 'Rack focus + slow dolly',
        },
        {
          id: 'shot_3',
          title: 'Platform Farewell (Draft → 1080p)',
          providerId: 'kling_4_5',
          mode: 'text_to_video',
          prompt: 'Slow-motion eye-level shot on a wet coastal station platform. A traveler in a charcoal wool coat catches the train whistle, exhales steam into sodium lamp light, and turns back toward an empty wooden bench as crimson tail lights glide past.',
          durationSec: 10,
          resolution: '480p',
          ratio: '16:9',
          audio: true,
          dynamicRange: 'sdr',
          cameraMove: 'Locked tripod to subtle pan',
        },
        {
          id: 'shot_4',
          title: 'Dawn Horizon Finale (4K HDR)',
          providerId: 'happywan_prime',
          mode: 'text_to_video',
          prompt: 'Seamless continuous shot exiting a mountain tunnel into crisp golden sunrise over mirror-flat alpine water. Sunbeams scatter across frosted glass, seagulls lift off a weathered pier, uplifting cello swell fading into quiet morning wind.',
          durationSec: 10,
          resolution: '4k',
          ratio: 'UHD',
          audio: true,
          dynamicRange: 'hdr',
          cameraMove: 'Forward reveal tilt-up',
        },
      ],
    },
  ];
}

export function loadProviderConfigs(): ProviderConfig[] {
  const defaults = getDefaultProviderConfigs();
  const saved = readJsonOrFallback<ProviderConfig[]>(getConfigFile(), []);
  if (!Array.isArray(saved) || saved.length === 0) {
    return defaults;
  }

  // Merge saved built-ins with any missing defaults, and keep user-defined custom providers.
  // Explicitly strip any excluded model entries.
  const byId = new Map<string, ProviderConfig>();
  for (const cfg of saved) {
    if (!cfg || typeof cfg.id !== 'string') continue;
    if (isExcludedModel(cfg.id) || isExcludedModel(cfg.modelId) || isExcludedModel(cfg.displayName)) {
      continue;
    }
    byId.set(cfg.id, cfg);
  }

  const merged: ProviderConfig[] = defaults.map((def) => {
    const existing = byId.get(def.id);
    if (!existing) return def;
    byId.delete(def.id);
    return {
      ...def,
      ...existing,
      id: def.id,
      builtIn: true,
    };
  });

  // Append custom providers
  for (const custom of byId.values()) {
    if (!custom.builtIn && custom.customSpec) {
      merged.push(custom);
    }
  }

  return merged;
}

export function saveProviderConfigs(configs: ProviderConfig[]): void {
  writeJsonAtomic(getConfigFile(), configs);
}

export function loadJobs(): VideoJob[] {
  const saved = readJsonOrFallback<VideoJob[]>(getJobsFile(), []);
  return Array.isArray(saved) ? saved : [];
}

export function saveJobs(jobs: VideoJob[]): void {
  writeJsonAtomic(getJobsFile(), jobs.slice(0, 200));
}

export function loadStoryboards(): Storyboard[] {
  const saved = readJsonOrFallback<Storyboard[]>(getStoryboardsFile(), []);
  if (!Array.isArray(saved) || saved.length === 0) {
    return getStarterStoryboards();
  }
  return saved;
}

export function saveStoryboards(boards: Storyboard[]): void {
  writeJsonAtomic(getStoryboardsFile(), boards);
}
