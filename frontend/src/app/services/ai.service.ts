import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';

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

@Injectable({ providedIn: 'root' })
export class AiService {
  constructor(private http: HttpClient) {}

  prioritize(provider: 'gemini' | 'grok') {
    return this.http.post<PriorityResult>('/api/ai/prioritize', { provider });
  }
}