import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BUILT_IN_PROVIDER_ORDER,
  BUILT_IN_SPECS,
  getDefaultProviderConfigs,
  isExcludedModel,
} from '../shared/models.js';
import {
  calculateKlingPromptLoad,
  normalizeGenerationRequest,
  validateEnvVarName,
} from '../shared/validation.js';
import { getAdapterForProvider } from '../server/adapters/registry.js';
import { generateEnvExample } from '../server/env.js';
import { splitConceptIntoStoryboardShots } from '../src/lib/timestamps.js';
import type { GenerationRequest, ProviderConfig } from '../shared/types.js';

function baseReq(overrides: Partial<GenerationRequest>): GenerationRequest {
  return {
    providerId: 'seedance_2_6',
    mode: 'text_to_video',
    prompt: 'A quiet coastal lighthouse at twilight with crashing waves.',
    durationSec: 10,
    resolution: '1080p',
    ratio: '16:9',
    audio: true,
    dynamicRange: 'sdr',
    outputFormat: 'mp4',
    returnLastFrame: false,
    watermark: false,
    references: [],
    executionMode: 'live',
    ...overrides,
  };
}

describe('Zero LTX 2.5 policy & built-in registry', () => {
  it('registers exactly the 4 requested flagship engines with zero LTX 2.5', () => {
    assert.deepEqual(BUILT_IN_PROVIDER_ORDER, [
      'seedance_2_6',
      'happywan_prime',
      'kling_4_5',
      'pixverse_v7',
    ]);
    for (const id of BUILT_IN_PROVIDER_ORDER) {
      const spec = BUILT_IN_SPECS[id];
      assert.equal(isExcludedModel(spec.name), false);
      assert.equal(isExcludedModel(spec.defaultModelId), false);
      assert.equal(spec.name.toLowerCase().includes('ltx'), false);
    }
  });

  it('rejects LTX 2.5 in validation and adapter registry', () => {
    assert.equal(isExcludedModel('LTX 2.5'), true);
    assert.equal(isExcludedModel('ltx-2.5-pro'), true);
    const badCfg: ProviderConfig = {
      id: 'custom_ltx',
      builtIn: false,
      enabled: true,
      displayName: 'LTX 2.5 Test',
      envVarName: 'MY_KEY',
      modelId: 'ltx-2.5',
      baseUrl: 'https://api.example.com',
      authHeaderName: 'Authorization',
      authScheme: 'bearer',
    };
    const plan = normalizeGenerationRequest(baseReq({ providerId: 'custom_ltx' }), badCfg);
    assert.ok(plan.blockingErrors.some((e) => e.code === 'EXCLUDED_MODEL'));
    assert.throws(() => getAdapterForProvider(badCfg), /excluded/i);
  });
});

describe('Custom API key environment variable naming', () => {
  it('accepts valid UPPER_SNAKE_CASE names and rejects unsafe/reserved ones', () => {
    assert.equal(validateEnvVarName('MY_SEEDANCE_TOKEN').valid, true);
    assert.equal(validateEnvVarName('STUDIO_KLING_KEY_2').valid, true);
    assert.equal(validateEnvVarName('lowercase_key').valid, false);
    assert.equal(validateEnvVarName('1_BAD_START').valid, false);
    assert.equal(validateEnvVarName('PATH').valid, false);
    assert.equal(validateEnvVarName('NODE_OPTIONS').valid, false);
    assert.equal(validateEnvVarName('GITHUB_TOKEN').valid, false);
  });

  it('uses user-renamed env vars in cURL preview and .env.example without leaking secrets', () => {
    const configs = getDefaultProviderConfigs();
    configs[0].envVarName = 'MY_PERSONAL_SEEDANCE_SECRET';
    const plan = normalizeGenerationRequest(baseReq({ providerId: 'seedance_2_6' }), configs[0]);
    const adapter = getAdapterForProvider(configs[0]);
    const built = adapter.buildCreateRequest(plan, configs[0], 'super-secret-value-xyz');

    assert.equal(built.headers.Authorization, 'Bearer super-secret-value-xyz');
    assert.equal(built.previewHeaders.Authorization, 'Bearer ${MY_PERSONAL_SEEDANCE_SECRET}');
    assert.ok(built.curlPreview.includes('${MY_PERSONAL_SEEDANCE_SECRET}'));
    assert.ok(!built.curlPreview.includes('super-secret-value-xyz'));

    const envText = generateEnvExample(configs);
    assert.ok(envText.includes('MY_PERSONAL_SEEDANCE_SECRET='));
  });
});

