import { TestBed } from '@angular/core/testing';
import { StatusDot } from './status-dot';

describe('StatusDot', () => {
  it('is green for a done task and amber for an open one', () => {
    const fixture = TestBed.createComponent(StatusDot);
    const element: HTMLElement = fixture.nativeElement;
    const colors = () =>
      [...(element.querySelector('span')?.classList ?? [])].filter((name) =>
        name.startsWith('bg-'),
      );

    fixture.componentRef.setInput('status', 'done');
    fixture.detectChanges();
    expect(colors()).toEqual(['bg-emerald-400']);

    fixture.componentRef.setInput('status', 'open');
    fixture.detectChanges();
    expect(colors()).toEqual(['bg-amber-400']);
  });
});
