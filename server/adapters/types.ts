import type {
  BuiltHttpRequest,
  JobStatus,
  NormalizedGenerationPlan,
  ProviderConfig,
} from '../../shared/types.js';

export interface ParsedCreateResult {
  remoteTaskId?: string;
  remoteStatus?: string;
  errorMessage?: string;
}

export interface ParsedPollResult {
  status: JobStatus;
  remoteStatus: string;
  progress: number;
  videoUrl?: string;
  lastFrameUrl?: string;
  draftOutputId?: string;
  draftExpiresAt?: string;
  errorMessage?: string;
}

export interface VideoProviderAdapter {
  buildCreateRequest(
    plan: NormalizedGenerationPlan,
    config: ProviderConfig,
    apiKey: string | null
  ): BuiltHttpRequest;

  parseCreateResponse(data: unknown, httpStatus: number): ParsedCreateResult;

  buildPollRequest(
    remoteTaskId: string,
    config: ProviderConfig,
    apiKey: string | null
  ): BuiltHttpRequest;

  parsePollResponse(data: unknown, httpStatus: number): ParsedPollResult;
}
