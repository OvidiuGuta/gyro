import { Component, inject, Injectable, PLATFORM_ID, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import {
  defineAction,
  type ActionDefinition,
  type ActionRef,
  type ActionStatus,
} from './action';
import { injectAction } from './inject-action';
import { injectGyro } from './inject-gyro';
import { SchemaValidationError } from './schema-validation';
import { controlledSubscribable, deferred, mountQuery, queuedQuery } from './spec-helpers';
import type { StandardSchemaV1 } from './standard-schema';
import { defineTag } from './tag';

interface ExportInput {
  format: 'csv' | 'json';
}

interface ExportResult {
  url: string;
  bytes: number;
}

/** Mounts a host component holding `injectAction(def)`, returning its fixture and ref. */
function mountAction<TArgs, TData>(def: ActionDefinition<TArgs, TData>) {
  @Component({ selector: 'lib-action-host', template: '' })
  class Host {
    readonly action = injectAction(def);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, ref: fixture.componentInstance.action };
}

/** Captures the four state signals of an `ActionRef` for concise assertions. */
function snapshot<TArgs, TData>(ref: ActionRef<TArgs, TData>) {
  return {
    isPending: ref.isPending(),
    lastResult: ref.lastResult(),
    error: ref.error(),
    status: ref.status(),
  };
}

/** A root service a Setup Factory injects, counting calls per root injector. */
@Injectable({ providedIn: 'root' })
class Exporter {
  exports = 0;
  async generate(input: ExportInput): Promise<ExportResult> {
    this.exports++;
    return { url: `/downloads/report.${input.format}`, bytes: 128 };
  }
}

describe('defineAction', () => {
  const tasksTag = defineTag('tasks');

  it('infers a zero-arg action and its result from the handler, including when ctx is used with an untyped first parameter', () => {
    const ping = defineAction({ handler: async () => 'pong' });
    const pingWithCtx = defineAction({
      handler: async (_args, { signal }) => !signal.aborted,
    });

    expectTypeOf(ping).toEqualTypeOf<ActionDefinition<void, string>>();
    expectTypeOf(pingWithCtx).toEqualTypeOf<ActionDefinition<void, boolean>>();
  });

  it('infers args and result types from the handler and rejects invalidates or tags configuration', () => {
    const exportReport = defineAction({
      handler: async (input: ExportInput, { signal }): Promise<ExportResult> => ({
        url: signal.aborted ? '' : `/files/${input.format}`,
        bytes: 64,
      }),
    });

    expectTypeOf(exportReport).toEqualTypeOf<ActionDefinition<ExportInput, ExportResult>>();

    defineAction({
      handler: async () => 'ok',
      // @ts-expect-error actions cannot declare invalidates
      invalidates: [tasksTag()],
    });

    defineAction({
      handler: async () => 'ok',
      // @ts-expect-error actions cannot declare tags
      tags: [tasksTag()],
    });
  });

  it('runs a Setup Factory lazily once per root injector on first action call, inside the root injection context', async () => {
    let factoryRuns = 0;
    const exportReport = defineAction(() => {
      factoryRuns++;
      const exporter = inject(Exporter);
      return {
        handler: (input: ExportInput) => exporter.generate(input),
      };
    });

    const { ref } = mountAction(exportReport);
    expect(factoryRuns).toBe(0);

    const first = await ref.runAsync({ format: 'csv' });
    const second = await ref.runAsync({ format: 'json' });

    expect(factoryRuns).toBe(1);
    expect(first.url).toBe('/downloads/report.csv');
    expect(second.url).toBe('/downloads/report.json');
    expect(TestBed.inject(Exporter).exports).toBe(2);
  });

  it('validates the result through an optional Standard Schema (sync and async), inferring the validated output type', async () => {
    const ExportSchema = type({ url: 'string', bytes: 'number' });
    const exportReport = defineAction({
      handler: async (input: ExportInput): Promise<unknown> => ({
        url: `/downloads/${input.format}`,
        bytes: 256,
      }),
      schema: ExportSchema,
    });

    expectTypeOf(exportReport).toEqualTypeOf<ActionDefinition<ExportInput, ExportResult>>();

    const asyncSchema: StandardSchemaV1<unknown, { normalized: string }> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: async (value) => ({ value: { normalized: String(value).toUpperCase() } }),
      },
    };
    const normalize = defineAction({
      handler: async (value: string): Promise<unknown> => value,
      schema: asyncSchema,
    });
    expectTypeOf(normalize).toEqualTypeOf<ActionDefinition<string, { normalized: string }>>();

    const exportHost = mountAction(exportReport);
    const result = await exportHost.ref.runAsync({ format: 'csv' });
    expect(result).toEqual({ url: '/downloads/csv', bytes: 256 });

    const normHost = mountAction(normalize);
    const normalized = await normHost.ref.runAsync('hello');
    expect(normalized).toEqual({ normalized: 'HELLO' });
  });

  it('fails with SchemaValidationError carrying schema issues when the result fails validation', async () => {
    const ExportSchema = type({ url: 'string', bytes: 'number' });
    const broken = defineAction({
      handler: async (): Promise<unknown> => ({ url: 42 }),
      schema: ExportSchema,
    });

    const { ref } = mountAction(broken);
    let caught: unknown;
    try {
      await ref.runAsync();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SchemaValidationError);
    if (caught instanceof SchemaValidationError) {
      expect(caught.issues.length).toBeGreaterThan(0);
    }
    expect(ref.status()).toBe('error');
    expect(ref.error()).toBe(caught);
    expect(ref.isPending()).toBe(false);
  });

  it('never reads, writes, or invalidates any Cache Entry when run', async () => {
    const live = queuedQuery<string>([tasksTag()]);
    const offscreen = queuedQuery<string>([tasksTag()]);

    const liveHost = mountQuery(live.query);
    const offscreenHost = mountQuery(offscreen.query);
    live.calls[0].resolve('live-v1');
    offscreen.calls[0].resolve('offscreen-v1');
    await vi.waitFor(() => expect(liveHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(offscreenHost.ref.status()).toBe('success'));
    offscreenHost.fixture.destroy();

    const exportAction = defineAction({
      handler: async () => ({ exported: true }),
    });
    const { ref } = mountAction(exportAction);

    await ref.runAsync();

    // Neither live nor offscreen cached queries were refetched or marked stale.
    expect(live.handler).toHaveBeenCalledTimes(1);
    expect(liveHost.ref.data()).toBe('live-v1');
    expect(liveHost.ref.isFetching()).toBe(false);

    const remounted = mountQuery(offscreen.query);
    expect(offscreen.handler).toHaveBeenCalledTimes(1);
    expect(remounted.ref.data()).toBe('offscreen-v1');
    expect(remounted.ref.isFetching()).toBe(false);
  });
});

