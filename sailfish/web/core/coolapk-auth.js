/*
 * cooapk_web — 酷安 Token V3 离线签名与游客设备码（前端实现）。
 *
 * 算法参考 coolapk-desktop（MIT 许可证，https://github.com/daimiaopeng/coolapk-desktop）
 * 公开的 auth.rs 签名规范独立实现；字符表 auth_blob 同样取自该 MIT 仓库。
 * 本模块仅用于个人学习交流的非官方客户端，与酷安官方无任何隶属关系。
 *
 * UMD：浏览器挂 globalThis.CoolapkAuth；Node 可 require 测试。
 */
;(function (root) {
  'use strict';

  var APP_ID = 'com.coolapk.market';
  var APP_CODE = 2604201;
  var STD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  // 设备码主机模板：仅使用公开打包的机型信息，不读取真实硬件标识。
  var DEVICE_MODEL = 'Redmi;Redmi;23113RKC6C;AQ3A.250226.002;';
  var USER_AGENT = 'Dalvik/2.1.0 (Linux; U; Android 16; 23113RKC6C Build/AQ3A.250226.002) (#Build; Redmi; 23113RKC6C; AQ3A.250226.002; 16) +CoolMarket/16.2.0-2604201-universal';

  // 签名字符表（base64 打包，来自 coolapk-desktop MIT 仓库的 auth_blob.b64）。
  var AUTH_BLOB_B64 = 'VFRCVU9GUXNRMEVsTFVNa1dERWpRU0VzVXlFbUxETkFVeTFEUEZZdUl5MGlNVU01SXpCVUpGY3RNeWtoTVVRMUpTMURPU1V4TXpoUUxWTXdWMDBzSXloU01UUXNXVEZEUkZFd1EwUlZNU1FrVVMwaktTTXRKRGhZTFZRa1VqRXpLU1FzTTBCVkxUUXdVaTAwTlNNc00yQlhMVk1sSkMxRE5GbE5MQ1EwV1RFekxTUXhRMEVoTEVNbElqRXpLRmN3TXowbExpTkVWekVqUFNZdU5Ea2tMRk13Vml4VEtGa3RRemhYTEZNc1dDNGpMU1l0VTJCVFRUQTBMRkV1TXpoVExqTWhJakZETUZNc0kwQlZMQ1FrVUN3ekpTSXNJekJTTUVNOFVDeEVMU0l0STJCUUxVUW9VeTBqTEZNc0l5VWtNRlF3VmswdFJDeFlNVE1sSkM0ME5TRXdVMFJRTEZNaElpMGtOU013VTJCUUxqTmdVeXdqT0ZFc05DeFRMRU13V0N4VUxTRXRJeVJUTEROQkl5MDBKRlpOTVVNc1VEQkVKRmd0TkMwa0xEUWtXQzFETUZNeFJDa2pMVk0wVml4VE1GZ3hJeTBtTFZNeEpTMHpKRlF4TTJCUUxTUTRXVEJETUZNdUkwVWhUU3d6UEZndFJEQlJNRE5FVVMwak9GWXVKRGtsTVNRMFV6QXpOU013UkRra01UTWtWU3hVTUZRdFJDeFlNVE5GSXl4RUxGWXNJelVoTGlRMFYwMHhOQ3hWTENNMFZ5NHpKRlV4TkN4VExGUTRWeTRqWUZZeEpEVWpMVU13VXpGRFBGSXNNMEVsTERNc1ZEQTBPU011TkNrbUxFUWtWaXhFTVNKTkxUTW9VaXd6TEZjdFUwUlFMaVF3VlRGREpTVXdVeWtqTVVNaEl5MHpJU1VzSTBFak1UTXdVUzFVTkZjeFJERWxMVVF0SlM0a05GSXNJemhaVFRCVFlGRXdReVJZTFNNbElTNDBMRmdzVkRSWkxVUW9XVEJEUUZZdFJDeFdMak5FVkRCRE1Ga3RORFVsTEZRNFZTMVVKRmd3TXpSV0xEUTRVVTB3UXkwbUxVUTRXUzFUTVNNc1V5VWlNVU5BVVN4VUxGWXVJMFJVTGlNc1dERkVMRk14STJCUUxWTTBXUzRrT0Zjd00wUlhMVk1vV0MwaktGRXhMQ00wVml4VE5GQXRSRFJXTFVRbEpDMVRKRkF3TkN4Z1lB';

  var md5 = (typeof module === 'object' && module.exports)
    ? require('../lib/md5.js')
    : root.md5;
  var bcrypt = (typeof module === 'object' && module.exports)
    ? require('../lib/bcrypt.js')
    : (root.dcodeIO && root.dcodeIO.bcrypt);

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.prototype.slice.call(new TextEncoder().encode(str));
    }
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function utf8Decode(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    }
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i] & 0xff);
    return out;
  }

  function b64encode(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i] & 0xff;
      var has1 = i + 1 < bytes.length;
      var has2 = i + 2 < bytes.length;
      var b1 = has1 ? bytes[i + 1] & 0xff : 0;
      var b2 = has2 ? bytes[i + 2] & 0xff : 0;
      out += STD_ALPHABET.charAt(b0 >> 2);
      out += STD_ALPHABET.charAt(((b0 & 3) << 4) | (b1 >> 4));
      out += has1 ? STD_ALPHABET.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=';
      out += has2 ? STD_ALPHABET.charAt(b2 & 63) : '=';
    }
    return out;
  }

  function b64decode(text) {
    var clean = String(text).replace(/[^A-Za-z0-9+/]/g, '');
    var out = [];
    var buffer = 0;
    var bits = 0;
    for (var i = 0; i < clean.length; i++) {
      var idx = STD_ALPHABET.indexOf(clean.charAt(i));
      if (idx < 0) throw new Error('invalid base64 character');
      buffer = ((buffer << 6) | idx) >>> 0;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out.push((buffer >>> bits) & 0xff);
      }
    }
    return out;
  }

  function bytesToAscii(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i] & 0xff);
    return out;
  }

  function shiftLastChar(value, shift) {
    if (!value.length) throw new Error('cannot shift an empty salt');
    var last = value.charAt(value.length - 1);
    var index = STD_ALPHABET.indexOf(last);
    if (index < 0) throw new Error('salt contains a non-base64 character');
    var shifted = ((index + shift) % 64 + 64) % 64;
    return value.slice(0, value.length - 1) + STD_ALPHABET.charAt(shifted);
  }

  function tokenAt(deviceCode, timestamp) {
    var blob = b64decode(AUTH_BLOB_B64);
    var index = (((timestamp + APP_CODE) % 100) * 4 + 0x80);
    if (index < 0 || index + 0x80 > blob.length) throw new Error('auth blob lookup exceeded its bounds');
    var chunk = bytesToAscii(blob.slice(index, index + 0x80));
    var segment = utf8Decode(b64decode(chunk));

    var plain = APP_ID + '&' + segment + '&' + md5(deviceCode) + '&' + timestamp + '&' + APP_CODE;
    var password = md5(b64encode(utf8Bytes(plain)));
    var saltSource = b64encode(utf8Bytes(timestamp.toString(16) + '/' + md5(plain)));
    var salt22 = shiftLastChar(saltSource.replace(/=+$/, '').slice(0, 22), -5);
    if (salt22.length !== 22 || !/^[./A-Za-z0-9]{22}$/.test(salt22)) {
      throw new Error('invalid bcrypt salt');
    }
    var hash = bcrypt.hashSync(password, '$2y$04$' + salt22);
    return 'v3' + b64encode(utf8Bytes(hash)).replace(/=+$/, '');
  }

  function buildHeaders(deviceCode, timestamp) {
    return {
      'User-Agent': USER_AGENT,
      'X-App-Token': tokenAt(deviceCode, timestamp),
      'X-App-Device': deviceCode,
      'X-Requested-With': 'XMLHttpRequest',
      'X-Sdk-Int': '36',
      'X-Sdk-Locale': 'zh-CN',
      'X-App-Mode': 'universal',
      'X-App-Channel': 'coolapk',
      'X-App-Id': APP_ID,
      'X-App-Version': '16.2.0',
      'X-App-Code': String(APP_CODE),
      'X-Api-Version': '16',
      'X-App-Supported': String(APP_CODE),
      'X-Dark-Mode': '0'
    };
  }

  // 某些时间点生成的盐不满足 bcrypt 字符表，最多向后探测 15 秒。
  function getHeaders(deviceCode) {
    if (!deviceCode) throw new Error('device code is required');
    var now = Math.floor(Date.now() / 1000);
    var lastError = null;
    for (var offset = 0; offset <= 15; offset++) {
      try {
        return buildHeaders(deviceCode, now + offset);
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error('failed to generate Coolapk token: ' + (lastError ? lastError.message : 'unknown'));
  }

  function randomBytes(count) {
    if (root.crypto && typeof root.crypto.getRandomValues === 'function') {
      var buf = new Uint8Array(count);
      root.crypto.getRandomValues(buf);
      return Array.prototype.slice.call(buf);
    }
    var out = [];
    for (var i = 0; i < count; i++) out.push(Math.floor(Math.random() * 256) & 0xff);
    return out;
  }

  function randomDigits(count) {
    var bytes = randomBytes(count);
    var out = '';
    for (var i = 0; i < count; i++) out += String(bytes[i] % 10);
    return out;
  }

  function randomHex(bytes) {
    var raw = randomBytes(bytes);
    var out = '';
    for (var i = 0; i < raw.length; i++) {
      out += ('0' + raw[i].toString(16)).slice(-2);
    }
    return out;
  }

  // 设备码格式：{数盟ID};{3个空字段};{厂商};{品牌};{机型};{Build};{OAID}
  // → Base64 → 字符逆序 → 剔除 = 与换行（编码格式为公开文档所述）。
  function makeDeviceCode() {
    var raw = 'DU' + randomDigits(15) + ';;;' + DEVICE_MODEL + randomHex(16);
    return b64encode(utf8Bytes(raw)).split('').reverse().join('').replace(/[=\r\n]/g, '');
  }

  // 从设备码中解出数盟设备 ID（第一个分号字段），用于注入登录会话
  function getDeviceIdFromCode(code) {
    try {
      var raw = utf8Decode(b64decode(code.split('').reverse().join('')));
      return (raw.split(';')[0] || '').trim();
    } catch (error) {
      return '';
    }
  }

  // 由官方数盟设备 ID（DU...）构造完整设备码（原版 generate_device_code_with_device_id 规范）
  function makeDeviceCodeWithId(deviceId, model, build) {
    deviceId = String(deviceId || '').trim();
    if (!deviceId) return '';
    model = model || '23113RKC6C';
    build = build || 'UKQ1.230804.001';
    var raw = deviceId + '; ; ; ; Xiaomi; Xiaomi; ' + model + '; ' + build + '; ';
    return b64encode(utf8Bytes(raw)).split('').reverse().join('').replace(/[=\r\n]/g, '');
  }

  // 账号态设备码：由 UID 派生 Android ID（原版 coolapk-desktop 规范），
  // 机型/build 与账号态一致；生成后由调用方持久化，之后固定不变。
  function makeDeviceCodeForUid(uid) {
    uid = String(uid == null ? '' : uid);
    if (!uid) return makeDeviceCode();
    var digest = md5(uid); // 32 位 hex
    // 取前 8 字节并按小端序组装为 16 位 hex Android ID
    var bytes = [];
    for (var i = 0; i < 8; i++) bytes.push(parseInt(digest.substr(i * 2, 2), 16));
    var hex = '';
    for (var j = 7; j >= 0; j--) hex += ('0' + bytes[j].toString(16)).slice(-2);
    var raw = hex + '; ; ; ; Xiaomi; Xiaomi; 23113RKC6C; UKQ1.230804.001; ';
    return b64encode(utf8Bytes(raw)).split('').reverse().join('').replace(/[=\r\n]/g, '');
  }

  function isValidDeviceCode(code) {
    if (!code || !/^[A-Za-z0-9]{40,}$/.test(code)) return false;
    try {
      var raw = utf8Decode(b64decode(code.split('').reverse().join('')));
      return raw.indexOf(';') > 0;
    } catch (error) {
      return false;
    }
  }

  // 根据是否登录返回对应设备码：登录态用 UID 派生的固定码，游客态用本地持久化的随机码。
  function getDeviceCodeForAuth(storage, uid) {
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (uid) {
      var accountCode = makeDeviceCodeForUid(uid);
      if (store) {
        try { store.setItem('cooapk_device_code', accountCode); } catch (error) { }
      }
      return accountCode;
    }
    return getDeviceCode(store);
  }

  function getDeviceCode(storage) {
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    var key = 'cooapk_device_code';
    if (store) {
      var saved = null;
      try { saved = store.getItem(key); } catch (error) { saved = null; }
      if (saved && isValidDeviceCode(saved)) return saved;
      var code = makeDeviceCode();
      try { store.setItem(key, code); } catch (error) { /* 只读存储时每次生成临时码 */ }
      return code;
    }
    return makeDeviceCode();
  }

  var CoolapkAuth = {
    getHeaders: getHeaders,
    getDeviceCode: getDeviceCode,
    getDeviceCodeForAuth: getDeviceCodeForAuth,
    makeDeviceCode: makeDeviceCode,
    makeDeviceCodeForUid: makeDeviceCodeForUid,
    getDeviceIdFromCode: getDeviceIdFromCode,
    makeDeviceCodeWithId: makeDeviceCodeWithId,
    isValidDeviceCode: isValidDeviceCode,
    tokenAt: tokenAt,
    b64encode: b64encode,
    b64decode: b64decode,
    utf8Decode: utf8Decode,
    USER_AGENT: USER_AGENT
  };

  root.CoolapkAuth = CoolapkAuth;
  if (typeof module === 'object' && module.exports) module.exports = CoolapkAuth;
})(typeof globalThis !== 'undefined' ? globalThis : this);
