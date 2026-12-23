import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OutlineButton } from './outline-button';

@Component({
  imports: [OutlineButton],
  template: `<app-outline-button
    (click)="presses.set(presses() + 1)"
    [disabled]="disabled()"
    [pressed]="pressed()"
    >Save</app-outline-button
  >`,
})
class Host {
  readonly presses = signal(0);
  readonly disabled = signal(false);
  readonly pressed = signal<boolean | undefined>(undefined);
}

describe('OutlineButton', () => {
  it('is a native button named by its content, a toggle only when told, that sends no press while disabled', () => {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const button = element.querySelector('button');
    expect(button?.type).toBe('button');
    expect(button?.textContent?.trim()).toBe('Save');
    expect(button?.hasAttribute('aria-pressed')).toBe(false);

    button?.click();
    expect(host.presses()).toBe(1);

    host.pressed.set(false);
    host.disabled.set(true);
    fixture.detectChanges();
    expect(button?.getAttribute('aria-pressed')).toBe('false');
    button?.click();
    expect(host.presses()).toBe(1);
  });
});
