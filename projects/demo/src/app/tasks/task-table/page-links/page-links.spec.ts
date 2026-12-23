import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PageLinks } from './page-links';

function mount(current: number, count: number): HTMLAnchorElement[] {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(PageLinks);
  fixture.componentRef.setInput('current', current);
  fixture.componentRef.setInput('count', count);
  fixture.detectChanges();
  const element: HTMLElement = fixture.nativeElement;
  return [...element.querySelectorAll<HTMLAnchorElement>('nav a')];
}

describe('PageLinks', () => {
  it('links every page to its own URL, the first one without a page number', () => {
    const links = mount(1, 3);

    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['1', '/table'],
      ['2', '/table?page=2'],
      ['3', '/table?page=3'],
    ]);
  });

  it('marks only the current page', () => {
    const marked = mount(2, 3).filter((link) => link.getAttribute('aria-current') === 'page');

    expect(marked.map((link) => link.textContent?.trim())).toEqual(['2']);
  });
});