describe('Seedance 2.6 adapter & normalization', () => {
  const cfg = getDefaultProviderConfigs().find((c) => c.id === 'seedance_2_6')!;

  it('auto-upgrades discontinued 480p to 720p and forces adaptive ratio on first_frame I2V', () => {
    const plan = normalizeGenerationRequest(
      baseReq({
        providerId: 'seedance_2_6',
        mode: 'image_to_video',
        resolution: '480p',
        ratio: '16:9',
        references: [
          {
            id: 'r1',
            kind: 'image',
            role: 'first_frame',
            url: 'https://example.com/frame1.png',
          },
        ],
      }),
      cfg
    );
    assert.equal(plan.resolution, '720p');
    assert.equal(plan.ratio, 'adaptive');
    assert.ok(plan.warnings.some((w) => w.code === 'SEEDANCE_480P_UPGRADED'));
    assert.ok(plan.warnings.some((w) => w.code === 'SEEDANCE_I2V_ADAPTIVE'));

    const built = getAdapterForProvider(cfg).buildCreateRequest(plan, cfg, null);
    assert.equal(built.url, 'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks');
    assert.equal(built.body?.model, 'dreamina-seedance-2-6-261215');
    assert.equal(built.body?.resolution, '720p');
  });

  it('parses ModelArk task creation and polling responses', () => {
    const adapter = getAdapterForProvider(cfg);
    const created = adapter.parseCreateResponse({ id: 'cgt-20261220-abc' }, 200);
    assert.equal(created.remoteTaskId, 'cgt-20261220-abc');

    const polled = adapter.parsePollResponse(
      { status: 'succeeded', content: { video_url: 'https://cdn.example.com/seed.mp4' } },
      200
    );
    assert.equal(polled.status, 'succeeded');
    assert.equal(polled.videoUrl, 'https://cdn.example.com/seed.mp4');
  });
});

describe('HappyWan Prime adapter & normalization', () => {
  const cfg: ProviderConfig = {
    ...getDefaultProviderConfigs().find((c) => c.id === 'happywan_prime')!,
    workspaceId: 'ws-demo-99',
  };

  it('resolves workspace host, enforces X-DashScope-Async: enable, and handles 4K HDR mp4 rule', () => {
    const plan = normalizeGenerationRequest(
      baseReq({
        providerId: 'happywan_prime',
        resolution: '4k',
        dynamicRange: 'hdr',
        outputFormat: 'mov',
        ratio: 'UHD',
      }),
      cfg
    );
    assert.equal(plan.outputFormat, 'mp4');
    assert.equal(plan.dynamicRange, 'hdr');
    assert.ok(plan.warnings.some((w) => w.code === 'HAPPYWAN_4K_MP4'));

    const built = getAdapterForProvider(cfg).buildCreateRequest(plan, cfg, null);
    assert.equal(
      built.url,
      'https://ws-demo-99.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis'
    );
    assert.equal(built.headers['X-DashScope-Async'], 'enable');
    assert.equal((built.body?.parameters as Record<string, unknown>)?.resolution, '4K');
    assert.equal((built.body?.parameters as Record<string, unknown>)?.dynamic_range, 'hdr');
  });

  it('blocks mixing first_frame with reference_image and enforces edit auto settings', () => {
    const mixed = normalizeGenerationRequest(
      baseReq({
        providerId: 'happywan_prime',
        references: [
          { id: '1', kind: 'image', role: 'first_frame', url: 'https://example.com/a.png' },
          { id: '2', kind: 'image', role: 'reference', url: 'https://example.com/b.png' },
        ],
      }),
      cfg
    );
    assert.ok(mixed.blockingErrors.some((e) => e.code === 'HAPPYWAN_MUTUAL_EXCLUSION'));

    const editPlan = normalizeGenerationRequest(
      baseReq({
        providerId: 'happywan_prime',
        mode: 'video_edit',
        durationSec: 12,
        ratio: '16:9',
        references: [{ id: 'v1', kind: 'video', role: 'reference', url: 'https://example.com/src.mp4' }],
      }),
      cfg
    );
    assert.equal(editPlan.durationSec, -1);
    assert.equal(editPlan.ratio, 'adaptive');
  });
});

