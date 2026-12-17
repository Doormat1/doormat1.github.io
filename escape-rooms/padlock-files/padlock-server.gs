/*
 * Escape room padlock server, for Google Apps Script (free).
 * See SETUP.txt for how to set it up.
 *
 * Type your own password between the quotes IN YOUR GOOGLE COPY ONLY.
 * Never put a real password in the copy on GitHub: everyone can read that one.
 */
const TEACHER_PASSWORD = '';

/* Forgotten the password? Type a new one above, save, choose resetPassword in the toolbar and press Run. */
function resetPassword() {
  if (TEACHER_PASSWORD.length < 12) throw new Error('Type a password of at least 12 characters at the top first.');
  storePassword(TEACHER_PASSWORD);
}

const LETTERS = 'BCDFGHJKMNPQRTVWXYZ2346789'; // no vowels, 0, 1, 5, L or S: no accidental words or mix-ups
const MOST_PADLOCKS = 1000;       // the least recently used are removed after this
const WRONG_TRIES_A_MINUTE = 100; // for one padlock, across a whole class
const MODES = ['which', 'count', 'none'];
const props = PropertiesService.getScriptProperties();

function doGet() {
  return ContentService.createTextOutput('The padlock server is running.');
}

function doPost(e) {
  let reply;
  try {
    const ask = JSON.parse(e.postData.contents);
    const actions = { info: info, check: check, login: login, load: load, save: save, password: changePassword };
    reply = Object.prototype.hasOwnProperty.call(actions, ask.action) ? actions[ask.action](ask) : { error: 'unknown' };
  } catch (err) {
    console.error(err);
    reply = { error: 'server' };
  }
  return ContentService.createTextOutput(JSON.stringify(reply)).setMimeType(ContentService.MimeType.JSON);
}

/* ---- students ---- */

function info(ask) {
  const lock = find(ask.id);
  if (!lock) return { error: 'missing' };
  return { title: lock.title, length: lock.code.length, mode: lock.mode, wait: lock.wait, relock: lock.relock, clear: lock.clear, look: lock.look };
}

// The right code never leaves this server. Students only ever get back what the teacher chose to show.
function check(ask) {
  const lock = find(ask.id);
  if (!lock) return { error: 'missing' };
  const entries = ask.entries;
  if (!Array.isArray(entries) || entries.length !== lock.code.length) return { error: 'changed' };

  const cache = CacheService.getScriptCache(), counter = 'wrong ' + tidy(ask.id);
  const wrong = Number(cache.get(counter)) || 0;
  if (wrong >= WRONG_TRIES_A_MINUTE) return { error: 'busy' };

  const marks = entries.map(function (d, i) { return d === '' ? null : d === lock.code[i]; });
  const right = marks.filter(function (m) { return m === true; }).length;
  if (right === lock.code.length) {
    touch(tidy(ask.id), lock);
    return { open: true, message: lock.message };
  }
  if (lock.mode !== 'which' && marks.indexOf(null) > -1) return { error: 'unfinished' };
  if (marks.indexOf(false) > -1) cache.put(counter, String(wrong + 1), 60);
  if (lock.mode === 'which') return { open: false, marks: marks };
  return lock.mode === 'count' ? { open: false, right: right } : { open: false };
}

/* ---- teachers: every one of these needs the password ---- */

// The version tells the website what this script can do.
function login(ask) { return refuse(ask) || { ok: true, version: 2 }; }

function load(ask) {
  const no = refuse(ask);
  if (no) return no;
  const lock = find(ask.id);
  return lock ? { lock: lock } : { error: 'missing' };
}

function save(ask) {
  const no = refuse(ask);
  if (no) return no;
  const from = ask.lock || {};
  const lock = {
    title: String(from.title || '').trim().slice(0, 60), code: String(from.code || ''), mode: from.mode,
    wait: seconds(from.wait), relock: seconds(from.relock), clear: seconds(from.clear),
    message: String(from.message || '').trim().slice(0, 140), look: tidyLook(from.look), used: today()
  };
  if (!lock.title || !/^\d{3,12}$/.test(lock.code) || MODES.indexOf(lock.mode) < 0) return { error: 'invalid' };

  const guard = LockService.getScriptLock();
  guard.waitLock(10000); // one save at a time, so two teachers never get the same short code
  try {
    let id = tidy(ask.id);
    if (id) {
      if (!find(id)) return { error: 'missing' };
    } else {
      makeRoom();
      do { id = newId(); } while (find(id));
    }
    props.setProperty('lock ' + id, JSON.stringify(lock));
    return { id: id };
  } finally { guard.releaseLock(); }
}

function changePassword(ask) {
  const no = refuse(ask);
  if (no) return no;
  if (String(ask.next || '').length < 12) return { error: 'invalid' };
  storePassword(String(ask.next));
  return { ok: true };
}

/* ---- helpers ---- */

function tidy(id) { return String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function seconds(n) { return Math.max(0, Math.min(600, Math.round(Number(n) || 0))); }
function tidyLook(look) {
  look = look || {};
  const colour = function (c) { return /^#[0-9a-f]{6}$/i.test(c) ? c : undefined; };
  const image = String(look.image || '');
  // Either the name of a ready-made background or the address of an image.
  return {
    page: colour(look.page), lock: colour(look.lock),
    image: /^[a-z]{1,20}$/.test(image) || /^https:\/\/\S{4,500}$/.test(image) ? image : undefined
  };
}
function today() { return new Date().toISOString().slice(0, 10); }
function find(id) {
  const text = tidy(id) && props.getProperty('lock ' + tidy(id));
  return text ? JSON.parse(text) : null;
}
function touch(id, lock) {
  if (lock.used === today()) return;
  lock.used = today();
  props.setProperty('lock ' + id, JSON.stringify(lock));
}
function newId() {
  let id = '';
  for (let i = 0; i < 4; i++) id += LETTERS.charAt(Math.floor(Math.random() * LETTERS.length));
  return id;
}
function makeRoom() {
  const all = props.getProperties();
  const ids = Object.keys(all).filter(function (k) { return k.indexOf('lock ') === 0; });
  if (ids.length < MOST_PADLOCKS) return;
  const used = {};
  ids.forEach(function (k) { used[k] = JSON.parse(all[k]).used; });
  ids.sort(function (a, b) { return used[a] < used[b] ? -1 : used[a] > used[b] ? 1 : 0; });
  ids.slice(0, ids.length - MOST_PADLOCKS + 1).forEach(function (k) { props.deleteProperty(k); });
}

function scramble(password, salt) {
  let text = salt + password.normalize('NFC');
  for (let i = 0; i < 200; i++) {
    text = Utilities.base64Encode(Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256, salt + text, Utilities.Charset.UTF_8));
  }
  return text;
}
function storePassword(password) {
  const salt = Utilities.getUuid();
  props.setProperty('password', JSON.stringify({ salt: salt, hash: scramble(password, salt) }));
}
// Returns an error to send back, or null if the password is right.
function refuse(ask) {
  if (!props.getProperty('password')) {
    if (TEACHER_PASSWORD.length < 12) return { error: 'nopassword' };
    storePassword(TEACHER_PASSWORD); // first use
  }
  const saved = JSON.parse(props.getProperty('password'));
  if (scramble(String(ask.password || ''), saved.salt) === saved.hash) return null;
  Utilities.sleep(1000); // slows down guessing
  return { error: 'password' };
}
