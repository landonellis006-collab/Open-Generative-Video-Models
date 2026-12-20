export type BuiltInProviderId =
  | 'seedance_2_6'
  | 'happywan_prime'
  | 'kling_4_5'
  | 'pixverse_v7';

export type ProviderId = BuiltInProviderId | `custom_${string}`;

export type GenerationMode =
  | 'text_to_video'
  | 'image_to_video'
  | 'reference_to_video'
  | 'video_edit'
  | 'video_extend'
  | 'draft_to_final';

export type Resolution = '480p' | '720p' | '1080p' | '2k' | '4k';

export type DynamicRange = 'sdr' | 'hdr';

export type OutputFormat = 'mp4' | 'mov';

export type AuthScheme = 'bearer' | 'raw' | 'custom_prefix';

export interface MediaReference {
  id: string;
  kind: 'image' | 'video' | 'audio';
  role: 'first_frame' | 'last_frame' | 'reference';
  url: string;
  /** Optional duration in seconds for cost estimation (e.g. reference_video) */
  durationSec?: number;
  label?: string;
}

export interface ModelVariant {
  id: string;
  label: string;
  description: string;
  supportedResolutions: Resolution[];
  supportsHdr?: boolean;
  costMultiplier?: number;
}

export interface ProviderSpec {
  id: ProviderId;
  builtIn: boolean;
  name: string;
  vendor: string;
  tagline: string;
  accentColor: string;
  releaseDate: string;
  docsUrl: string;
  defaultEnvVarName: string;
  defaultBaseUrl: string;
  defaultModelId: string;
  variants: ModelVariant[];
  authHeaderName: string;
  authScheme: AuthScheme;
  authPrefix?: string;
  requiresWorkspaceId?: boolean;
  defaultRegion?: string;
  availableRegions?: Array<{ id: string; label: string; hostTemplate: string }>;
  supportedModes: GenerationMode[];
  minDurationSec: number;
  maxDurationSec: number;
  supportsAutoDuration: boolean;
  supportedResolutions: Resolution[];
  defaultResolution: Resolution;
  supportedRatios: string[];
  defaultRatio: string;
  supportsNativeAudio: boolean;
  audioAlwaysOn?: boolean;
  audioDefaultOn?: boolean;
  supportsHdr?: boolean;
  supportsOutputFormat?: boolean;
  supportsReturnLastFrame?: boolean;
  supportsWatermark?: boolean;
  supportsSeed?: boolean;
  supportsTimestamps?: boolean;
  supportsDraftToFinal?: boolean;
  draftWindowDays?: number;
  maxImages: number;
  maxVideos: number;
  maxAudio: number;
  promptLimitNote: string;
  maxPromptChars: number;
  /** USD per second estimates by resolution (public Dec 2026 reference rates) */
  ratesUsdPerSec: Partial<Record<Resolution, number>>;
  referenceVideoBilled?: boolean;
  notes: string[];
  /** Custom REST endpoint templates */
  createPathTemplate?: string;
  pollPathTemplate?: string;
}

export interface CustomMappingConfig {
  createPath: string;
  pollPathTemplate: string;
  bodyPromptField: string;
  bodyModelField: string;
  bodyDurationField: string;
  bodyResolutionField: string;
  bodyRatioField: string;
  bodyAudioField?: string;
  bodyExtraJson?: string;
  responseTaskIdPath: string;
  responseStatusPath: string;
  responseVideoUrlPath: string;
  responseErrorPath?: string;
  successStatuses: string[];
  failedStatuses: string[];
}

export interface ProviderConfig {
  id: ProviderId;
  builtIn: boolean;
  enabled: boolean;
  displayName: string;
  vendor?: string;
  accentColor?: string;
  /** User-chosen environment variable name (e.g. MY_SEEDANCE_TOKEN) */
  envVarName: string;
  modelId: string;
  baseUrl: string;
  region?: string;
  workspaceId?: string;
  authHeaderName: string;
  authScheme: AuthScheme;
  authPrefix?: string;
  /** Only populated for user-defined custom providers */
  customSpec?: {
    minDurationSec: number;
    maxDurationSec: number;
    supportedResolutions: Resolution[];
    supportedRatios: string[];
    supportedModes: GenerationMode[];
    supportsNativeAudio: boolean;
    costPerSecUsd: number;
    mapping: CustomMappingConfig;
  };
}

