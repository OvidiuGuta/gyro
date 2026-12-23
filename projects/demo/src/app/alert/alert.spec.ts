import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Alert } from './alert';

@Component({
  imports: [Alert],
  template: `<app-alert
    >Could not load more. <button (click)="retries.set(retries() + 1)">Retry</button></app-alert
  >`,
})
class Host {
  readonly retries = signal(0);
}

describe('Alert', () => {
  it('announces its content as an alert, and leaves the controls in it working', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const alert = element.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Could not load more.');

    alert?.querySelector('button')?.click();
    expect(fixture.componentInstance.retries()).toBe(1);
  });
});
