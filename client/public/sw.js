importScripts("/controller/controller.sw.js");
importScripts("/sj1/scramjet.all.js");
importScripts("/ultraviolet/uv.bundle.js", "/uv.config.js", "/ultraviolet/uv.sw.js");

const scramjetV1 = new self.$scramjetLoadWorker().ScramjetServiceWorker();
const ultraviolet = new UVServiceWorker();

self.addEventListener("fetch", (event) => {
  if (self.$scramjetController.shouldRoute(event)) {
    event.respondWith(self.$scramjetController.route(event));
    return;
  }

  const requestUrl = new URL(event.request.url);
  if (ultraviolet.route(event)) {
    event.respondWith(ultraviolet.fetch(event));
    return;
  }

  if (requestUrl.origin === self.location.origin && requestUrl.pathname.startsWith("/sj1/")) {
    event.respondWith(
      (async () => {
        await scramjetV1.loadConfig();
        return scramjetV1.fetch(event);
      })(),
    );
  }
});