export interface ProviderStatus extends ProviderConfig {
  keyConfigured: boolean;
  keySource: 'env' | 'session' | 'none';
  spec: ProviderSpec;
}

export interface GenerationRequest {
  providerId: ProviderId;
  mode: GenerationMode;
  prompt: string;
  durationSec: number; // -1 for smart auto where supported
  resolution: Resolution;
  ratio: string;
  audio: boolean;
  dynamicRange: DynamicRange;
  outputFormat: OutputFormat;
  returnLastFrame: boolean;
  watermark: boolean;
  seed?: number;
  draftId?: string;
  draftSourceJobId?: string;
  references: MediaReference[];
  executionMode: 'live' | 'demo';
  notes?: string;
}

export interface CoercionWarning {
  field: string;
  code: string;
  message: string;
  severity: 'info' | 'warning' | 'error';
  from?: string;
  to?: string;
}

export interface NormalizedGenerationPlan {
  providerId: ProviderId;
  modelId: string;
  mode: GenerationMode;
  durationSec: number;
  resolution: Resolution;
  ratio: string;
  audio: boolean;
  dynamicRange: DynamicRange;
  outputFormat: OutputFormat;
  returnLastFrame: boolean;
  watermark: boolean;
  seed?: number;
  draftId?: string;
  prompt: string;
  references: MediaReference[];
  warnings: CoercionWarning[];
  blockingErrors: CoercionWarning[];
  estimatedCost: CostEstimate;
}

export interface CostEstimate {
  currency: 'USD';
  baseUsd: number;
  refVideoUsd: number;
  totalUsd: number;
  ratePerSecUsd: number;
  billableOutputSec: number;
  billableRefVideoSec: number;
  isRange: boolean;
  note: string;
}

export interface BuiltHttpRequest {
  method: 'POST' | 'GET';
  url: string;
  headers: Record<string, string>;
  /** Safe header preview referencing ${ENV_VAR_NAME} instead of raw secrets */
  previewHeaders: Record<string, string>;
  body?: Record<string, unknown>;
  pollUrlTemplate: string;
  curlPreview: string;
}

export type JobStatus = 'queued' | 'processing' | 'succeeded' | 'failed';

export interface VideoJob {
  id: string;
  providerId: ProviderId;
  providerName: string;
  modelId: string;
  mode: GenerationMode;
  executionMode: 'live' | 'demo';
  status: JobStatus;
  progress: number;
  prompt: string;
  durationSec: number;
  resolution: Resolution;
  ratio: string;
  audio: boolean;
  dynamicRange: DynamicRange;
  outputFormat: OutputFormat;
  watermark: boolean;
  references: MediaReference[];
  warnings: CoercionWarning[];
  estimatedCostUsd: number;
  remoteTaskId?: string;
  remoteStatus?: string;
  /** Output ID used for Kling 4.5 Draft -> 1080p Final Cut promotion */
  draftOutputId?: string;
  draftExpiresAt?: string;
  promotedFromJobId?: string;
  videoUrl?: string;
  lastFrameUrl?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  requestPreview?: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: Record<string, unknown>;
  };
}

export interface StoryboardShot {
  id: string;
  title: string;
  providerId: ProviderId;
  mode: GenerationMode;
  prompt: string;
  durationSec: number;
  resolution: Resolution;
  ratio: string;
  audio: boolean;
  dynamicRange: DynamicRange;
  cameraMove?: string;
  lastQueuedJobId?: string;
}

export interface Storyboard {
  id: string;
  name: string;
  description: string;
  shots: StoryboardShot[];
  updatedAt: string;
}
