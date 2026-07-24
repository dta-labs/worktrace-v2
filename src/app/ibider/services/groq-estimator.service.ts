import { Injectable } from '@angular/core';
import { AiEstimate, EstimatorConfig } from '../models/estimator.types';

@Injectable({ providedIn: 'root' })
export class AiEstimatorService {
  async estimate(image: string | string[], prompt: string, config: EstimatorConfig): Promise<AiEstimate> {
    const provider = config.provider ?? 'groq';
    const providerName = provider === 'openai' ? 'OpenAI' : 'Groq';
    if (!config.apiKey) throw new Error(`Proporciona una API key de ${providerName}.`);
    const images = (Array.isArray(image) ? image : [image]).slice(0, provider === 'groq' ? 1 : 5);
    const messages = [{ role: 'user', content: [
      ...images.map(url => ({ type: 'image_url', image_url: { url, detail: provider === 'groq' ? 'low' : 'high' } })),
      { type: 'text', text: prompt },
    ] }];
    const groqModel = config.model ?? 'meta-llama/llama-4-scout-17b-16e-instruct';
    const isQwen = /(?:^|\/)qwen/i.test(groqModel);
    const body: Record<string, unknown> = provider === 'openai'
      ? {
          model: config.model ?? 'gpt-5.4',
          seed: config.seed ?? 24012026,
          max_completion_tokens: config.maxTokens ?? 2600,
          response_format: { type: 'json_object' },
          messages,
        }
      : {
          model: groqModel,
          temperature: 0,
          seed: config.seed ?? 24012026,
          ...(isQwen ? { reasoning_effort: 'none', reasoning_format: 'hidden' } : {}),
          response_format: { type: 'json_object' },
          // Keep the reserved output below the base Groq TPM budget. Larger
          // responses fall back to focused regions instead of reserving more.
          max_tokens: Math.min(config.maxTokens ?? 900, 900),
          messages,
        };

    const defaultEndpoint = provider === 'openai'
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://api.groq.com/openai/v1/chat/completions';
    const request = (requestBody: Record<string, unknown>) => fetch(config.endpoint ?? defaultEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify(requestBody),
    });
    let response = await request(body);
    let payload = response.ok ? null : await response.json().catch(() => null);

    if (!response.ok) {
      const apiError = payload?.error;
      const message = apiError?.message ?? JSON.stringify(payload) ?? 'Sin detalle en la respuesta.';
      const code = apiError?.code || apiError?.type;
      const retryAfter = response.headers.get('retry-after');
      const resetTokens = response.headers.get('x-ratelimit-reset-tokens');
      const context = `${providerName} · ${config.model ?? 'modelo no especificado'} · HTTP ${response.status}`;
      const detail = `${context}${code ? ` · ${code}` : ''}: ${message}${retryAfter ? ` (Retry-After: ${retryAfter}s)` : ''}${resetTokens ? ` (Token-Reset: ${resetTokens})` : ''}`;
      if (response.status === 429 || (response.status === 413 && /rate_limit_exceeded/i.test(String(code ?? '')))) {
        throw new Error(`AI_RATE_LIMIT: ${detail}`);
      }
      throw new Error(detail);
    }

    const completion = await response.json();
    const text = completion.choices?.[0]?.message?.content;
    try {
      return {
        ...this.parseAiEstimate(text, providerName),
        api_usage: {
          ...completion.usage,
          token_limit: Number(response.headers.get('x-ratelimit-limit-tokens')) || undefined,
          remaining_tokens: Number(response.headers.get('x-ratelimit-remaining-tokens')) || undefined,
          reset_tokens: response.headers.get('x-ratelimit-reset-tokens') || undefined,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${message} API_USAGE_TOTAL:${Number(completion.usage?.total_tokens ?? 0)}`);
    }
  }

  private parseAiEstimate(text: unknown, providerName: string): AiEstimate {
    if (typeof text !== 'string' || !text.trim()) throw new Error(`${providerName} no devolvió contenido JSON.`);
    const candidates = this.jsonCandidates(text);
    const errors: string[] = [];
    for (const candidate of candidates) {
      for (const repaired of [candidate, this.repairJson(candidate)]) {
        try { return JSON.parse(repaired) as AiEstimate; }
        catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
      }
    }
    throw new Error(`${providerName} devolvió JSON inválido o truncado. Reintenta la hoja. Detalle: ${errors.at(-1) ?? 'parse error'}`);
  }

  private jsonCandidates(text: string): string[] {
    const withoutThinking = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '');
    const withoutFence = withoutThinking.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    const firstBrace = withoutFence.indexOf('{');
    const lastBrace = withoutFence.lastIndexOf('}');
    const candidates = new Set<string>();
    if (firstBrace >= 0 && lastBrace > firstBrace) candidates.add(withoutFence.slice(firstBrace, lastBrace + 1));
    if (firstBrace >= 0) candidates.add(withoutFence.slice(firstBrace));
    candidates.add(withoutFence);
    return [...candidates].filter(Boolean);
  }

  private repairJson(json: string): string {
    let repaired = json.replace(/,\s*([}\]])/g, '$1').replace(/}\s*{/g, '},{').replace(/]\s*"/g, '],"').replace(/[\u0000-\u001F]+/g, ' ').trim();
    repaired = this.balanceJson(repaired);
    return repaired.replace(/,\s*([}\]])/g, '$1').replace(/}\s*{/g, '},{').replace(/]\s*"/g, '],"');
  }

  private balanceJson(json: string): string {
    const stack: string[] = [];
    let inString = false;
    let escaped = false;
    for (const char of json) {
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (char === '{') stack.push('}');
      if (char === '[') stack.push(']');
      if ((char === '}' || char === ']') && stack.at(-1) === char) stack.pop();
    }
    if (inString) json += '"';
    while (stack.length) json += stack.pop();
    return json;
  }
}
