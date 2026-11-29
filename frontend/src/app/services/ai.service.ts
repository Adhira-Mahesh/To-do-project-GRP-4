
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export type AiProvider = 'gemini' | 'groq';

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
