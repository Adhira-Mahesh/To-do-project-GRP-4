import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AiAssistantComponent } from './ai-assistant';

describe('AiAssistantComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AiAssistantComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('switches provider between Gemini and Groq, renders Markdown, and displays latency badges', () => {
    const fixture = TestBed.createComponent(AiAssistantComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    component.prompt = 'Write a sprint checklist';
    component.generate();

    const geminiReq = httpMock.expectOne('http://localhost:5000/api/ai/generate');
    expect(geminiReq.request.body).toEqual({
      prompt: 'Write a sprint checklist',
      provider: 'gemini'
    });
    geminiReq.flush({
      text: '### Phase 1\n- **Define goals**',
      responseTime: 1.42,
      provider: 'gemini'
    });
    fixture.detectChanges();

    const groqRadio = fixture.nativeElement.querySelector('input[type="radio"][value="groq"]') as HTMLInputElement;
    groqRadio.click();
    fixture.detectChanges();

    expect(component.selectedProvider()).toBe('groq');
    component.generate();

    const groqReq = httpMock.expectOne('http://localhost:5000/api/ai/generate');
    expect(groqReq.request.body).toEqual({
      prompt: 'Write a sprint checklist',
      provider: 'groq'
    });
    groqReq.flush({
      text: '### Phase 1\n- **Audit backlog**',
      responseTime: 0.95,
      provider: 'groq'
    });
    fixture.detectChanges();

    const rootEl = fixture.nativeElement as HTMLElement;
    expect(rootEl.querySelectorAll('.markdown-body h3').length).toBe(2);
    expect(rootEl.querySelectorAll('.markdown-body strong').length).toBe(2);
    expect(rootEl.textContent).toContain('Define goals');
    expect(rootEl.textContent).toContain('Audit backlog');
    expect(rootEl.textContent).toContain('Generated in 1.42s');
    expect(rootEl.textContent).toContain('Generated in 0.95s');
  });

  it('displays an error banner when the API call fails', () => {
    const fixture = TestBed.createComponent(AiAssistantComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    component.prompt = 'Trigger error';
    component.generate();

    const req = httpMock.expectOne('http://localhost:5000/api/ai/generate');
    req.flush({ message: 'Gemini API key is not configured on the server.' }, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();

    const alertEl = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alertEl?.textContent).toContain('Gemini API key is not configured on the server.');
  });
});