describe('Kling 4.5 Preview adapter & Draft → 1080p workflow', () => {
  const cfg = getDefaultProviderConfigs().find((c) => c.id === 'kling_4_5')!;

  it('maps 720p to 1080p and checks weighted prompt formula', () => {
    const plan = normalizeGenerationRequest(
      baseReq({ providerId: 'kling_4_5', resolution: '720p', audio: false }),
      cfg
    );
    assert.equal(plan.resolution, '1080p');
    assert.equal(plan.audio, true);
    assert.ok(plan.warnings.some((w) => w.code === 'KLING_720P_MAPPED'));

    const over = calculateKlingPromptLoad('你'.repeat(23000));
    assert.equal(over.withinLimit, false);
  });

  it('builds /draft-to-video/kling-4.5-preview request and parses draft outputs[].id', () => {
    const adapter = getAdapterForProvider(cfg);
    const polled = adapter.parsePollResponse(
      {
        data: [
          {
            status: 'succeeded',
            outputs: [
              {
                id: '959936926239691806',
                url: 'https://cdn.example.com/draft480.mp4',
                expires_at: '2027-01-03T00:00:00Z',
              },
            ],
          },
        ],
      },
      200
    );
    assert.equal(polled.draftOutputId, '959936926239691806');

    const promotePlan = normalizeGenerationRequest(
      baseReq({
        providerId: 'kling_4_5',
        mode: 'draft_to_final',
        resolution: '1080p',
        draftId: polled.draftOutputId,
      }),
      cfg
    );
    const built = adapter.buildCreateRequest(promotePlan, cfg, null);
    assert.equal(built.url, 'https://api-singapore.klingai.com/draft-to-video/kling-4.5-preview');
    assert.equal(built.body?.draft_id, '959936926239691806');
  });
});

describe('PixVerse V7 adapter', () => {
  const cfg = getDefaultProviderConfigs().find((c) => c.id === 'pixverse_v7')!;

  it('sends API-KEY + fresh UUID v4 Ai-trace-id on every request and maps 4k -> 2k', () => {
    const adapter = getAdapterForProvider(cfg);
    const plan = normalizeGenerationRequest(
      baseReq({
        providerId: 'pixverse_v7',
        resolution: '4k',
        durationSec: 12,
        references: [
          { id: 'v1', kind: 'video', role: 'reference', url: 'https://example.com/c1.mp4', durationSec: 2.2 },
          { id: 'v2', kind: 'video', role: 'reference', url: 'https://example.com/c2.mp4', durationSec: 3.3 },
        ],
      }),
      cfg
    );
    assert.equal(plan.resolution, '2k');
    assert.equal(plan.estimatedCost.billableRefVideoSec, 6); // ceil(2.2 + 3.3) = 6

    const req1 = adapter.buildCreateRequest(plan, cfg, null);
    const req2 = adapter.buildCreateRequest(plan, cfg, null);
    assert.ok(req1.headers['Ai-trace-id']);
    assert.notEqual(req1.headers['Ai-trace-id'], req2.headers['Ai-trace-id']);
    assert.equal(req1.previewHeaders['API-KEY'], '${PIXVERSE_API_KEY}');

    assert.equal(adapter.parsePollResponse({ ErrCode: 0, Resp: { status: 1, url: 'https://cdn.example.com/v7.mp4' } }, 200).status, 'succeeded');
    assert.equal(adapter.parsePollResponse({ ErrCode: 0, Resp: { status: 5 } }, 200).status, 'processing');
    assert.equal(adapter.parsePollResponse({ ErrCode: 0, Resp: { status: 7 } }, 200).status, 'failed');
    assert.equal(adapter.parsePollResponse({ ErrCode: 0, Resp: { status: 8 } }, 200).status, 'failed');
  });
});

