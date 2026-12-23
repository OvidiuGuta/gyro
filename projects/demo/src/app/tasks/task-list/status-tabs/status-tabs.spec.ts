import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StatusTabs } from './status-tabs';

function mount(current: 'open' | 'done' | undefined): HTMLAnchorElement[] {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(StatusTabs);
  fixture.componentRef.setInput('current', current);
  fixture.detectChanges();
  const element: HTMLElement = fixture.nativeElement;
  return [...element.querySelectorAll<HTMLAnchorElement>('nav a')];
}

describe('StatusTabs', () => {
  it('links All, Open and Done to their own URL', () => {
    const links = mount(undefined);

    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['All', '/'],
      ['Open', '/?status=open'],
      ['Done', '/?status=done'],
    ]);
  });

  it.each([
    { current: undefined, label: 'All' },
    { current: 'open', label: 'Open' },
    { current: 'done', label: 'Done' },
  ] as const)('marks only $label as the current page', ({ current, label }) => {
    const marked = mount(current).filter((link) => link.getAttribute('aria-current') === 'page');

    expect(marked.map((link) => link.textContent?.trim())).toEqual([label]);
  });
});