describe('injectAction', () => {
  it('starts idle with empty read-only signals and exposes typed run/runAsync overloads', () => {
    const zeroArg = defineAction({ handler: async () => 123 });
    const withArgs = defineAction({ handler: async (format: string) => ({ format }) });

    const zero = mountAction(zeroArg);
    const typed = mountAction(withArgs);

    expect(snapshot(zero.ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
    expectTypeOf(zero.ref.isPending).toEqualTypeOf<Signal<boolean>>();
    expectTypeOf(zero.ref.lastResult).toEqualTypeOf<Signal<number | undefined>>();
    expectTypeOf(zero.ref.error).toEqualTypeOf<Signal<unknown>>();
    expectTypeOf(zero.ref.status).toEqualTypeOf<Signal<ActionStatus>>();
    expectTypeOf(zero.ref.run).toEqualTypeOf<() => void>();
    expectTypeOf(zero.ref.runAsync).toEqualTypeOf<() => Promise<number>>();
    expectTypeOf(typed.ref.run).toEqualTypeOf<(args: string) => void>();
    expectTypeOf(typed.ref.runAsync).toEqualTypeOf<(args: string) => Promise<{ format: string }>>();
  });

  it('updates signals through pending to success on run and runAsync, passing args and an AbortSignal in ctx', async () => {
    const calls: ReturnType<typeof deferred<ExportResult>>[] = [];
    const receivedSignals: AbortSignal[] = [];
    const handler = vi.fn((input: ExportInput, ctx: { signal: AbortSignal }) => {
      const call = deferred<ExportResult>();
      calls.push(call);
      receivedSignals.push(ctx.signal);
      return call.promise;
    });
    const exportReport = defineAction({ handler });
    const { ref } = mountAction(exportReport);

    ref.run({ format: 'csv' });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(receivedSignals[0]).toBeInstanceOf(AbortSignal);
    expect(receivedSignals[0].aborted).toBe(false);
    expect(snapshot(ref)).toEqual({
      isPending: true,
      lastResult: undefined,
      error: undefined,
      status: 'pending',
    });

    const firstResult: ExportResult = { url: '/a.csv', bytes: 10 };
    calls[0].resolve(firstResult);
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: firstResult,
      error: undefined,
      status: 'success',
    });

    const promise = ref.runAsync({ format: 'json' });
    expect(ref.isPending()).toBe(true);
    expect(ref.status()).toBe('pending');

    const secondResult: ExportResult = { url: '/b.json', bytes: 20 };
    calls[1].resolve(secondResult);
    const resolved = await promise;
    expect(resolved).toEqual(secondResult);
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: secondResult,
      error: undefined,
      status: 'success',
    });
  });

  it('captures handler errors on the ref in fire-and-forget run without producing an unhandled promise rejection', async () => {
    const unhandled = vi.fn();
    window.addEventListener('unhandledrejection', unhandled);
    try {
      const failure = new Error('upload failed');
      const failing = defineAction({
        handler: async () => {
          throw failure;
        },
      });
      const { ref } = mountAction(failing);

      ref.run();
      await vi.waitFor(() => expect(ref.status()).toBe('error'));
      // Flush a macrotask so jsdom/Node would report any unhandled rejection.
      await new Promise((done) => setTimeout(done));

      expect(ref.error()).toBe(failure);
      expect(ref.isPending()).toBe(false);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('unhandledrejection', unhandled);
    }
  });

  it('rejects runAsync with the handler error while also capturing it on the ref', async () => {
    const failure = new Error('boom');
    const failing = defineAction({
      handler: async () => {
        throw failure;
      },
    });
    const { ref } = mountAction(failing);

    await expect(ref.runAsync()).rejects.toBe(failure);
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: failure,
      status: 'error',
    });
  });

  it('clears ref state back to idle on ref.reset()', async () => {
    const ok = defineAction({ handler: async () => 'done' });
    const { ref } = mountAction(ok);

    await ref.runAsync();
    expect(ref.status()).toBe('success');
    expect(ref.lastResult()).toBe('done');

    ref.reset();
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
  });
});

