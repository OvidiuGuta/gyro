import { Component, input } from '@angular/core';

/**
 * The demo's small outlined button, labelled by its content. A press reaches the parent as the
 * button's own `(click)`, bubbling through this element, which takes no box of its own.
 */
@Component({
  selector: 'app-outline-button',
  styleUrl: './outline-button.css',
  templateUrl: './outline-button.html',
  host: { class: 'contents' },
})
export class OutlineButton {
  readonly disabled = input(false);

  /** On or off for a toggle button. Left out, the button is not a toggle. */
  readonly pressed = input<boolean>();
}
