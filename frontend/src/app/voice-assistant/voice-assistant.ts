import {
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Task,
  TaskPriority,
  TaskService,
  TaskStatus
} from '../services/task.service';
import {
  VoiceInterpretation,
  VoiceLanguage,
  VoiceService
} from '../services/voice.service';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SPEECH_LANG_MAP: Record<VoiceLanguage, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN'
};

@Component({
  selector: 'app-voice-assistant',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './voice-assistant.html',
  styleUrl: './voice-assistant.scss'
})
export class VoiceAssistantComponent implements OnDestroy {
  @Input() isOpen = false;
  @Output() closed = new EventEmitter<void>();
  @Output() tasksChanged = new EventEmitter<void>();
  @Output() applyListFilter = new EventEmitter<{
    status?: 'all' | TaskStatus;
    priority?: 'all' | TaskPriority;
    search?: string;
  }>();

  language: VoiceLanguage = 'en';
  transcript = '';
  speakFeedback = true;

  isRecordingAudio = signal(false);
  isListeningLive = signal(false);
  isProcessing = signal(false);
  isSaving = signal(false);
  errorMessage = signal('');
  statusMessage = signal('');

  interpretation = signal<VoiceInterpretation | null>(null);

  // Editable confirmation form state
  draftTitle = '';
  draftDescription = '';
  draftDueDate = '';
  draftDueTime = '';
  draftPriority: TaskPriority = 'medium';
  draftStatus: TaskStatus = 'pending';
  draftReminderLocal = '';

  readonly sampleCommands = [
    'I need to submit my college assignment next Monday at 10 AM. Set it as high priority and remind me one day before.',
    'Show my pending tasks',
    'What tasks are due today?',
    'Remind me two hours before my meeting'
  ];

  readonly speechRecognitionSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  readonly mediaRecorderSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private audioChunks: Blob[] = [];
  private recognition: SpeechRecognitionInstance | null = null;

  constructor(
    private voiceService: VoiceService,
    private taskService: TaskService
  ) {}

  ngOnDestroy(): void {
    this.stopAllAudioCapture();
  }

  close(): void {
    this.stopAllAudioCapture();
    this.closed.emit();
  }

  resetAssistant(): void {
    this.stopAllAudioCapture();
    this.transcript = '';
    this.interpretation.set(null);
    this.errorMessage.set('');
    this.statusMessage.set('');
  }

  useSample(command: string): void {
    this.transcript = command;
    this.analyzeTranscript();
  }