describe('injectAction — concurrency and ref reset', () => {
  it('runs overlapping calls concurrently, reflects only the latest-started call in lastResult/error/status, and keeps isPending true until every in-flight call settles', async () => {
    const calls: ReturnType<typeof deferred<string>>[] = [];
    const handler = vi.fn((label: string) => {
      const call = deferred<string>();
      calls.push(call);
      return call.promise.then(() => `result:${label}`);
    });
    const action = defineAction({ handler });
    const { ref } = mountAction(action);

    const p1 = ref.runAsync('first');
    const p2 = ref.runAsync('second');

    expect(handler).toHaveBeenCalledTimes(2);
    expect(ref.isPending()).toBe(true);
    expect(ref.status()).toBe('pending');

    // Second (latest-started) settles first.
    calls[1].resolve('ok');
    expect(await p2).toBe('result:second');
    expect(ref.lastResult()).toBe('result:second');
    expect(ref.status()).toBe('success');
    expect(ref.error()).toBeUndefined();
    expect(ref.isPending()).toBe(true);

    // First (older) settles later and must NOT overwrite lastResult/status, but finishes isPending.
    calls[0].resolve('ok');
    expect(await p1).toBe('result:first');
    expect(ref.lastResult()).toBe('result:second');
    expect(ref.status()).toBe('success');
    expect(ref.isPending()).toBe(false);
  });

  it('ignores an older slow failure after a newer call succeeds and ignores an older slow success after a newer call fails', async () => {
    const calls: ReturnType<typeof deferred<string>>[] = [];
    const action = defineAction({
      handler: () => {
        const call = deferred<string>();
        calls.push(call);
        return call.promise;
      },
    });
    const { ref } = mountAction(action);

    // Scenario A: older fails after newer succeeds.
    const p1 = ref.runAsync();
    const p2 = ref.runAsync();
    calls[1].resolve('newer-ok');
    await p2;
    expect(ref.status()).toBe('success');
    expect(ref.lastResult()).toBe('newer-ok');

    calls[0].reject(new Error('older-boom'));
    await expect(p1).rejects.toThrow('older-boom');
    expect(ref.status()).toBe('success');
    expect(ref.lastResult()).toBe('newer-ok');
    expect(ref.error()).toBeUndefined();
    expect(ref.isPending()).toBe(false);

    // Scenario B: older succeeds after newer fails.
    const p3 = ref.runAsync();
    const p4 = ref.runAsync();
    const newerErr = new Error('newer-boom');
    calls[3].reject(newerErr);
    await expect(p4).rejects.toBe(newerErr);
    expect(ref.status()).toBe('error');
    expect(ref.error()).toBe(newerErr);
    expect(ref.isPending()).toBe(true);

    calls[2].resolve('older-ok');
    await p3;
    expect(ref.status()).toBe('error');
    expect(ref.error()).toBe(newerErr);
    expect(ref.lastResult()).toBe('newer-ok');
    expect(ref.isPending()).toBe(false);
  });

  it('prevents earlier in-flight settlements from overwriting cleared state after ref.reset()', async () => {
    const calls: ReturnType<typeof deferred<string>>[] = [];
    const action = defineAction({
      handler: () => {
        const call = deferred<string>();
        calls.push(call);
        return call.promise;
      },
    });
    const { ref } = mountAction(action);

    const p1 = ref.runAsync();
    const p2 = ref.runAsync();

    ref.reset();
    expect(ref.status()).toBe('idle');
    expect(ref.lastResult()).toBeUndefined();
    expect(ref.error()).toBeUndefined();

    calls[0].resolve('stale-success');
    calls[1].reject(new Error('stale-error'));
    await p1;
    await expect(p2).rejects.toThrow('stale-error');

    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
  });
});

