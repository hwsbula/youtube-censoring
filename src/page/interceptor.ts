// Adapted from ContentAngel 1.5.5, page/interceptor.ts.
type CaptionSink = (url: string, data: string, method: 'Native fetch' | 'Native XHR') => void;

const TIMEDTEXT_PATH = '/api/timedtext';

function getRequestUrl(input: unknown): string | null {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return null;
}

function isTimedTextUrl(url: string | null): url is string {
  return Boolean(url && url.includes(TIMEDTEXT_PATH));
}

function readXhrText(xhr: XMLHttpRequest): string | null {
  try {
    if (xhr.responseType === '' || xhr.responseType === 'text') {
      return xhr.responseText || null;
    }
    if (xhr.responseType === 'json' && xhr.response != null) {
      return JSON.stringify(xhr.response);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Observe YouTube's caption (timedtext) responses without changing what the
 * page receives. Runs at document_start in the page's world so it is in place
 * before YouTube's first request.
 *
 * XHR is patched on the prototype (open/send) rather than by replacing the
 * constructor, so `XMLHttpRequest.DONE`, `instanceof`, and handlers that the
 * page assigns after send() all keep working.
 */
export function installCaptionInterceptor(
  win: Window & typeof globalThis,
  onCaption: CaptionSink,
): void {
  const originalFetch = win.fetch?.bind(win);
  if (originalFetch) {
    win.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await originalFetch(...args);
      const url = getRequestUrl(args[0]);
      if (isTimedTextUrl(url) && response.ok) {
        try {
          const copy = response.clone();
          void (async () => {
            try {
              onCaption(url, await copy.text(), 'Native fetch');
            } catch {
              /* The original response still belongs to YouTube. */
            }
          })();
        } catch {
          /* A locked stream cannot be cloned. */
        }
      }
      return response;
    };
  }

  const proto = win.XMLHttpRequest?.prototype;
  if (proto) {
    const originalOpen = proto.open;
    const originalSend = proto.send;
    const requestUrls = new WeakMap<XMLHttpRequest, string>();

    proto.open = function open(this: XMLHttpRequest, ...args: unknown[]) {
      const url = args[1];
      requestUrls.set(this, typeof url === 'string' ? url : String(url));
      // Pass the arguments through unchanged: an explicit `undefined` async
      // argument would otherwise turn the request synchronous.
      return (originalOpen as (...a: unknown[]) => void).apply(this, args);
    } as typeof proto.open;

    proto.send = function send(this: XMLHttpRequest, ...args: Parameters<XMLHttpRequest['send']>) {
      const url = requestUrls.get(this) ?? null;
      if (isTimedTextUrl(url)) {
        this.addEventListener(
          'load',
          () => {
            if (this.status !== 200) return;
            const text = readXhrText(this);
            if (text && requestUrls.get(this) === url) onCaption(url, text, 'Native XHR');
          },
          { once: true },
        );
      }
      return originalSend.apply(this, args);
    };
  }
}
