import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AiTaskService } from './ai-task.service';

describe('AiTaskService', () => {
  let service: AiTaskService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AiTaskService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should call Fastify backend /api/ai/smart-task and return parsed tasks', async () => {
    const promise = service.extractTasks(
      'groq',
      'Remind me to submit the internship report tomorrow at 5 PM, urgent'
    );

    const req = httpMock.expectOne('http://localhost:5000/api/ai/smart-task');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.mode).toBe('groq');
    expect(req.request.body.prompt).toContain('internship report');

    req.flush({
      success: true,
      data: {
        mode: 'groq',
        prompt: 'Remind me to submit the internship report tomorrow at 5 PM, urgent',
        results: [
          {
            provider: 'groq',
            providerLabel: 'Groq',
            model: 'openai/gpt-oss-20b',
            ok: true,
            durationSec: 0.42,
            tasks: [
              {
                title: 'Submit internship report',
                description: 'Upload final PDF before deadline',
                priority: 'high',
                due_date: '2026-12-06T17:00:00.000Z',
                status: 'pending',
              },
            ],
            rawJsonPreview: '{"title":"Submit internship report"}',
          },
        ],
      },
    });

    const results = await promise;
    expect(results.length).toBe(1);
    expect(results[0].ok).toBeTrue();
    expect(results[0].tasks[0].priority).toBe('high');
    expect(results[0].tasks[0].status).toBe('pending');
  });

  it('should return clean error entries when backend returns 401', async () => {
    const promise = service.extractTasks('compare', 'Plan sprint demo');

    const req = httpMock.expectOne('http://localhost:5000/api/ai/smart-task');
    req.flush(
      { success: false, message: 'Authentication required. Please log in.' },
      { status: 401, statusText: 'Unauthorized' }
    );

    const results = await promise;
    expect(results.length).toBe(2);
    expect(results[0].ok).toBeFalse();
    expect(results[0].errorKind).toBe('auth');
    expect(results[0].errorMessage).toContain('Authentication required');
  });
});
