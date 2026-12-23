import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Links to each page of the task table. The chosen one lives in the URL, `/table?page=2`. */
@Component({
  selector: 'app-page-links',
  imports: [RouterLink],
  styleUrl: './page-links.css',
  templateUrl: './page-links.html',
})
export class PageLinks {
  /** The number of the page being shown, from 1. */
  readonly current = input.required<number>();

  /** How many pages there are. */
  readonly count = input.required<number>();

  protected readonly pages = computed(() =>
    Array.from({ length: this.count() }, (_, index) => index + 1),
  );
}
