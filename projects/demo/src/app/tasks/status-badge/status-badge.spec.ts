import { TestBed } from '@angular/core/testing';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  function createBadge() {
    const fixture = TestBed.createComponent(StatusBadge);
    const element: HTMLElement = fixture.nativeElement;
    return {
      set(name: 'status' | 'compact', value: unknown) {
        fixture.componentRef.setInput(name, value);
        fixture.detectChanges();
      },
      text: () => element.textContent?.trim(),
      colors: () =>
        [...(element.querySelector('span')?.classList ?? [])].filter((name) =>
          /^(bg|text)-(emerald|amber)-/.test(name),
        ),
      hasDot: () => element.querySelector('app-status-dot') !== null,
    };
  }

  it('names the status, green for a done task and amber for an open one', () => {
    const badge = createBadge();

    badge.set('status', 'done');
    expect(badge.text()).toBe('done');
    expect(badge.colors()).toEqual(['bg-emerald-500/10', 'text-emerald-300']);

    badge.set('status', 'open');
    expect(badge.text()).toBe('open');
    expect(badge.colors()).toEqual(['bg-amber-500/10', 'text-amber-300']);
  });

  it('has a dot only when compact', () => {
    const badge = createBadge();

    badge.set('status', 'open');
    expect(badge.hasDot()).toBe(false);

    badge.set('compact', true);
    expect(badge.hasDot()).toBe(true);
  });
});
