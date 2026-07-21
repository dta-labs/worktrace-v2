import { Injectable } from '@angular/core';
import { getApp } from 'firebase/app';
import { Functions, getFunctions, httpsCallable } from 'firebase/functions';
import { AiEstimate, EstimatorConfig } from '../models/estimator.types';

interface AnalyzeHvacAiRequest {
  images: string[];
  prompt: string;
  config: EstimatorConfig;
}

interface AnalyzeHvacAiResponse {
  result: AiEstimate;
}

@Injectable({ providedIn: 'root' })
export class AiEstimatorProxyService {
  private readonly functions: Functions;

  constructor() {
    this.functions = getFunctions(getApp(), 'us-central1');
  }

  async estimate(images: string | string[], prompt: string, config: EstimatorConfig): Promise<AiEstimate> {
    const payload: AnalyzeHvacAiRequest = {
      images: (Array.isArray(images) ? images : [images]).slice(0, 5),
      prompt,
      config: {
        provider: config.provider ?? 'groq',
        model: config.model,
        endpoint: config.endpoint,
        maxTokens: config.maxTokens,
        seed: config.seed,
      },
    };

    const fn = httpsCallable<AnalyzeHvacAiRequest, AnalyzeHvacAiResponse>(this.functions, 'analyzeHvacPlanAi');
    const response = await fn(payload);
    return response.data.result;
  }
}
