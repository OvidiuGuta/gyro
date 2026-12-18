import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/** The demo's shell: renders the routed page. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {}
