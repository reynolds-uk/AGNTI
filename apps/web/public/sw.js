// What a phone shows when AGNTI can't be reached. Opened from the Home Screen without this, there is only an empty page.
// It keeps one page, away.html, which says what to look at. Nothing of the owner's is kept here, and every page and every
// call goes to AGNTI as before: an old version of the app is never shown.
// And it shows the notices AGNTI sends, and opens the page one speaks of. Nothing of them is kept here either.
// The end of the name is taken from what away.html holds: a phone fetches that page again only when this file changes. Never take
// this file away. Phones would keep the last one they saw: put one in its place that ends itself (registration.unregister).
var KEPT = "agnti-away-98b3d517";
var PAGE = "/away.html";
// A computer that sleeps does not refuse, it stays silent.
var WAIT_MS = 12000;
// How long an open page has to say that it goes where a notice leads. The page above can't, nor can one from before there were notices.
var ANSWER_MS = 3000;

self.addEventListener("install", function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(KEPT).then(function (kept) { return kept.add(new Request(PAGE, { cache: "reload" })); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) { return n.indexOf("agnti-away-") === 0 && n !== KEPT; }).map(function (n) { return caches.delete(n); }));
  }));
});

self.addEventListener("fetch", function (e) {
  // A file that is made while one waits, such as everything taken out, may take its time.
  if (e.request.mode !== "navigate" || e.request.method !== "GET" || new URL(e.request.url).pathname.indexOf("/api/") === 0) return;
  var away = function (or) { return caches.match(PAGE).then(function (page) { return page || or; }); };
  e.respondWith(new Promise(function (answer) {
    var late = setTimeout(function () { answer(away(Response.error())); }, WAIT_MS);
    fetch(e.request).then(function (reply) {
      clearTimeout(late);
      // The private network is there and AGNTI behind it is not, as while it is being updated.
      answer(reply.status >= 502 && reply.status <= 504 ? away(reply) : reply);
    }, function () {
      clearTimeout(late);
      answer(away(Response.error()));
    });
  }));
});

/** A page of AGNTI's own, or the first one. */
function pathOf(open) {
  try {
    var url = new URL(typeof open === "string" ? open : "/", self.location.origin);
    var path = url.pathname + url.search;
    // Two strokes at the start would name another site.
    return url.origin === self.location.origin && path.indexOf("//") !== 0 ? path : "/";
  } catch (e) { return "/"; }
}

self.addEventListener("push", function (e) {
  var said = null;
  try { said = e.data.json(); } catch (x) { /* Shown all the same: a phone that is sent a notice and shows none soon gets no more. */ }
  var title = said && typeof said.title === "string" && said.title !== "" ? said.title : "There is something to see in AGNTI";
  // No picture: it would be fetched from AGNTI, and a phone whose private network is off would wait for it and show nothing.
  e.waitUntil(self.registration.showNotification(title, { data: { open: pathOf(said && said.open) } }));
});

self.addEventListener("notificationclick", function (e) {
  var path = pathOf(e.notification.data && e.notification.data.open);
  var anew = function () { return self.clients.openWindow(path); };
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (all) {
    var there = all.filter(function (w) { return w.focused; })[0] || all[0];
    if (!there) return anew();
    // The page goes there by itself, so what was typed in it and not sent is not lost.
    var goes = new Promise(function (answer) {
      var line = new MessageChannel();
      line.port1.onmessage = function () { answer(true); };
      setTimeout(function () { answer(false); }, ANSWER_MS);
      there.postMessage({ open: path }, [line.port2]);
    });
    return there.focus().then(function () { return goes; }).then(function (went) { return went ? undefined : there.navigate(path); }).catch(anew);
  }));
});
