importScripts("/controller/controller.sw.js");

let scramjetV1;
let ultraviolet;

self.addEventListener("fetch", (event) => {
  if (self.$scramjetController.shouldRoute(event)) {
    event.respondWith(self.$scramjetController.route(event));
    return;
  }

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  if (requestUrl.pathname.startsWith("/uv/")) {
    if (!ultraviolet) {
      importScripts("/ultraviolet/uv.bundle.js", "/uv.config.js", "/ultraviolet/uv.sw.js");
      ultraviolet = new UVServiceWorker();
    }
    if (ultraviolet.route(event)) event.respondWith(ultraviolet.fetch(event));
    return;
  }

  if (requestUrl.pathname.startsWith("/sj1/")) {
    if (!scramjetV1) {
      importScripts("/scramjet-v1/scramjet.all.js");
      scramjetV1 = new self.$scramjetLoadWorker().ScramjetServiceWorker();
    }
    event.respondWith(
      (async () => {
        await scramjetV1.loadConfig();
        return scramjetV1.fetch(event);
      })(),
    );
  }
});
