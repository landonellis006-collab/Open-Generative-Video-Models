import { isExcludedModel } from '../../shared/models.js';
import type { ProviderConfig } from '../../shared/types.js';
import { createMappedCustomAdapter, customProviderAdapter } from './custom.js';
import { happywanPrimeAdapter } from './happywanPrime.js';
import { kling45Adapter } from './kling45.js';
import { pixverseV7Adapter } from './pixverseV7.js';
import { seedance26Adapter } from './seedance26.js';
import type { VideoProviderAdapter } from './types.js';

export function getAdapterForProvider(config: ProviderConfig): VideoProviderAdapter {
  if (
    isExcludedModel(config.id) ||
    isExcludedModel(config.modelId) ||
    isExcludedModel(config.displayName)
  ) {
    throw new Error('LTX 2.5 is explicitly excluded from Open-Generative-Video-Models.');
  }

  switch (config.id) {
    case 'seedance_2_6':
      return seedance26Adapter;
    case 'happywan_prime':
      return happywanPrimeAdapter;
    case 'kling_4_5':
      return kling45Adapter;
    case 'pixverse_v7':
      return pixverseV7Adapter;
    default:
      if (config.customSpec?.mapping) {
        return createMappedCustomAdapter(config.customSpec.mapping);
      }
      return customProviderAdapter;
  }
}
