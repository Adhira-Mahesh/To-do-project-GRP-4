
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

// AI Priority Assistant
export interface PriorityResult {
  provider: string;
  seconds: number;
  result: {
    top_tasks: { id: number; title: string; reason: string }[];
    overdue: { id: number; title: string }[];
    warnings: string[];
    tip: string;
  };
}

// AI Task Breakdown
export type AiProvider = 'gemini' | 'groq';

export interface AiGenerateRequest {
  prompt: string;
  provider: AiProvider;
}

export interface AiGenerateResponse {
  text: string;
  responseTime: number;
  provider: string;
}

export interface AiSubtask {
  title: string;
  description: string;
  completionCriteria: string;
  estimatedMinutes: number | null;
  resources: {
    title: string;
    type: string;
    url: string;
  }[];
}

export interface AiBreakdown {
  status: 'READY' | 'NEEDS_CLARIFICATION' | 'INVALID_INPUT';
  message: string;
  clarificationQuestion: string | null;
  taskCategory: string | null;
  expectedOutcome: string | null;
  complexity: 'simple' | 'moderate' | 'complex' | null;
  subtasks: AiSubtask[];
}

interface AiApiResponse {
  success: boolean;
  data: AiBreakdown;
  message?: string;
}

@Injectable({
  providedIn: 'root'
})
export class AiService {
  private apiUrl = 'http://localhost:5000/api/ai';

  constructor(private http: HttpClient) {}

  // AI Priority Assistant
  prioritize(provider: 'gemini' | 'grok') {
    return this.http.post<PriorityResult>('/api/ai/prioritize', { provider });
  }

  // AI Provider Comparison
  generate(prompt: string, provider: AiProvider): Observable<AiGenerateResponse> {
    const payload: AiGenerateRequest = { prompt, provider };
    return this.http.post<AiGenerateResponse>(`${this.apiUrl}/generate`, payload);
  }

  // AI Task Breakdown
  breakdownTask(
    task: {
      title: string;
      description?: string | null;
    },
    provider: AiProvider = 'gemini'
  ): Observable<AiBreakdown> {
    return this.http.post<AiApiResponse>(
      `${this.apiUrl}/task-breakdown`,
      {
        task,
        userPreferences: {},
        taskContext: {},
        provider
      }
    ).pipe(
      map(response => response.data)
    );
  }
}
