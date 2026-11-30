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
    "html{-webkit-tap-highlight-color:transparent}" +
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
    if (key === last && now - lastSent < 5000) return;
    last = key; lastSent = now;
    native("ClipprShell", "setBarColors", { top: top, bottom: bottom }).catch(function () {});
  }
  setInterval(syncBars, 300);
  document.addEventListener("visibilitychange", function () { last = ""; syncBars(); });
})();