describe('injectAction — lifecycle and reset', () => {
  it('does not abort an in-flight action when the host component is destroyed, letting it finish', async () => {
    const call = deferred<string>();
    let capturedSignal: AbortSignal | undefined;
    const upload = defineAction({
      handler: (_args, { signal }) => {
        capturedSignal = signal;
        return call.promise;
      },
    });

    const host = mountAction(upload);
    const promise = host.ref.runAsync();
    host.fixture.destroy();

    expect(capturedSignal?.aborted).toBe(false);

    call.resolve('uploaded-after-destroy');
    expect(await promise).toBe('uploaded-after-destroy');
  });

  it('aborts in-flight actions via ctx.signal when injectGyro().reset() is called', async () => {
    const call = deferred<string>();
    let capturedSignal: AbortSignal | undefined;
    const upload = defineAction({
      handler: (_args, { signal }) => {
        capturedSignal = signal;
        return call.promise;
      },
    });
    const { ref } = mountAction(upload);
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    const promise = ref.runAsync();
    expect(capturedSignal?.aborted).toBe(false);

    gyro.reset();
    expect(capturedSignal?.aborted).toBe(true);

    call.resolve('late');
    await promise;
  });
});

describe('injectAction — isolation and SSR', () => {
  it('isolates action Setup Factory state per root injector', async () => {
    let factoryRuns = 0;
    const exportReport = defineAction(() => {
      factoryRuns++;
      const exporter = inject(Exporter);
      return {
        handler: (input: ExportInput) => exporter.generate(input),
      };
    });

    // Root injector 1.
    const act1 = mountAction(exportReport);
    await act1.ref.runAsync({ format: 'csv' });
    expect(factoryRuns).toBe(1);
    expect(TestBed.inject(Exporter).exports).toBe(1);

    // Root injector 2.
    TestBed.resetTestingModule();
    const act2 = mountAction(exportReport);
    await act2.ref.runAsync({ format: 'json' });

    expect(factoryRuns).toBe(2);
    expect(TestBed.inject(Exporter).exports).toBe(1);
  });

  it('is SSR-safe: stays idle and never invokes the handler on the server platform', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const handler = vi.fn(async () => 'never');
    const action = defineAction({ handler });

    const { fixture, ref } = mountAction(action);
    ref.run();
    await fixture.whenStable();

    expect(handler).not.toHaveBeenCalled();
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
  });
});

