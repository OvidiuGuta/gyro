import { Component } from '@angular/core';

/**
 * The demo's red box for something that failed, announced by screen readers as it appears. Its
 * content is the message, and anything beside it, such as a Retry button, sits at the right end.
 */
@Component({
  selector: 'app-alert',
  styleUrl: './alert.css',
  templateUrl: './alert.html',
  host: { class: 'block' },
})
export class Alert {}
