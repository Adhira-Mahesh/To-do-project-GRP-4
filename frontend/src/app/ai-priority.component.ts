import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';

@Component({
  selector: 'app-ai-priority',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="ai-box">
      <h3 style="margin:0 0 12px;">AI Priority Assistant</h3>
      <button (click)="generate('gemini')" [disabled]="loading()"
        style="padding:8px 14px;margin-right:8px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer;">
        Generate with Gemini
      </button>
      <button (click)="generate('grok')" [disabled]="loading()"
        style="padding:8px 14px;border:0;border-radius:8px;background:#111;color:#fff;cursor:pointer;">
        Generate with Grok
      </button>

      <p *ngIf="loading()">Thinking...</p>
      <p *ngIf="error()" style="color:red;">{{ error() }}</p>

      <div *ngIf="data() as d" style="margin-top:12px;">
        <h4>Focus on these first ({{ d.provider }})</h4>
        <ol>
          <li *ngFor="let t of d.result.top_tasks">
            <strong>{{ t.title }}</strong> – {{ t.reason }}
          </li>
        </ol>
        <div *ngIf="d.result.overdue?.length">
          <h4 style="color:red;">Overdue</h4>
          <ul><li *ngFor="let t of d.result.overdue">{{ t.title }}</li></ul>
        </div>
        <div *ngIf="d.result.warnings?.length">
          <h4>Warnings</h4>
          <ul><li *ngFor="let w of d.result.warnings">{{ w }}</li></ul>
        </div>
        <p><em>Tip: {{ d.result.tip }}</em></p>
        <small>Response time: {{ d.seconds }}s</small>
      </div>
    </div>
  `,
})
export class AiPriorityComponent {
  private http = inject(HttpClient);

  loading = signal(false);
  error = signal('');
  data = signal<any>(null);

  private getToken(): string {
    // Adjust the key name if yours is different (see Step 3)
    return (
      localStorage.getItem('token') ||
      localStorage.getItem('accessToken') ||
      localStorage.getItem('jwt') ||
      ''
    );
  }

  generate(provider: 'gemini' | 'grok') {
    this.loading.set(true);
    this.error.set('');
    this.data.set(null);

    const headers = new HttpHeaders({ Authorization: `Bearer ${this.getToken()}` });

    this.http
      .post('http://localhost:5000/api/ai/prioritize', { provider }, { headers })
      .subscribe({
        next: (res) => {
          this.data.set(res);
          this.loading.set(false);
        },
        error: (err) => {
          this.error.set(err.error?.error || 'Something went wrong. Please try again.');
          this.loading.set(false);
        },
      });
  }
}