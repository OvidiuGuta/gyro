import { Injectable } from '@angular/core';

/** The demo's way to its backend: JSON over `fetch`, under one base URL. */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  readonly baseUrl = '/api';

  /** GETs `path` under the base URL as JSON; rejects on a non-2xx status. */
  get<T>(path: string, signal: AbortSignal): Promise<T> {
    return this.request<T>('GET', path, { signal });
  }

  /** PATCHes `path` under the base URL with a JSON body; rejects on a non-2xx status. */
  patch<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
    return this.request<T>('PATCH', path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  }

  private async request<T>(method: string, path: string, init: RequestInit): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, init);
    if (!response.ok) {
      throw new Error(`${method} ${this.baseUrl}${path} failed with ${response.status}`);
    }
    // Unchecked: the caller vouches for the shape of what it asks for.
    return (await response.json()) as T;
  }
}