describe('Custom provider adapter & local beat splitter', () => {
  it('supports custom endpoint paths, auth header, and nested dot-path parsing', () => {
    const customCfg: ProviderConfig = {
      id: 'custom_gateway1',
      builtIn: false,
      enabled: true,
      displayName: 'My Custom Studio',
      envVarName: 'MY_CUSTOM_GATEWAY_TOKEN',
      modelId: 'cinema-alpha',
      baseUrl: 'https://video.my-studio.example',
      authHeaderName: 'X-Studio-Key',
      authScheme: 'raw',
      customSpec: {
        minDurationSec: 2,
        maxDurationSec: 20,
        supportedResolutions: ['720p', '1080p'],
        supportedRatios: ['16:9', '9:16'],
        supportedModes: ['text_to_video'],
        supportsNativeAudio: true,
        costPerSecUsd: 0.05,
        mapping: {
          createPath: '/api/render',
          pollPathTemplate: '/api/render/{taskId}',
          bodyPromptField: 'input.text',
          bodyModelField: 'engine',
          bodyDurationField: 'seconds',
          bodyResolutionField: 'size',
          bodyRatioField: 'aspect',
          responseTaskIdPath: 'meta.jobId',
          responseStatusPath: 'meta.state',
          responseVideoUrlPath: 'result.mp4Url',
          successStatuses: ['ready'],
          failedStatuses: ['broken'],
        },
      },
    };
    const plan = normalizeGenerationRequest(baseReq({ providerId: customCfg.id }), customCfg);
    const adapter = getAdapterForProvider(customCfg);
    const built = adapter.buildCreateRequest(plan, customCfg, null);
    assert.equal(built.url, 'https://video.my-studio.example/api/render');
    assert.equal(built.previewHeaders['X-Studio-Key'], '${MY_CUSTOM_GATEWAY_TOKEN}');
    assert.equal((built.body?.input as Record<string, unknown>)?.text, plan.prompt);

    assert.equal(adapter.parseCreateResponse({ meta: { jobId: 'j-42' } }, 202).remoteTaskId, 'j-42');
    const done = adapter.parsePollResponse(
      { meta: { state: 'ready' }, result: { mp4Url: 'https://video.my-studio.example/out.mp4' } },
      200
    );
    assert.equal(done.status, 'succeeded');
    assert.equal(done.videoUrl, 'https://video.my-studio.example/out.mp4');
  });

  it('splits concepts into multi-model shots including PixVerse [0.0s] cues', () => {
    const shots = splitConceptIntoStoryboardShots({
      concept: 'A glass submarine glides over hydrothermal vents',
      totalDurationSec: 40,
      ratio: '16:9',
      availableProviderIds: ['seedance_2_6', 'pixverse_v7', 'kling_4_5', 'happywan_prime'],
    });
    assert.ok(shots.length >= 3);
    assert.ok(shots.some((s) => s.providerId === 'pixverse_v7' && s.prompt.includes('[0.0s]')));
    assert.ok(shots.every((s) => !s.providerId.toLowerCase().includes('ltx')));
  });
});
