/*
 * API 探针：用与桌面应用完全相同的前端签名模块，实测酷安公开接口。
 *   node tools/api-probe.cjs [path]
 */
'use strict';
const auth = require('../web/core/coolapk-auth.js');

async function probe(path) {
  const device = auth.getDeviceCode(null);
  const headers = auth.getHeaders(device);
  const started = Date.now();
  const res = await fetch('https://api.coolapk.com' + path, { headers });
  const text = await res.text();
  const elapsed = Date.now() - started;
  let json = null;
  try { json = JSON.parse(text); } catch (error) { /* 非 JSON 响应 */ }
  console.log('GET ' + path);
  console.log('http=' + res.status + ' code=' + (json ? json.code : '-') +
    ' bytes=' + text.length + ' elapsed_ms=' + elapsed);
  if (json && json.message) console.log('message=' + json.message);
  const data = json && json.data;
  if (Array.isArray(data)) {
    console.log('items=' + data.length);
    for (const item of data.slice(0, 3)) {
      const kind = item.entityType || item.entityTemplate || '?';
      const who = item.username || item.title || '';
      const text2 = String(item.message || '').replace(/\s+/g, ' ').slice(0, 50);
      console.log(' - [' + kind + '] ' + who + ' :: ' + text2);
    }
  } else if (!json) {
    console.log(text.slice(0, 300));
  }
  return json;
}

(async () => {
  const path = process.argv[2] || '/v6/main/indexV8?page=1';
  const json = await probe(path);
  if (!json || json.code !== 200) process.exit(2);
})().catch(error => { console.error('FAIL', error.message); process.exit(1); });