describe('injectAction — Subscribable handlers', () => {
  it('infers args, result, and schema output type from a Subscribable handler', () => {
    const ExportSchema = type({ url: 'string', bytes: 'number' });
    const exportSub = controlledSubscribable<ExportResult>().subscribable;
    const unknownSub = controlledSubscribable<unknown>().subscribable;

    const exportReport = defineAction({
      handler: (input: ExportInput) => (input.format ? exportSub : exportSub),
    });
    const validated = defineAction({
      handler: (input: ExportInput) => (input.format ? unknownSub : unknownSub),
      schema: ExportSchema,
    });

    expectTypeOf(exportReport).toEqualTypeOf<ActionDefinition<ExportInput, ExportResult>>();
    expectTypeOf(validated).toEqualTypeOf<
      ActionDefinition<ExportInput, typeof ExportSchema.infer>
    >();
  });

  it('resolves on first next, unsubscribes immediately (async and sync), and validates through schema', async () => {
    const ExportSchema = type({ url: 'string', bytes: 'number' });
    const ctrl = controlledSubscribable<unknown>();
    const exportReport = defineAction({
      handler: (input: ExportInput) => (input.format ? ctrl.subscribable : ctrl.subscribable),
      schema: ExportSchema,
    });
    const { ref } = mountAction(exportReport);

    const promise = ref.runAsync({ format: 'csv' });
    const payload: ExportResult = { url: '/downloads/report.csv', bytes: 512 };
    ctrl.next(payload);

    await expect(promise).resolves.toEqual(payload);
    expect(ctrl.unsubscribe).toHaveBeenCalledTimes(1);
    expect(ref.lastResult()).toEqual(payload);

    const syncUnsubscribe = vi.fn();
    const syncAction = defineAction({
      handler: () => ({
        subscribe(observer: {
          next: (value: ExportResult) => void;
          error: (err: unknown) => void;
          complete: () => void;
        }) {
          observer.next(payload);
          return { unsubscribe: syncUnsubscribe };
        },
      }),
    });
    const syncHost = mountAction(syncAction);
    await expect(syncHost.ref.runAsync()).resolves.toEqual(payload);
    expect(syncUnsubscribe).toHaveBeenCalledTimes(1);
  });

  it('rejects with Error on empty completion and propagates exact error on error emission', async () => {
    const emptyCtrl = controlledSubscribable<ExportResult>();
    const emptyAction = defineAction({ handler: () => emptyCtrl.subscribable });
    const { ref: emptyRef } = mountAction(emptyAction);

    const emptyPromise = emptyRef.runAsync();
    emptyCtrl.complete();
    await expect(emptyPromise).rejects.toBeInstanceOf(Error);

    const errCtrl = controlledSubscribable<ExportResult>();
    const errAction = defineAction({ handler: () => errCtrl.subscribable });
    const { ref: errRef } = mountAction(errAction);
    const httpError = { status: 500, detail: 'Export failed' };

    const errPromise = errRef.runAsync();
    errCtrl.error(httpError);
    await expect(errPromise).rejects.toBe(httpError);
    expect(errRef.error()).toBe(httpError);
  });

  it('unsubscribes an in-flight Subscribable on reset() and skips subscribe() when already aborted', async () => {
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    const inFlight = controlledSubscribable<ExportResult>();
    const runExport = defineAction({ handler: () => inFlight.subscribable });
    const { ref } = mountAction(runExport);

    const pending = ref.runAsync();
    expect(inFlight.subscribe).toHaveBeenCalledTimes(1);

    gyro.reset();
    expect(inFlight.unsubscribe).toHaveBeenCalledTimes(1);
    await expect(pending).rejects.toThrow();

    const abortedCtrl = controlledSubscribable<ExportResult>();
    const abortedAction = defineAction({
      handler: () => {
        gyro.reset();
        return abortedCtrl.subscribable;
      },
    });
    const abortedHost = mountAction(abortedAction);
    await expect(abortedHost.ref.runAsync()).rejects.toThrow();
    expect(abortedCtrl.subscribe).not.toHaveBeenCalled();
  });
});