  toggleLiveSpeech(): void {
    if (this.isListeningLive()) {
      this.recognition?.stop();
      this.isListeningLive.set(false);
      return;
    }

    if (!this.speechRecognitionSupported) {
      this.errorMessage.set('Live browser speech recognition is not supported here. Try Audio Recording or type your command.');
      return;
    }

    this.stopAllAudioCapture();
    this.errorMessage.set('');
    this.statusMessage.set('Listening... speak your command.');

    const RecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition: SpeechRecognitionInstance = new RecognitionCtor();
    recognition.lang = SPEECH_LANG_MAP[this.language];
    recognition.interimResults = true;
    recognition.continuous = false;

    let finalTranscript = '';

    recognition.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += `${piece} `;
        } else {
          interim += piece;
        }
      }
      this.transcript = (finalTranscript || interim).trim();
    };

    recognition.onerror = (event: any) => {
      this.isListeningLive.set(false);
      this.statusMessage.set('');
      this.errorMessage.set(
        event.error === 'not-allowed'
          ? 'Microphone permission denied. Please allow microphone access in your browser.'
          : `Voice capture error: ${event.error}`
      );
    };

    recognition.onend = () => {
      this.isListeningLive.set(false);
      this.statusMessage.set('');
      if (this.transcript.trim()) {
        this.analyzeTranscript();
      }
    };

    this.recognition = recognition;
    this.isListeningLive.set(true);
    recognition.start();
  }

  async toggleAudioRecording(): Promise<void> {
    if (this.isRecordingAudio()) {
      this.mediaRecorder?.stop();
      this.isRecordingAudio.set(false);
      return;
    }

    if (!this.mediaRecorderSupported) {
      this.errorMessage.set('MediaRecorder is unavailable in this browser.');
      return;
    }

    this.stopAllAudioCapture();
    this.errorMessage.set('');
    this.statusMessage.set('Recording audio... click Stop when finished.');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaStream = stream;
      this.audioChunks = [];

      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) {
          this.audioChunks.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.audioChunks, { type: mimeType });
        this.releaseMediaStream();
        this.transcribeRecordedAudio(blob);
      };

      this.mediaRecorder = recorder;
      this.isRecordingAudio.set(true);
      recorder.start();
    } catch {
      this.isRecordingAudio.set(false);
      this.statusMessage.set('');
      this.errorMessage.set('Unable to access microphone. Please check browser permissions.');
    }
  }

  private transcribeRecordedAudio(blob: Blob): void {
    this.isProcessing.set(true);
    this.statusMessage.set('Transcribing audio...');

    this.voiceService.transcribeAudio(blob, this.language).subscribe({
      next: (res) => {
        this.isProcessing.set(false);
        this.statusMessage.set('');
        this.transcript = res.transcript;
        if (this.transcript.trim()) {
          this.analyzeTranscript();
        } else {
          this.errorMessage.set('No speech detected in the recording. Please try again.');
        }
      },
      error: (err) => {
        this.isProcessing.set(false);
        this.statusMessage.set('');
        if (err.error?.code === 'OPENAI_NOT_CONFIGURED') {
          this.errorMessage.set(
            'Server OpenAI key is not configured yet. Use "Live Mic (Browser)" or type your command below.'
          );
        } else {
          this.errorMessage.set(err.error?.message || 'Audio transcription failed.');
        }
      }
    });
  }

  analyzeTranscript(): void {
    const cleaned = this.transcript.trim();
    if (!cleaned) {
      this.errorMessage.set('Speak or enter a voice command first.');
      return;
    }

    this.errorMessage.set('');
    this.isProcessing.set(true);
    this.statusMessage.set('Understanding your command...');

    this.voiceService.interpretCommand(cleaned, this.language).subscribe({
      next: (result) => {
        this.isProcessing.set(false);
        this.statusMessage.set('');
        this.interpretation.set(result);
        this.hydrateDraftFromInterpretation(result);
        this.speakText(result.assistantMessage);
      },
      error: (err) => {
        this.isProcessing.set(false);
        this.statusMessage.set('');
        this.errorMessage.set(err.error?.message || 'Unable to process voice command.');
      }
    });
  }

  private hydrateDraftFromInterpretation(result: VoiceInterpretation): void {
    const t = result.task;
    this.draftTitle = t.title || '';
    this.draftDescription = t.description || '';
    this.draftDueDate = t.dueDate || '';
    this.draftDueTime = t.dueTime || '';
    this.draftPriority = t.priority || 'medium';
    this.draftStatus = t.status || 'pending';
    this.draftReminderLocal = t.reminderAt ? this.toLocalDateTimeInput(t.reminderAt) : '';
  }

  applyReminderPreset(minutesBefore: number): void {
    const baseDateStr = this.draftDueDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const baseTimeStr = this.draftDueTime || '09:00';
    const base = new Date(`${baseDateStr}T${baseTimeStr}:00`);
    if (Number.isNaN(base.getTime())) return;

    const remindAt = new Date(base.getTime() - minutesBefore * 60 * 1000);
    this.draftReminderLocal = this.toLocalDateTimeInput(remindAt.toISOString());
  }

  clearReminder(): void {
    this.draftReminderLocal = '';
  }

  confirmAction(): void {
    const current = this.interpretation();
    if (!current) return;

    this.errorMessage.set('');

    if (current.intent === 'create') {
      if (!this.draftTitle.trim()) {
        this.errorMessage.set('Task title is required.');
        return;
      }

      this.isSaving.set(true);
      this.taskService.createTask({
        title: this.draftTitle.trim(),
        description: this.draftDescription.trim() || null,
        priority: this.draftPriority,
        status: this.draftStatus,
        due_date: this.buildDueDateIso(),
        reminder_at: this.buildReminderIso(),
        created_via: 'voice'
      }).subscribe({
        next: (created) => {
          this.isSaving.set(false);
          this.statusMessage.set(`Saved task "${created.title}".`);
          this.speakText(`Task ${created.title} has been created.`);
          this.tasksChanged.emit();
          this.interpretation.set(null);
          this.transcript = '';
        },
        error: (err) => {
          this.isSaving.set(false);
          this.errorMessage.set(err.error?.message || 'Unable to save task.');
        }
      });
      return;
    }

    if ((current.intent === 'update' || current.intent === 'remind') && current.targetTaskId) {
      this.isSaving.set(true);
      const payload: Partial<Task> = {
        title: this.draftTitle.trim() || current.targetTaskTitle || undefined,
        description: this.draftDescription.trim() || null,
        priority: this.draftPriority,
        status: this.draftStatus,
        due_date: this.buildDueDateIso(),
        reminder_at: this.buildReminderIso()
      };

      this.taskService.updateTask(current.targetTaskId, payload).subscribe({
        next: (updated) => {
          this.isSaving.set(false);
          this.statusMessage.set(`Updated task "${updated.title}".`);
          this.speakText(`Updated task ${updated.title}.`);
          this.tasksChanged.emit();
          this.interpretation.set(null);
          this.transcript = '';
        },
        error: (err) => {
          this.isSaving.set(false);
          this.errorMessage.set(err.error?.message || 'Unable to update task.');
        }
      });
      return;
    }

    if (current.intent === 'delete' && current.targetTaskId) {
      this.isSaving.set(true);
      const deletedTitle = current.targetTaskTitle || 'task';

      this.taskService.deleteTask(current.targetTaskId).subscribe({
        next: () => {
          this.isSaving.set(false);
          this.statusMessage.set(`Deleted task "${deletedTitle}".`);
          this.speakText(`Deleted task ${deletedTitle}.`);
          this.tasksChanged.emit();
          this.interpretation.set(null);
          this.transcript = '';
        },
        error: (err) => {
          this.isSaving.set(false);
          this.errorMessage.set(err.error?.message || 'Unable to delete task.');
        }
      });
    }
  }

  openMatchedInTasks(): void {
    const filter = this.interpretation()?.listFilter;
    this.applyListFilter.emit({
      status: filter?.status || 'all',
      priority: filter?.priority || 'all',
      search: filter?.search || ''
    });
    this.close();
  }

  private buildDueDateIso(): string | null {
    if (!this.draftDueDate) return null;
    const time = this.draftDueTime || '00:00';
    return `${this.draftDueDate.slice(0, 10)}T${time}:00.000Z`;
  }

  private buildReminderIso(): string | null {
    if (!this.draftReminderLocal) return null;
    const dt = new Date(this.draftReminderLocal);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  private toLocalDateTimeInput(isoString: string): string {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }

  private speakText(message: string): void {
    if (!this.speakFeedback || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = SPEECH_LANG_MAP[this.language];
    window.speechSynthesis.speak(utterance);
  }

  private stopAllAudioCapture(): void {
    if (this.recognition && this.isListeningLive()) {
      this.recognition.stop();
    }
    this.isListeningLive.set(false);

    if (this.mediaRecorder && this.isRecordingAudio()) {
      this.mediaRecorder.stop();
    }
    this.isRecordingAudio.set(false);
    this.releaseMediaStream();
  }

  private releaseMediaStream(): void {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
  }
}
