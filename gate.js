// Gate: the only code that is public. It fetches the encrypted bundle, derives keys from the password
// in this tab, decrypts, and mounts the desktop. The password never leaves the page.
(() => {
  'use strict';
  // Refuse to run inside someone else's frame.
  if (window.top !== window.self) { document.documentElement.replaceChildren(); return; }
  const WORKER = (window.NOX_CONFIG && window.NOX_CONFIG.worker || '').replace(/\/$/, '');
  const $ = (id) => document.getElementById(id);
  const enc = new TextEncoder();
  const form = $('g-form'), pw = $('g-pw'), msg = $('g-msg'), go = $('g-go'), sub = $('g-sub'), eye = $('g-eye');
  let payload = null;
  let blocked = false;

  const b64u = (buf) => {
    const a = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function say(t, info) { msg.textContent = t || ''; msg.classList.toggle('info', !!info); }
  function fail(t) {
    say(t);
    form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
  }
  function busy(on) {
    go.disabled = on; pw.disabled = on;
    go.replaceChildren();
    if (on) { const s = document.createElement('i'); s.className = 'g-spin'; go.append(s, document.createTextNode('Unlocking')); }
    else go.textContent = 'Unlock';
  }

  async function loadPayload() {
    say('');
    try {
      const r = await fetch(WORKER + '/payload', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.status === 403) { blocked = true; return showBlocked(); }
      if (!r.ok) throw new Error('bad status');
      payload = await r.json();
      blocked = false;
    } catch {
      showOffline();
    }
  }
  function showBlocked() {
    sub.textContent = 'Not available from your location.';
    pw.parentElement.hidden = true; go.hidden = true;
    say('This site only works near its home area.', true);
  }
  function showOffline() {
    sub.textContent = 'Cannot reach the server.';
    say('Check your connection and try again.', true);
    if (!$('g-retry')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'g-retry'; b.className = 'g-retry'; b.textContent = 'Retry';
      b.addEventListener('click', async () => { b.remove(); sub.textContent = 'Enter the password to continue.'; await loadPayload(); });
      go.before(b);
    }
  }

  async function derive(pass, salt, iter, usage) {
    const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
    if (usage === 'proof') return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256));
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  }

  async function gunzip(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }

  async function unlock(pass) {
    const p = payload;
    const [proof, key] = await Promise.all([
      derive(pass, enc.encode('nox-gate-proof-v1'), 200000, 'proof'),
      derive(pass, unb64(p.salt), p.iter, 'key'),
    ]);
    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p.iv), additionalData: enc.encode('nox-v1') }, key, unb64(p.ct));
    } catch { return null; }
    const bundle = JSON.parse(new TextDecoder().decode(await gunzip(new Uint8Array(plain))));
    return { proof, bundle };
  }

  function mount(proof, bundle) {
    window.NOX = Object.freeze({ api: WORKER, gate: proof });
    const css = URL.createObjectURL(new Blob([bundle.css], { type: 'text/css' }));
    const js = URL.createObjectURL(new Blob([bundle.js], { type: 'text/javascript' }));
    const gate = $('gate');
    gate.classList.add('leave');
    const run = () => {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = css;
      document.head.append(link);
      const holder = document.createElement('div');
      holder.innerHTML = bundle.html;
      document.body.prepend(...holder.childNodes);
      const s = document.createElement('script');
      s.src = js;
      document.body.append(s);
      setTimeout(() => gate.remove(), 600);
    };
    link_ready(css).then(run);
  }
  // Wait for the stylesheet so the desktop never flashes unstyled.
  function link_ready(url) {
    return new Promise((res) => {
      const l = document.createElement('link');
      l.rel = 'preload'; l.as = 'style'; l.href = url;
      l.onload = l.onerror = () => { l.remove(); res(); };
      document.head.append(l);
    });
  }

  eye.addEventListener('click', () => {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (blocked) return;
    const pass = pw.value;
    if (!pass) return fail('Enter the password.');
    if (!payload) { await loadPayload(); if (!payload) return; }
    busy(true); say('');
    try {
      const res = await unlock(pass);
      pw.value = '';
      if (!res) { busy(false); pw.focus(); return fail('Incorrect password.'); }
      mount(res.proof, res.bundle);
    } catch {
      busy(false);
      fail('Something went wrong while unlocking.');
    }
  });

  if (!WORKER) { sub.textContent = 'Not configured.'; pw.parentElement.hidden = true; go.hidden = true; return; }
  loadPayload();
})();
