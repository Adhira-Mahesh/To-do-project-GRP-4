import { Component, SecurityContext, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { marked } from 'marked';
import { AiGenerateResponse, AiProvider, AiService } from '../../services/ai.service';

interface ProviderOption {
  id: AiProvider;
  label: string;
  subtitle: string;
}

@Component({
  selector: 'app-ai-assistant',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './ai-assistant.html',
  styleUrl: './ai-assistant.scss'
})
export class AiAssistantComponent {
  readonly providers: ProviderOption[] = [
    {
      id: 'gemini',
      label: 'Google Gemini',
      subtitle: 'Fast, structured reasoning via @google/genai'
    },
    {
      id: 'groq',
      label: 'Groq',
      subtitle: 'Ultra-fast inference via api.groq.com'
    }
  ];

  selectedProvider = signal<AiProvider>('gemini');
  prompt = '';

  isLoading = signal(false);
  activeRequestProvider = signal<AiProvider | null>(null);
  errorMessage = signal('');

  responses = signal<Record<AiProvider, AiGenerateResponse | null>>({
    gemini: null,
    groq: null
  });

  constructor(
    private aiService: AiService,
    private sanitizer: DomSanitizer
  ) {}

  selectProvider(provider: AiProvider): void {
    this.selectedProvider.set(provider);
    this.errorMessage.set('');
  }

  getProviderLabel(provider: AiProvider | null): string {
    return provider === 'groq' ? 'Groq' : 'Google Gemini';
  }

  renderMarkdown(markdown: string): string {
    const parsedHtml = marked.parse(markdown, {
      async: false,
      gfm: true,
      breaks: true
    });
    return this.sanitizer.sanitize(SecurityContext.HTML, parsedHtml) ?? '';
  }

  generate(): void {
    const trimmedPrompt = this.prompt.trim();
    if (!trimmedPrompt) {
      this.errorMessage.set('Please enter a prompt before generating.');
      return;
    }

    const provider = this.selectedProvider();
    this.errorMessage.set('');
    this.isLoading.set(true);
    this.activeRequestProvider.set(provider);

    this.aiService.generate(trimmedPrompt, provider).subscribe({
      next: response => {
        this.responses.update(current => ({
          ...current,
          [provider]: response
        }));
        this.isLoading.set(false);
        this.activeRequestProvider.set(null);
      },
      error: error => {
        this.errorMessage.set(
          error?.error?.message ||
          error?.message ||
          'Unable to generate AI response. Please try again.'
        );
        this.isLoading.set(false);
        this.activeRequestProvider.set(null);
      }
    });
  }

  clearComparison(): void {
    this.responses.set({ gemini: null, groq: null });
    this.errorMessage.set('');
  }
}
