/*
 * cooapk_web — 平台宿主桥（前端与 OS 解耦层）。
 *
 * Windows 上走 WebView2 postMessage；未来迁移至 Linux / Android / ARM64 时，
 * 只需按相同接口提供对应平台桥接实现，前端业务代码无需修改。
 */
;(function (root) {
  'use strict';

  function hasHost() {
    return typeof window !== 'undefined' &&
      window.chrome && window.chrome.webview &&
      typeof window.chrome.webview.postMessage === 'function';
  }

  var seq = 0;
  var pending = Object.create(null);

  function handle(data) {
    if (!data || typeof data.id === 'undefined' || typeof data.ok === 'undefined') return false;
    var entry = pending[data.id];
    if (!entry) return false;
    delete pending[data.id];
    entry.resolve({
      ok: !!data.ok,
      status: data.status || 0,
      body: typeof data.body === 'string' ? data.body : '',
      error: data.error || null
    });
    return true;
  }

  function call(action, payload) {
    if (!hasHost()) {
      return Promise.resolve({ ok: false, status: 0, body: '', error: 'bridge-unavailable' });
    }
    return new Promise(function (resolve) {
      var id = ++seq;
      pending[id] = { resolve: resolve };
      var msg = Object.assign({ bridge: 1, id: id, action: action }, payload || {});
      window.chrome.webview.postMessage(msg);
    });
  }

  function request(method, path, options) {
    options = options || {};
    return call('api', {
      method: String(method || 'GET').toUpperCase(),
      path: String(path || '/'),
      headers: options.headers || {},
      form: options.form || null,
      guest: !!options.guest,
      origin: options.origin || 'https://api.coolapk.com'
    });
  }

  function openExternal(url) {
    if (hasHost()) window.chrome.webview.postMessage({ bridge: 1, external: String(url || '') });
  }

  if (hasHost() && typeof window.chrome.webview.addEventListener === 'function') {
    window.chrome.webview.addEventListener('message', function (event) {
      handle(event.data);
    });
  }

  var CoolapkBridge = {
    hasHost: hasHost,
    call: call,
    request: request,
    openExternal: openExternal,
    handle: handle
  };
  root.CoolapkBridge = CoolapkBridge;
  if (typeof module === 'object' && module.exports) module.exports = CoolapkBridge;
})(typeof globalThis !== 'undefined' ? globalThis : this);
