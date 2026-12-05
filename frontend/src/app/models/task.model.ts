import { TaskPriority, TaskStatus } from '../services/task.service';

export type SingleAiProvider = 'gemini' | 'groq';

export type AiProviderMode = SingleAiProvider | 'compare';

export interface ParsedTaskDraft {
  title: string;
  description: string;
  priority: TaskPriority;
  due_date: string | null;
  status: TaskStatus;
}

export interface AiProviderCallResult {
  provider: SingleAiProvider;
  providerLabel: string;
  model: string;
  ok: boolean;
  durationSec: number;
  tasks: ParsedTaskDraft[];
  rawJsonPreview: string;
  errorMessage?: string;
  errorKind?: 'missing-key' | 'auth' | 'rate-limit' | 'malformed-json' | 'network' | 'api-error';
}

export interface AiExtractionOutcome {
  mode: AiProviderMode;
  prompt: string;
  results: AiProviderCallResult[];
  appliedProvider: SingleAiProvider | null;
  addedTaskIds: string[];
}
