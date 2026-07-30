import { Injectable } from '@angular/core';
import { EstimatorConfig } from '../models/estimator.types';

export interface ProviderSelection {
  apiKey?: string;
  openAiApiKey?: string;
  groqApiKey?: string;
  model?: string;
  openAiModel: string;
  groqModel: string;
  endpoint?: string;
  maxTokens: number;
  seed: number;
}

@Injectable({ providedIn: 'root' })
export class AiProviderConfigService {
  private readonly groqVisionFallback = 'meta-llama/llama-4-scout-17b-16e-instruct';
  private latestGroqModel?: string;

  resolve(selection: ProviderSelection): EstimatorConfig | undefined {
    const openAiKey = selection.openAiApiKey?.trim() || this.storedKey('OPENAI_API_KEY');
    if (openAiKey) return this.config('openai', openAiKey, selection.model || selection.openAiModel, selection);

    const groqKey = selection.groqApiKey?.trim() || selection.apiKey?.trim() || this.storedKey('GROQ_API_KEY');
    if (groqKey) return this.config('groq', groqKey, selection.model || selection.groqModel, selection);
    return undefined;
  }

  resolveGroq(selection: ProviderSelection): EstimatorConfig | undefined {
    const groqKey = selection.groqApiKey?.trim() || selection.apiKey?.trim() || this.storedKey('GROQ_API_KEY');
    return groqKey ? this.config('groq', groqKey, selection.groqModel, selection) : undefined;
  }

  async withLatestAvailableModel(config: EstimatorConfig): Promise<EstimatorConfig> {
    if (config.provider !== 'groq' || !config.apiKey) return config;
    const chatEndpoint = config.endpoint ?? 'https://api.groq.com/openai/v1/chat/completions';
    const modelsEndpoint = chatEndpoint.replace(/\/chat\/completions\/?$/i, '/models');
    try {
      const response = await fetch(modelsEndpoint, {
        headers: { Authorization: `Bearer ${config.apiKey}` },
      });
      if (!response.ok) return { ...config, model: config.model || this.groqVisionFallback };

      const payload = await response.json();
      const models = (Array.isArray(payload?.data) ? payload.data : [])
        .filter((model: Record<string, unknown>) => model['active'] !== false && this.supportsVision(model))
        .sort((left: Record<string, unknown>, right: Record<string, unknown>) =>
          Number(right['created'] ?? 0) - Number(left['created'] ?? 0) || String(right['id']).localeCompare(String(left['id'])));
      const requestedModel = String(config.model ?? '').trim();
      if (requestedModel && models.some((model: Record<string, unknown>) => String(model['id']) === requestedModel)) {
        return config;
      }
      if (this.latestGroqModel && models.some((model: Record<string, unknown>) => String(model['id']) === this.latestGroqModel)) {
        return { ...config, model: this.latestGroqModel };
      }
      const selected = String(models[0]?.['id'] ?? '');
      this.latestGroqModel = selected || this.groqVisionFallback;
      return { ...config, model: this.latestGroqModel };
    } catch {
      return { ...config, model: config.model || this.groqVisionFallback };
    }
  }

  private supportsVision(model: Record<string, unknown>): boolean {
    const id = String(model['id'] ?? '').toLowerCase();
    const metadata = JSON.stringify(model).toLowerCase();
    return metadata.includes('image') || /(?:vision|\bvl\b|qwen3\.6|llama-4-(?:scout|maverick))/.test(id);
  }

  private storedKey(name: string): string | undefined {
    return localStorage.getItem(name)?.trim() || undefined;
  }

  private config(provider: 'openai' | 'groq', apiKey: string, model: string, selection: ProviderSelection): EstimatorConfig {
    return { provider, apiKey, model, endpoint: selection.endpoint, maxTokens: selection.maxTokens, seed: selection.seed };
  }
}
