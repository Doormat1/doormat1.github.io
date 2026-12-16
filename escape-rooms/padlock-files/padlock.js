/* Shared code for the escape room padlock: scrambling, checking and signing. */
(function () {
  'use strict';
  var subtle = window.crypto && window.crypto.subtle;
  var enc = new TextEncoder(), dec = new TextDecoder();
  var SLOW = 200000;          // rounds used to scramble each digit and the full code
  var SIG = 64;               // signature length in bytes
  var MODES = ['which', 'count', 'none'];

  function b64(bytes) {
    var s = '';
    bytes.forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64(text) {
    var s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, function (c) { return c.charCodeAt(0); });
  }
  function random(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function join(parts) {
    var out = [];
    parts.forEach(function (p) { p.forEach(function (b) { out.push(b); }); });
    return Uint8Array.from(out);
  }
  function same(a, b) {
    return a.length === b.length && a.every(function (x, i) { return x === b[i]; });
  }

  async function stretch(text, salt, rounds, length) {
    var key = await subtle.importKey('raw', enc.encode(text), 'PBKDF2', false, ['deriveBits']);
    var bits = await subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: rounds }, key, 256);
    return new Uint8Array(bits).slice(0, length);
  }
  async function aes(raw, iv, data, encrypting) {
    var key = await subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    var run = encrypting ? 'encrypt' : 'decrypt';
    return new Uint8Array(await subtle[run]({ name: 'AES-GCM', iv: iv }, key, data));
  }
  function digitHash(salt, i, digit) { return stretch('digit ' + i + ' ' + digit, salt, SLOW, 3); }
  function codeKey(salt, code) { return stretch('code ' + code, salt, SLOW, 32); }
  var ZERO = new Uint8Array(12); // safe: every padlock has its own salt, so its own key

  /* ---- teacher side ---- */

  // The vault holds the signing key and the look-up key, locked with the teacher password.
  async function openVault(vault, password) {
    var key = await stretch(password.normalize('NFC'), unb64(vault.salt), vault.rounds, 32);
    return JSON.parse(dec.decode(await aes(key, unb64(vault.iv), unb64(vault.data), false)));
  }
  async function lockVault(keys, password) {
    var salt = random(16), iv = random(12), rounds = 600000;
    var key = await stretch(password.normalize('NFC'), salt, rounds, 32);
    var data = await aes(key, iv, enc.encode(JSON.stringify(keys)), true);
    return { rounds: rounds, salt: b64(salt), iv: b64(iv), data: b64(data) };
  }

  async function make(opts, keys) {
    var salt = random(8), iv = random(12), n = opts.code.length;
    var digits = [];
    if (opts.mode !== 'none') {
      digits = await Promise.all(opts.code.split('').map(function (d, i) { return digitHash(salt, i, d); }));
    }
    var lookup = await aes(unb64(keys.look), iv, enc.encode(opts.code), true);
    var message = await aes(await codeKey(salt, opts.code), ZERO, enc.encode(opts.message), true);
    var body = join([
      [2, n, MODES.indexOf(opts.mode), opts.wait / 5, opts.relock / 5, opts.clear / 5], salt, join(digits), iv, lookup,
      [message.length >> 8, message.length & 255], message, enc.encode(opts.title)
    ]);
    var signer = await subtle.importKey('pkcs8', unb64(keys.sign),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    var sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, body));
    return b64(join([sig, body]));
  }

  async function reveal(lock, keys) {
    return {
      title: lock.title, mode: lock.mode, wait: lock.wait, relock: lock.relock, clear: lock.clear,
      code: dec.decode(await aes(unb64(keys.look), lock.iv, lock.lookup, false))
    };
  }

  /* ---- student side ---- */

  // Reads a padlock and rejects it unless it was made with the teacher password.
  async function read(text, pub) {
    var all = unb64(text), sig = all.slice(0, SIG), body = all.slice(SIG);
    var key = await subtle.importKey('raw', unb64(pub),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    var ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, body);
    if (!ok || body[0] < 1 || body[0] > 2) throw new Error('Not a valid padlock');
    var at = 4;
    function take(n) { at += n; return body.slice(at - n, at); }
    var lock = { length: body[1], mode: MODES[body[2]], wait: body[3] * 5, relock: 0, clear: 0 };
    if (body[0] === 2) { // version 1 links, made before these settings existed, still work
      var times = take(2);
      lock.relock = times[0] * 5; lock.clear = times[1] * 5;
    }
    lock.salt = take(8);
    lock.id = b64(lock.salt);
    lock.digits = [];
    if (lock.mode !== 'none') for (var i = 0; i < lock.length; i++) lock.digits.push(take(3));
    lock.iv = take(12);
    lock.lookup = take(lock.length + 16);
    var size = take(2);
    lock.message = take(size[0] * 256 + size[1]);
    lock.title = dec.decode(body.slice(at));
    return lock;
  }

  // entries: array of '0'-'9' or ''. Returns { open, message, marks } (marks: true/false/null).
  async function check(lock, entries) {
    var marks = null;
    if (lock.mode !== 'none') {
      marks = await Promise.all(entries.map(async function (d, i) {
        return d === '' ? null : same(await digitHash(lock.salt, i, d), lock.digits[i]);
      }));
      if (!marks.every(function (m) { return m === true; })) return { open: false, marks: marks };
    }
    try {
      var text = await aes(await codeKey(lock.salt, entries.join('')), ZERO, lock.message, false);
      return { open: true, message: dec.decode(text), marks: marks };
    } catch (e) {
      return { open: false, marks: marks };
    }
  }

  /* ---- short codes, kept on the padlock server ---- */

  // Sent as plain text because Google Apps Script cannot answer the browser's check before a JSON request.
  async function ask(server, action, details) {
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 25000);
    try {
      var reply = await fetch(server, {
        method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action }, details))
      });
      return await reply.json();
    } catch (e) {
      return { error: 'offline' };
    } finally { clearTimeout(timer); }
  }
  function tidyId(text) { return text.toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  /* ---- colours and background ---- */

  function light(hex) { // how bright a colour looks, from 0 to 1
    return [1, 3, 5].reduce(function (sum, at, i) {
      var c = parseInt(hex.substr(at, 2), 16) / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    }, 0);
  }
  // Applies a look to an element. Text switches between dark and light so it stays readable on any colour.
  // failed is called if the background image will not load.
  function dress(el, look, failed) {
    look = look || {};
    var old = el.querySelector(':scope > .backdrop');
    if (old) old.remove();
    el.classList.remove('has-image');
    [['page', '--door', '--paint'], ['lock', '--brass', '--on-lock']].forEach(function (set) {
      var colour = look[set[0]];
      if (!/^#[0-9a-f]{6}$/i.test(colour || '')) { el.style.removeProperty(set[1]); el.style.removeProperty(set[2]); return; }
      el.style.setProperty(set[1], colour);
      el.style.setProperty(set[2], light(colour) > 0.2 ? '#1b2226' : '#ffffff');
    });
    var image = look.image || '';
    if (!/^([a-z]{1,20}|https:\/\/\S+)$/.test(image)) return;
    var img = document.createElement('img');
    img.className = 'backdrop'; img.alt = ''; img.referrerPolicy = 'no-referrer';
    img.onload = function () { el.classList.add('has-image'); };
    img.onerror = function () { img.remove(); el.classList.remove('has-image'); if (failed) failed(); };
    img.src = image.indexOf('https://') === 0 ? image : 'padlock-files/backgrounds/' + image + '.svg';
    el.prepend(img);
  }

  window.Padlock = {
    dress: dress,
    ask: ask, tidyId: tidyId,
    supported: !!subtle, read: read, check: check, make: make, reveal: reveal,
    openVault: openVault, lockVault: lockVault, b64: b64
  };
})();
