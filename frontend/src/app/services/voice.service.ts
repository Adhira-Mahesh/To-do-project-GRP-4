import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { Task, TaskPriority, TaskStatus } from './task.service';

export type VoiceIntent = 'create' | 'list' | 'update' | 'delete' | 'remind' | 'clarify';
export type VoiceLanguage = 'en' | 'hi' | 'mr';
export type VoiceProvider = 'gemini' | 'groq';

export interface VoiceTaskDraft {
  title: string | null;
  description: string | null;
  dueDate: string | null;
  dueTime: string | null;
  priority: TaskPriority | null;
  status: TaskStatus | null;
  reminderAt: string | null;
  reminderLabel: string | null;
}

export interface VoiceListFilter {
  status: TaskStatus | null;
  priority: TaskPriority | null;
  dueFilter: 'today' | 'tomorrow' | 'week' | 'overdue' | null;
  search: string | null;
}

export interface VoiceInterpretation {
  intent: VoiceIntent;
  assistantMessage: string;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  targetTaskId: string | null;
  targetTaskTitle: string | null;
  requiresConfirmation: boolean;
  task: VoiceTaskDraft;
  listFilter: VoiceListFilter;
  transcript: string;
  matchedTasks: Task[];
  provider?: string;
  model?: string;
}

export interface ReminderNotification {
  id: string;
  user_id: string;
  task_id: string | null;
  title: string;
  message: string;
  remind_at: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationsPayload {
  success: boolean;
  unreadCount: number;
  data: ReminderNotification[];
  upcomingReminders: Task[];
}

@Injectable({
  providedIn: 'root'
})
export class VoiceService {
  private readonly voiceApiUrl = 'http://localhost:5000/api/voice';
  private readonly notificationsApiUrl = 'http://localhost:5000/api/notifications';

  constructor(private http: HttpClient) {}

  transcribeAudio(
    audioBlob: Blob,
    language: VoiceLanguage = 'en',
    provider: VoiceProvider = 'gemini'
  ): Observable<{ success: boolean; transcript: string; provider: string }> {
    const contentType = audioBlob.type || 'audio/webm';
    const headers = new HttpHeaders({
      'Content-Type': contentType
    });

    return this.http.post<{ success: boolean; transcript: string; provider: string }>(
      `${this.voiceApiUrl}/transcribe?language=${encodeURIComponent(language)}&provider=${encodeURIComponent(provider)}`,
      audioBlob,
      { headers }
    );
  }

  interpretCommand(
    transcript: string,
    language: VoiceLanguage = 'en',
    provider: VoiceProvider = 'gemini'
  ): Observable<VoiceInterpretation> {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return this.http
      .post<{ success: boolean; data: VoiceInterpretation }>(
        `${this.voiceApiUrl}/interpret`,
        {
          transcript,
          language,
          provider,
          timezone,
          referenceDate: new Date().toISOString()
        }
      )
      .pipe(map((response) => response.data));
  }

  getNotifications(): Observable<NotificationsPayload> {
    return this.http.get<NotificationsPayload>(this.notificationsApiUrl);
  }

  markNotificationRead(id: string): Observable<{ success: boolean }> {
    return this.http.patch<{ success: boolean }>(
      `${this.notificationsApiUrl}/${id}/read`,
      {}
    );
  }

  markAllNotificationsRead(): Observable<{ success: boolean }> {
    return this.http.patch<{ success: boolean }>(
      `${this.notificationsApiUrl}/read-all`,
      {}
    );
  }
}
