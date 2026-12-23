import { Directive, effect, ElementRef, inject, input, output } from '@angular/core';

/**
 * Reports each time its element comes into view. An observer only reports a change, so give the
 * directive a value that changes when an element still in view should be reported again:
 * `<div [appInView]="tasks.lastResult()" (inView)="tasks.loadMore()">` loads on until the new rows
 * push the element out of view.
 */
@Directive({ selector: '[appInView]' })
export class InView {
  readonly appInView = input.required<unknown>();

  /** The element came into view, or is still there after `appInView` changed. */
  readonly inView = output<void>();

  constructor() {
    const element = inject<ElementRef<Element>>(ElementRef).nativeElement;
    effect((onCleanup) => {
      this.appInView();
      const observer = new IntersectionObserver((entries) => {
        if (entries.at(-1)?.isIntersecting) this.inView.emit();
      });
      observer.observe(element);
      onCleanup(() => observer.disconnect());
    });
  }
}
