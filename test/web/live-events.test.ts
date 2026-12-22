import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeModelVersions } from '../../src/web/app/api.ts';

/** The browser's EventSource, driven by hand. */
class FakeEventSource extends EventTarget {
  static last: FakeEventSource | null = null;
  url: string;
  closed = false;
  constructor(url: string) {
    super();
    this.url = url;
    FakeEventSource.last = this;
  }
  close(): void {
    this.closed = true;
  }
}

beforeEach(() => vi.stubGlobal('EventSource', FakeEventSource));
afterEach(() => vi.unstubAllGlobals());

function subscribe(): { source: FakeEventSource; versions: number[]; connected: boolean[]; stop: () => void } {
  const versions: number[] = [];
  const connected: boolean[] = [];
  const stop = subscribeModelVersions(
    (version) => versions.push(version),
    (value) => connected.push(value),
  );
  const source = FakeEventSource.last;
  if (!source) throw new Error('no EventSource opened');
  return { source, versions, connected, stop };
}

describe('subscribeModelVersions', () => {
  it('reports the server gone when the stream breaks, and back when it reopens', () => {
    const { source, connected } = subscribe();
    expect(source.url).toBe('/api/events');
    source.dispatchEvent(new Event('open'));
    source.dispatchEvent(new Event('error'));
    source.dispatchEvent(new Event('open'));
    expect(connected).toEqual([true, false, true]);
  });

  it('passes the versions on, skips malformed frames, and closes the stream when stopped', () => {
    const { source, versions, connected, stop } = subscribe();
    for (const data of ['{"version":7}', '{"version":"8"}', 'not json', '{"version":9}']) {
      source.dispatchEvent(new MessageEvent('model', { data }));
    }
    expect(versions).toEqual([7, 9]);
    expect(connected).toEqual([]);
    stop();
    expect(source.closed).toBe(true);
  });
});
