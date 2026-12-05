import { Component, EventEmitter, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  AiExtractionOutcome,
  AiProviderCallResult,
  AiProviderMode,
  ParsedTaskDraft,
  SingleAiProvider,
} from '../../models/task.model';
import { AiTaskService } from '../../services/ai-task.service';
import { TaskService } from '../../services/task.service';

@Component({
  selector: 'app-smart-task-bar',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './smart-task-bar.html',
  styleUrl: './smart-task-bar.scss',
})
export class SmartTaskBar {
  private readonly aiTaskService = inject(AiTaskService);
  private readonly taskService = inject(TaskService);

  @Output() readonly tasksChanged = new EventEmitter<void>();

  readonly providerMode = signal<AiProviderMode>('gemini');
  readonly promptInput = signal<string>('');
  readonly isLoading = signal<boolean>(false);
  readonly showJsonPreview = signal<boolean>(true);
  readonly saveError = signal<string>('');
  readonly latestOutcome = signal<AiExtractionOutcome | null>(null);

  readonly examplePrompts = [
    'Remind me to submit the internship report tomorrow at 5 PM, urgent',
    'Schedule design review next Monday at 11 AM and prepare slides in 3 days',
    'Clean up desk and archive old emails this weekend, low priority',
  ];

  readonly fasterProvider = computed<SingleAiProvider | null>(() => {
    const outcome = this.latestOutcome();
    if (!outcome || outcome.mode !== 'compare' || outcome.results.length < 2) {
      return null;
    }
    const [first, second] = outcome.results;
    if (first.ok && second.ok) {
      return first.durationSec <= second.durationSec ? first.provider : second.provider;
    }
    if (first.ok) {
      return first.provider;
    }
    if (second.ok) {
      return second.provider;
    }
    return null;
  });

  readonly speedDeltaLabel = computed<string | null>(() => {
    const outcome = this.latestOutcome();
    if (!outcome || outcome.mode !== 'compare' || outcome.results.length < 2) {
      return null;
    }
    const [gemini, groq] = outcome.results;
    if (!gemini.ok || !groq.ok) {
      return null;
    }
    const diff = Math.abs(gemini.durationSec - groq.durationSec);
    if (diff < 0.01) {
      return 'Tied speed';
    }
    const winner = gemini.durationSec < groq.durationSec ? 'Gemini' : 'Groq';
    return `${winner} faster by ${diff.toFixed(2)}s`;
  });

  setProviderMode(mode: AiProviderMode): void {
    this.providerMode.set(mode);
  }

  useExamplePrompt(text: string): void {
    this.promptInput.set(text);
  }

  toggleJsonPreview(): void {
    this.showJsonPreview.update((open) => !open);
  }

  async createTaskWithAi(): Promise<void> {
    const prompt = this.promptInput().trim();
    if (!prompt || this.isLoading()) {
      return;
    }

    const mode = this.providerMode();
    this.isLoading.set(true);
    this.saveError.set('');

    try {
      const results = await this.aiTaskService.extractTasks(mode, prompt);
      const winningResult = this.pickPrimaryResult(results);
      let addedTaskIds: string[] = [];

      if (winningResult) {
        addedTaskIds = await this.persistTasks(winningResult.tasks);
        this.promptInput.set('');
        this.tasksChanged.emit();
      }

      this.latestOutcome.set({
        mode,
        prompt,
        results,
        appliedProvider: winningResult ? winningResult.provider : null,
        addedTaskIds,
      });
    } catch {
      this.saveError.set('Tasks were parsed, but saving to the database failed.');
    } finally {
      this.isLoading.set(false);
    }
  }

  async applyComparedResult(result: AiProviderCallResult): Promise<void> {
    const outcome = this.latestOutcome();
    if (!outcome || !result.ok || outcome.appliedProvider === result.provider || this.isLoading()) {
      return;
    }

    this.isLoading.set(true);
    this.saveError.set('');

    try {
      await Promise.all(
        outcome.addedTaskIds.map((id) => firstValueFrom(this.taskService.deleteTask(id)))
      );
      const addedTaskIds = await this.persistTasks(result.tasks);

      this.latestOutcome.set({
        ...outcome,
        appliedProvider: result.provider,
        addedTaskIds,
      });
      this.tasksChanged.emit();
    } catch {
      this.saveError.set('Could not switch to the selected AI output.');
    } finally {
      this.isLoading.set(false);
    }
  }

  formatDuration(seconds: number): string {
    return `${seconds.toFixed(2)}s`;
  }

  private async persistTasks(drafts: ParsedTaskDraft[]): Promise<string[]> {
    const createdTasks = await Promise.all(
      drafts.map((draft) =>
        firstValueFrom(
          this.taskService.createTask({
            title: draft.title,
            description: draft.description || null,
            priority: draft.priority,
            status: draft.status,
            due_date: draft.due_date,
            subtasks: [],
          })
        )
      )
    );

    return createdTasks
      .map((task) => task.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  }

  private pickPrimaryResult(results: AiProviderCallResult[]): AiProviderCallResult | null {
    const successful = results.filter((r) => r.ok && r.tasks.length > 0);
    if (successful.length === 0) {
      return null;
    }
    return successful.reduce((fastest, current) =>
      current.durationSec < fastest.durationSec ? current : fastest
    );
  }
}
