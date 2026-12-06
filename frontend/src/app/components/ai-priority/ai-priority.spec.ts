import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AiPriority } from './ai-priority';

describe('AiPriority', () => {
  let component: AiPriority;
  let fixture: ComponentFixture<AiPriority>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AiPriority]
    })
      .compileComponents();

    fixture = TestBed.createComponent(AiPriority);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
