import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AiProviderCallResult, AiProviderMode } from '../models/task.model';

interface SmartTaskApiResponse {
  success: boolean;
  message?: string;
  data?: {
    mode: AiProviderMode;
    prompt: string;
    results: AiProviderCallResult[];
  };
}

@Injectable({ providedIn: 'root' })
export class AiTaskService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = 'http://localhost:5000/api/ai/smart-task';

  async extractTasks(
    mode: AiProviderMode,
    naturalLanguagePrompt: string
  ): Promise<AiProviderCallResult[]> {
    const prompt = naturalLanguagePrompt.trim();
    if (!prompt) {
      return [];
    }

    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

    try {
      const response = await firstValueFrom(
        this.http.post<SmartTaskApiResponse>(this.apiUrl, {
          prompt,
          mode,
          timezone,
        })
      );

      return response.data?.results ?? [];
    } catch (error) {
      const errorMessage = this.formatHttpError(error);
      const providers: Array<'gemini' | 'groq'> =
        mode === 'compare' ? ['gemini', 'groq'] : [mode];

      return providers.map((provider) => ({
        provider,
        providerLabel: provider === 'gemini' ? 'Google Gemini' : 'Groq',
        model: 'server-configured',
        ok: false,
        durationSec: 0,
        tasks: [],
        rawJsonPreview: '',
        errorKind: error instanceof HttpErrorResponse && error.status === 401 ? 'auth' : 'api-error',
        errorMessage,
      }));
    }
  }

  private formatHttpError(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const serverMsg = error.error?.message || error.error?.error;
      if (typeof serverMsg === 'string' && serverMsg.trim()) {
        return serverMsg;
      }
      if (error.status === 0) {
        return 'Could not reach the backend server. Ensure Fastify is running on port 5000.';
      }
      return `Request failed (HTTP ${error.status}).`;
    }
    return 'Unable to extract task details. Please try again.';
  }
}
