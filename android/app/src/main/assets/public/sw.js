/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-cd5fc262'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "c16a02de8aa33e10f4702036db68fa99"
  }, {
    "url": "pwa-512x512.png",
    "revision": "be99ef9107284b639d16b4adfe23219e"
  }, {
    "url": "pwa-192x192.png",
    "revision": "6fba7e7d6b599c44d4d26fb45b2fc960"
  }, {
    "url": "index.html",
    "revision": "2e11d5f975553068cad7462c2fc274b1"
  }, {
    "url": "icon.svg",
    "revision": "d3ac1020be47a873ac66182825ffcc47"
  }, {
    "url": "favicon.svg",
    "revision": "1d75bdb6aa68cff5a26abfa7cc8ceff0"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "4b0bcca5ee34fff852ff8f5f124747ca"
  }, {
    "url": "assets/workbox-window.prod.es5-BBnX5xw4.js",
    "revision": null
  }, {
    "url": "assets/index-DIzD7tKY.css",
    "revision": null
  }, {
    "url": "assets/index-CMV0vy2N.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "4b0bcca5ee34fff852ff8f5f124747ca"
  }, {
    "url": "favicon.svg",
    "revision": "1d75bdb6aa68cff5a26abfa7cc8ceff0"
  }, {
    "url": "icon.svg",
    "revision": "d3ac1020be47a873ac66182825ffcc47"
  }, {
    "url": "pwa-192x192.png",
    "revision": "6fba7e7d6b599c44d4d26fb45b2fc960"
  }, {
    "url": "pwa-512x512.png",
    "revision": "be99ef9107284b639d16b4adfe23219e"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "c16a02de8aa33e10f4702036db68fa99"
  }, {
    "url": "manifest.webmanifest",
    "revision": "c1f1ede26723bb34429e9b7a91f6e485"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//, /^\/socket\.io\//]
  }));
  workbox.registerRoute(/^\/api\/.*/i, new workbox.NetworkOnly(), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/tile\.openstreetmap\.org\/.*/i, new workbox.StaleWhileRevalidate({
    "cacheName": "osm-tiles-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 80,
      maxAgeSeconds: 604800
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
