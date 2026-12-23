import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { stubIntersectionObserver } from '../../spec-helpers';
import { InView } from './in-view';

@Component({
  selector: 'app-in-view-host',
  imports: [InView],
  template: '<div [appInView]="answer()" (inView)="seen()"></div>',
})
class Host {
  readonly answer = signal(1);
  readonly seen = vi.fn();
}

function mount() {
  const observer = stubIntersectionObserver();
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { observer, fixture, host: fixture.componentInstance };
}

describe('InView', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reports each time its element comes into view, and not when it leaves', () => {
    const { host, observer } = mount();

    observer.setInView(false);
    expect(host.seen).not.toHaveBeenCalled();
    observer.setInView(true);
    observer.setInView(false);
    expect(host.seen).toHaveBeenCalledTimes(1);
    observer.setInView(true);

    expect(host.seen).toHaveBeenCalledTimes(2);
  });

  it('reports an element that is still in view again once its value changes', () => {
    const { host, fixture, observer } = mount();
    observer.setInView(true);
    observer.setInView(true);
    expect(host.seen).toHaveBeenCalledTimes(1);

    host.answer.set(2);
    fixture.detectChanges();
    observer.setInView(true);

    expect(host.seen).toHaveBeenCalledTimes(2);
  });

  it('stops watching once it is gone', () => {
    const { fixture, observer } = mount();
    expect(observer.isWatching()).toBe(true);

    fixture.destroy();

    expect(observer.isWatching()).toBe(false);
  });
});
