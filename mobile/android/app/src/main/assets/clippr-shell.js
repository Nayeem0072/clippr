// Injected by MainActivity at document start into every page of the Clippr site.
// Makes the site behave like an app inside the WebView, whatever frontend version is deployed.
(function () {
  if (window.__clipprShell) return;
  window.__clipprShell = true;

  function native(plugin, method, options) {
    var cap = window.Capacitor;
    if (!cap || !cap.nativePromise) return Promise.reject(new Error("Capacitor bridge missing"));
    return cap.nativePromise(plugin, method, options);
  }

  // 0. No marketing page in the app: logged-out visits to "/" go to the login screen.
  //    Runs before the site's router starts, and again for in-app navigations to "/".
  function homeTarget(url) {
    try {
      var u = new URL(url, location.href);
      if (u.origin === location.origin && u.pathname === "/" && !localStorage.getItem("auth_token")) {
        return "/login";
      }
    } catch (e) {}
    return null;
  }
  var startTarget = homeTarget(location.href);
  if (startTarget) history.replaceState(history.state, "", startTarget);
  ["pushState", "replaceState"].forEach(function (method) {
    var original = history[method];
    history[method] = function (state, title, url) {
      var target = url != null ? homeTarget(String(url)) : null;
      return original.call(this, state, title, target || url);
    };
  });

  // 1. Downloads. The WebView ignores <a download>, so blob:/data: downloads go to the native saver.
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var s = String(reader.result);
        resolve(s.slice(s.indexOf(",") + 1));
      };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsDataURL(blob);
    });
  }
  function isFileDownload(a) {
    return a && a.hasAttribute && a.hasAttribute("download") && /^(blob|data):/i.test(a.href || "");
  }
  function save(a) {
    var name = a.getAttribute("download") || "download";
    fetch(a.href)
      .then(function (r) { return r.blob(); })
      .then(function (blob) {
        return blobToBase64(blob).then(function (data) {
          return native("ClipprFiles", "save", { data: data, filename: name, mimeType: blob.type || "application/octet-stream" });
        });
      })
      .catch(function (err) { console.error("Clippr: download failed", err); });
  }
  // Programmatic a.click(), including on anchors that were never added to the page.
  var anchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isFileDownload(this)) return save(this);
    return anchorClick.apply(this, arguments);
  };
  // Real taps on download links.
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
    if (!isFileDownload(a)) return;
    e.preventDefault();
    save(a);
  }, true);

  // 2. Clipboard. navigator.clipboard.writeText can be refused in a WebView; use Android's clipboard.
  try {
    if (navigator.clipboard) {
      Object.defineProperty(navigator.clipboard, "writeText", {
        configurable: true,
        value: function (text) {
          return native("ClipprClipboard", "write", { text: String(text) }).then(function () {});
        },
      });
    }
  } catch (e) {}

  // 3. Touch feel: no grey tap flash, and no text selection or link callouts on buttons/navigation.
  var style = document.createElement("style");
  style.textContent =
    // overscroll-behavior: no stretch/bounce at the ends, which made the fixed nav jump.
    "html,body{-webkit-tap-highlight-color:transparent;overscroll-behavior-y:none}" +
    "button,a,nav,label,summary,[role=button],[role=menuitem],[role=tab],img,svg{" +
    "-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}";
  function addStyle() { (document.head || document.documentElement).appendChild(style); }
  // At document start there's no <html> yet.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addStyle);
  else addStyle();

  // 4. System bars take the colour of the page behind them (top bar / bottom nav), in every theme.
  function parseColor(c) {
    var m = c && c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    if (p.length >= 4 && p[3] < 0.5) return null; // mostly transparent: look further up
    return "#" + p.slice(0, 3).map(function (n) { return ("0" + Math.round(n).toString(16)).slice(-2); }).join("");
  }
  function colorAt(x, y) {
    var el = document.elementFromPoint(x, y);
    for (; el && el !== document.documentElement; el = el.parentElement) {
      var c = parseColor(getComputedStyle(el).backgroundColor);
      if (c) return c;
    }
    return parseColor(getComputedStyle(document.body || document.documentElement).backgroundColor);
  }
  var last = "", lastSent = 0;
  function syncBars() {
    if (document.visibilityState !== "visible" || !document.body) return;
    var w = window.innerWidth / 2;
    var top = colorAt(w, 1), bottom = colorAt(w, window.innerHeight - 1);
    if (!top || !bottom) return;
    var key = top + bottom, now = Date.now();
    if (key === last && now - lastSent < 1500) return; // re-send now and then: Android can reset the icons
    last = key; lastSent = now;
    native("ClipprShell", "setBarColors", { top: top, bottom: bottom }).catch(function () {});
  }
  setInterval(syncBars, 300);
  document.addEventListener("visibilitychange", function () { last = ""; syncBars(); });

  // 5. Splash screen: hide it once the site has rendered its layout (not the loading spinner),
  //    or straight away on pages that aren't the site (the offline page).
  var splashTimer = setInterval(function () {
    if (document.readyState === "loading") return;
    var root = document.getElementById("root");
    var ready = !root || document.querySelector(".app-main, .topnav-layout, .mobile-topbar");
    if (!ready) return;
    clearInterval(splashTimer);
    native("SplashScreen", "hide", { fadeOutDuration: 250 })
      .catch(function () {})
      .then(function () { setTimeout(function () { last = ""; syncBars(); }, 400); }); // after the fade
  }, 50);

  // 6. Pull down to refresh, when the page is scrolled to the top.
  var PULL_MAX = 110, PULL_TRIGGER = 70;
  var ptr = null, ptrIcon = null, startY = 0, startX = 0, pulling = false, pull = 0, refreshing = false;
  function makeIndicator() {
    ptr = document.createElement("div");
    ptr.setAttribute("aria-hidden", "true");
    ptr.style.cssText =
      "position:fixed;left:50%;top:0;z-index:2147483647;width:40px;height:40px;margin-left:-20px;" +
      "border-radius:50%;display:flex;align-items:center;justify-content:center;pointer-events:none;" +
      "background:var(--color-card,#26262e);color:var(--color-blue,#00c4ff);" +
      "box-shadow:0 2px 10px rgba(0,0,0,.35);transform:translateY(-60px);opacity:0";
    ptr.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
      'stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
    ptrIcon = ptr.firstChild;
    document.body.appendChild(ptr);
  }
  function setPull(px, animate) {
    if (!ptr) makeIndicator();
    var t = animate ? "transform .2s ease, opacity .2s ease" : "none";
    ptr.style.transition = t;
    ptrIcon.style.transition = t;
    ptr.style.transform = "translateY(" + (px - 50) + "px)";
    ptr.style.opacity = String(Math.min(1, px / PULL_TRIGGER));
    ptrIcon.style.transform = "rotate(" + px * 3 + "deg)";
  }
  // Somewhere a downward drag means something else: drawing, editors, inputs, scrolled panels.
  function blocksPull(el) {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.matches && el.matches("canvas, textarea, input, select, [contenteditable], .excalidraw, .cm-editor, [role=dialog]")) return true;
      if (el.scrollTop > 0) return true;
    }
    return false;
  }
  function atTop() {
    return (document.scrollingElement || document.documentElement).scrollTop <= 0;
  }
  document.addEventListener("touchstart", function (e) {
    pulling = false;
    if (refreshing || e.touches.length !== 1 || !atTop() || blocksPull(e.target)) { startY = -1; return; }
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
  }, { passive: true });
  document.addEventListener("touchmove", function (e) {
    if (startY < 0 || refreshing) return;
    var dy = e.touches[0].clientY - startY, dx = e.touches[0].clientX - startX;
    if (!pulling) {
      // Start only on a clearly downward drag from the top; otherwise leave the gesture alone.
      if (dy < 10 || Math.abs(dx) > dy || !atTop()) { if (dy < -5 || Math.abs(dx) > 10) startY = -1; return; }
      pulling = true;
    }
    e.preventDefault();
    pull = Math.min(PULL_MAX, Math.max(0, (dy - 10) * 0.5));
    setPull(pull, false);
  }, { passive: false });
  function endPull() {
    if (!pulling) return;
    pulling = false;
    if (pull >= PULL_TRIGGER) {
      refreshing = true;
      setPull(PULL_TRIGGER, true);
      ptrIcon.style.transition = "none";
      ptrIcon.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 700, iterations: Infinity });
      setTimeout(function () { location.reload(); }, 150);
    } else {
      setPull(0, true);
    }
    pull = 0;
  }
  document.addEventListener("touchend", endPull, { passive: true });
  document.addEventListener("touchcancel", endPull, { passive: true });
})();
