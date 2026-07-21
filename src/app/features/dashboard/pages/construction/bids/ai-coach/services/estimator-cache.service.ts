import { Injectable } from '@angular/core';
import { AiEstimate, EstimatorConfig } from '../models/estimator.types';

const CACHE_VERSION = 'hvac-inventory-v3';

export interface CachedExtraction {
  takeoff: AiEstimate;
  aiReadings: AiEstimate[];
}

@Injectable({ providedIn: 'root' })
export class EstimatorCacheService {
  async extractionKey(file: File, scope: string[], config: EstimatorConfig, location: string): Promise<string> {
    const fileHash = await this.sha256(await file.arrayBuffer());
    const context = JSON.stringify({
      version: CACHE_VERSION,
      fileHash,
      provider: config.provider,
      model: config.model,
      seed: config.seed,
      location,
      scope,
    });
    return `ibider:${CACHE_VERSION}:${await this.sha256(new TextEncoder().encode(context))}`;
  }

  readExtraction(key: string): CachedExtraction | undefined {
    return this.read<CachedExtraction>(key);
  }

  readSheet(key: string): AiEstimate | undefined {
    return this.read<AiEstimate>(key);
  }

  writeSheet(key: string, value: AiEstimate): boolean {
    return this.write(key, value);
  }

  writeExtraction(key: string, value: CachedExtraction): boolean {
    const compact = (estimate: AiEstimate): AiEstimate => ({
      ...estimate,
      sheets: estimate.sheets?.map(({ extracted_text, ...sheet }) => sheet),
    });

    return this.write(key, {
      takeoff: compact(value.takeoff),
      aiReadings: value.aiReadings.map(compact),
    });
  }

  private read<T>(key: string): T | undefined {
    try {
      const value = localStorage.getItem(key);
      return value ? (JSON.parse(value) as T) : undefined;
    } catch {
      return undefined;
    }
  }

  private write(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  private async sha256(value: BufferSource): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', value);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }
}
