import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { clientsClaim } from 'workbox-core';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[];
};

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
clientsClaim();

registerRoute(
  ({ request, url }) => request.mode === 'navigate' &&
    url.origin === self.location.origin &&
    (url.pathname === self.registration.scope.replace(url.origin, '') || url.pathname.endsWith('/index.html')),
  createHandlerBoundToURL('index.html')
);

self.addEventListener('message', event => {
  const data: unknown = event.data;
  if (!data || typeof data !== 'object' || !('type' in data) || data.type !== 'ACTIVATE_UPDATE') return;
  const port = event.ports[0];
  if (!port) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.filter(client => client.url.startsWith(self.registration.scope)).length > 1) {
      port.postMessage({ status: 'blocked' });
      return;
    }
    port.postMessage({ status: 'activating' });
    await self.skipWaiting();
  })());
});
