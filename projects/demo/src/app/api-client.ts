import { Injectable } from '@angular/core';

/** The demo's way to its backend: JSON over `fetch`, under one base URL. */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  readonly baseUrl = '/api';

  /** GETs `path` under the base URL as JSON; rejects on a non-2xx status. */
  async get<T>(path: string, signal: AbortSignal): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, { signal });
    if (!response.ok) throw new Error(`GET ${this.baseUrl}${path} failed with ${response.status}`);
    // Unchecked: the caller vouches for the shape of what it asks for.
    return (await response.json()) as T;
  }
}
