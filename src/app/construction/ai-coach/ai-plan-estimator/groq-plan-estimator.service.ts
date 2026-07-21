import { Injectable } from '@angular/core';
import { AiPlanEstimatorConfig, AiPlanEstimatorRequest, AiPlanTakeoffResult } from './ai-plan-estimator.types';

@Injectable({ providedIn: 'root' })
export class GroqPlanEstimatorService {
  private readonly endpoint = 'https://api.groq.com/openai/v1/chat/completions';
  private readonly model = 'meta-llama/llama-4-scout-17b-16e-instruct';

  getApiKeyFromStorage(): string | null {
    return localStorage.getItem('GROQ_API_KEY');
  }

  async analyze(request: AiPlanEstimatorRequest, config?: AiPlanEstimatorConfig): Promise<AiPlanTakeoffResult> {
    const apiKey = config?.apiKey || this.getApiKeyFromStorage();
    if (!apiKey) {
      throw new Error('MISSING_GROQ_API_KEY');
    }

    // TODO: Move Groq API calls to backend proxy before production.
    const response = await fetch(config?.endpoint ?? this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: config?.model ?? this.model,
        temperature: 0.2,
        max_tokens: config?.maxTokens ?? 1200,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: this.buildPrompt(request)
          }
        ]
      })
    });

    if (!response.ok) {
      const message = (await response.json().catch(() => null))?.error?.message ?? `Groq responded with ${response.status}.`;
      throw new Error(message);
    }

    const content = (await response.json())?.choices?.[0]?.message?.content;
    return this.parseResult(content);
  }

  private buildPrompt(request: AiPlanEstimatorRequest): string {
    return [
      'You are an HVAC estimator assistant for mechanical plans.',
      'Return strict JSON only.',
      'Schema:',
      '{',
      '  "summary": string,',
      '  "confidence": number (0..1),',
      '  "warnings": string[],',
      '  "assumptions": string[],',
      '  "notes": string,',
      '  "takeoff": [{ "item": string, "quantity": number, "unit": string, "notes": string }]',
      '}',
      '',
      `Project: ${request.projectName}`,
      `Client: ${request.clientName}`,
      `Jobsite: ${request.jobsiteLocation}`,
      `Uploaded file: ${request.fileName ?? 'Not provided'}`,
      `Estimator notes: ${request.notes ?? 'None'}`,
      `Assumptions: ${request.assumptions ?? 'None'}`,
      '',
      'If plan content is not available, still return a best-effort skeleton with warnings and conservative assumptions.'
    ].join('\n');
  }

  private parseResult(content: unknown): AiPlanTakeoffResult {
    const fallback: AiPlanTakeoffResult = {
      summary: 'AI analysis completed with limited plan context.',
      confidence: 0.2,
      warnings: ['Plan image/PDF extraction is pending frontend compatibility review.'],
      assumptions: ['Manual estimator validation required before bid submission.'],
      notes: 'Use this output as advisory only.',
      takeoff: []
    };

    if (typeof content !== 'string' || !content.trim()) {
      return fallback;
    }

    try {
      const parsed = JSON.parse(content) as Partial<AiPlanTakeoffResult>;
      return {
        summary: parsed.summary?.toString() || fallback.summary,
        confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : fallback.confidence,
        warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map(String) : fallback.warnings,
        assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.map(String) : fallback.assumptions,
        notes: parsed.notes?.toString() || fallback.notes,
        takeoff: Array.isArray(parsed.takeoff)
          ? parsed.takeoff.map(entry => ({
              item: String((entry as any).item ?? 'Unspecified item'),
              quantity: Number((entry as any).quantity ?? 0),
              unit: String((entry as any).unit ?? 'ea'),
              notes: (entry as any).notes ? String((entry as any).notes) : ''
            }))
          : fallback.takeoff
      };
    } catch {
      return fallback;
    }
  }
}
