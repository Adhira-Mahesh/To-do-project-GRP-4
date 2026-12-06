import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AiService, PriorityResult } from '../../services/ai.service';

@Component({
  selector: 'app-ai-priority',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './ai-priority.html',
})
export class AiPriority {
  loading = false;
  error = '';
  data: PriorityResult | null = null;

  constructor(private ai: AiService) {}

  generate(provider: 'gemini' | 'grok') {
    this.loading = true;
    this.error = '';
    this.data = null;
    this.ai.prioritize(provider).subscribe({
      next: (res) => { this.data = res; this.loading = false; },
      error: (err) => {
        this.error = err.error?.error || 'Something went wrong. Please try again.';
        this.loading = false;
      },
    });
  }
}