import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AiService } from './ai.service';

describe('AiService', () => {
  let service: AiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(AiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should send provider=gemini and provider=groq payloads on generate()', () => {
    service.generate('Summarize tasks', 'gemini').subscribe(res => {
      expect(res.provider).toBe('gemini');
      expect(res.responseTime).toBe(1.12);
    });

    const geminiReq = httpMock.expectOne('http://localhost:5000/api/ai/generate');
    expect(geminiReq.request.method).toBe('POST');
    expect(geminiReq.request.body).toEqual({
      prompt: 'Summarize tasks',
      provider: 'gemini'
    });
    geminiReq.flush({ text: 'Gemini summary', responseTime: 1.12, provider: 'gemini' });

    service.generate('Summarize tasks', 'groq').subscribe(res => {
      expect(res.provider).toBe('groq');
      expect(res.responseTime).toBe(0.84);
    });

    const groqReq = httpMock.expectOne('http://localhost:5000/api/ai/generate');
    expect(groqReq.request.method).toBe('POST');
    expect(groqReq.request.body).toEqual({
      prompt: 'Summarize tasks',
      provider: 'groq'
    });
    groqReq.flush({ text: 'Groq summary', responseTime: 0.84, provider: 'groq' });
  });
});
