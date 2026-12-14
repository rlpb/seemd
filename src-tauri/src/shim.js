// Runs in every SeeMD window before the page. The page talks to its host through window.__seemd.host, an object with
// the shape of WebView2's window.chrome.webview (the interface the page was first written for): postMessage and
// "message" events, on top of Tauri's invoke. Where the page's files come from and which system it runs on come with it.
(function () {
  'use strict';
  if (window.__seemd) return;
  var listeners = [];
  var internals = window.__TAURI_INTERNALS__;
  function send(msg) {
    try { internals.invoke('host', { m: msg }); } catch (e) { /* the window is closing */ }
  }
  window.__seemd = {
    docRoot: __DOC_ROOT__,
    platform: __PLATFORM__,
    // Messages from the host arrive here (the host evaluates a call with the message as a JSON literal).
    receive: function (m) {
      for (var i = 0; i < listeners.length; i++) { try { listeners[i]({ data: m }); } catch (e) { console.error(e); } }
    },
    // The result of a test command (see the host's snapshot hook), handed back as JSON text.
    host: {
      postMessage: send,
      addEventListener: function (type, fn) { if (type === 'message') listeners.push(fn); },
      removeEventListener: function (type, fn) { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
    },
    answer: function (n, value) {
      var text;
      try { text = JSON.stringify(value === undefined ? null : value); } catch (e) { text = JSON.stringify(String(value)); }
      send({ t: 'dbgout', n: n, r: text });
    },
  };
  // Right-click: the host shows a native menu built from what is under the pointer; the page keeps its own record of
  // the target (it listens in the capture phase) to act on the chosen command.
  window.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    var t = e.target && e.target.closest ? e.target : null;
    var editable = !!(t && t.closest('textarea, input, [contenteditable=""], [contenteditable="true"]'));
    var sel = String(window.getSelection ? window.getSelection() : '');
    send({
      t: 'ctxmenu',
      link: !!(t && t.closest('a[href]')),
      image: !!(t && t.closest('img, .mermaid')),
      editable: editable,
      selection: sel.length > 0,
    });
  });
})();
