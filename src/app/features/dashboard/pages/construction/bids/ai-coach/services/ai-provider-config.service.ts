import { Injectable } from '@angular/core';
import { EstimatorConfig } from '../models/estimator.types';

export interface ProviderSelection {
  provider: 'openai' | 'groq';
  model?: string;
  openAiModel: string;
  groqModel: string;
  endpoint?: string;
  maxTokens: number;
  seed: number;
}

@Injectable({ providedIn: 'root' })
export class AiProviderConfigService {
  resolve(selection: ProviderSelection): EstimatorConfig {
    return {
      provider: selection.provider,
      model: selection.model || (selection.provider === 'openai' ? selection.openAiModel : selection.groqModel),
      endpoint: selection.endpoint,
      maxTokens: selection.maxTokens,
      seed: selection.seed,
    };
  }
}
