/* Synchronisation GitHub pour une application déployée.
   Lit et écrit data.json dans le dépôt avec un jeton personnel (PAT).
   Les fichiers binaires sont conservés en base64.
   API : window.GFSync.{data, pull, push, addFile, getFile, config, onChange} */
(function () {
  'use strict';
  var CFG_KEY = 'gfsync-config';
  var EMPTY = { files: [], data: {}, updatedAt: null, version: 1 };

  function readCfg() { try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (e) { return null; } }
  function saveCfg(c) { try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (e) {} }

  function guess() {
    var host = location.hostname || '';
    var parts = host.split('.');
    var owner = parts[0] === 'www' ? (parts[1] || '') : (parts[0] || '');
    var segs = location.pathname.split('/').filter(Boolean);
    return { owner: owner, repo: segs[0] || '', pat: '' };
  }

  function toB64(bytes) {
    var s = '', i, chunk = 0x8000;
    for (i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(s);
  }
  function fromB64(str) {
    var bin = atob(String(str || '').replace(/\s/g, '')), out = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function utf8ToB64(text) { return toB64(new TextEncoder().encode(text)); }
  function b64ToUtf8(str) { return new TextDecoder().decode(fromB64(str)); }

  var cfg = readCfg() || guess();
  var data = Object.assign({}, EMPTY);
  var listeners = [];
  function emit() {
    listeners.slice().forEach(function (fn) { try { fn(data); } catch (e) {} });
    try { window.dispatchEvent(new CustomEvent('gfsync:data', { detail: data })); } catch (e) {}
  }

  function api(method, body) {
    if (!cfg.pat) return Promise.reject(new Error('Jeton GitHub manquant.'));
    var headers = {
      Authorization: 'Bearer ' + cfg.pat,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (body) headers['Content-Type'] = 'application/json';
    var url = 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo + '/contents/data.json';
    return fetch(url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) {
          if (!res.ok) throw new Error('GitHub ' + res.status + ' : ' + (json.message || res.statusText));
          return json;
        });
      });
  }

  function pull() {
    return api('GET').then(function (file) {
      var parsed = JSON.parse(b64ToUtf8(file.content));
      data = Object.assign({}, EMPTY, parsed);
      if (!Array.isArray(data.files)) data.files = [];
      emit();
      return data;
    });
  }

  function push() {
    data.updatedAt = new Date().toISOString();
    var content = utf8ToB64(JSON.stringify(data, null, 2));
    return api('GET').then(function (file) { return file.sha; })
      .catch(function () { return null; })
      .then(function (sha) {
        var body = { message: 'sync ' + data.updatedAt, content: content };
        if (sha) body.sha = sha;
        return api('PUT', body);
      })
      .then(function () { return data; });
  }

  function addFile(name, blob) {
    return blob.arrayBuffer().then(function (buf) {
      data.files = (data.files || []).filter(function (f) { return f.name !== name; });
      data.files.push({ name: name, type: blob.type || 'application/octet-stream', size: blob.size, content: toB64(new Uint8Array(buf)) });
      emit();
      return data.files;
    });
  }

  function getFile(name) {
    var found = (data.files || []).filter(function (x) { return x.name === name; })[0];
    if (!found) return null;
    return new Blob([fromB64(found.content)], { type: found.type || 'application/octet-stream' });
  }

  window.GFSync = {
    get data() { return data; },
    set data(value) { data = Object.assign({}, EMPTY, value || {}); emit(); },
    pull: pull,
    push: push,
    addFile: addFile,
    getFile: getFile,
    config: function (next) { if (next) { cfg = Object.assign({}, cfg, next); saveCfg(cfg); } return cfg; },
    onChange: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; }
  };

  var wrap, panel, status, repoInput, patInput;

  function setStatus(text) { if (status) status.textContent = text; }

  function build() {
    wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483000;font:14px/1.45 system-ui,-apple-system,sans-serif;color:#172641;text-align:left';
    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = 'GitHub';
    toggle.setAttribute('aria-label', 'Synchronisation GitHub');
    toggle.style.cssText = 'border:0;border-radius:999px;padding:10px 16px;background:#142747;color:#fff;font-weight:600;cursor:pointer;box-shadow:0 6px 18px rgba(15,28,51,.25)';

    panel = document.createElement('div');
    panel.hidden = true;
    panel.style.cssText = 'margin-top:8px;width:270px;background:#fff;border:1px solid #d7e0ed;border-radius:12px;padding:14px;box-shadow:0 10px 30px rgba(15,28,51,.18)';
    panel.innerHTML =
      '<strong style="display:block;margin-bottom:8px">Synchronisation GitHub</strong>' +
      '<label style="display:block;font-weight:600;margin:6px 0">Dépôt<input id="gfs-repo" placeholder="proprietaire/depot" style="width:100%;margin-top:3px;padding:7px 8px;border:1px solid #aebdd2;border-radius:7px;font:inherit"></label>' +
      '<label style="display:block;font-weight:600;margin:6px 0">Jeton (PAT)<input id="gfs-pat" type="password" autocomplete="off" placeholder="github_pat_..." style="width:100%;margin-top:3px;padding:7px 8px;border:1px solid #aebdd2;border-radius:7px;font:inherit"></label>' +
      '<div style="display:flex;gap:8px;margin:10px 0">' +
      '<button type="button" id="gfs-pull" style="flex:1;padding:8px;border:1px solid #d7e0ed;border-radius:7px;background:#fff;font:inherit;cursor:pointer">Charger</button>' +
      '<button type="button" id="gfs-push" style="flex:1;padding:8px;border:0;border-radius:7px;background:#174ac9;color:#fff;font:inherit;font-weight:600;cursor:pointer">Enregistrer</button>' +
      '</div>' +
      '<label style="display:block;font-weight:600;margin:6px 0">Ajouter un fichier<input id="gfs-file" type="file" style="display:block;margin-top:4px;font:inherit;width:100%"></label>' +
      '<p id="gfs-status" style="margin:8px 0 0;font-size:.85rem;color:#4a5b73;min-height:1.2em"></p>';

    wrap.appendChild(toggle);
    wrap.appendChild(panel);
    document.body.appendChild(wrap);

    repoInput = panel.querySelector('#gfs-repo');
    patInput = panel.querySelector('#gfs-pat');
    status = panel.querySelector('#gfs-status');
    repoInput.value = cfg.owner && cfg.repo ? cfg.owner + '/' + cfg.repo : '';
    patInput.value = cfg.pat || '';

    toggle.addEventListener('click', function () { panel.hidden = !panel.hidden; });

    function readFields() {
      var parts = (repoInput.value || '').trim().split('/');
      if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error('Renseignez le dépôt sous la forme proprietaire/depot.');
      cfg = { owner: parts[0].trim(), repo: parts[1].trim(), pat: (patInput.value || '').trim() };
      if (!cfg.pat) throw new Error('Renseignez votre jeton GitHub.');
      saveCfg(cfg);
    }

    panel.querySelector('#gfs-pull').addEventListener('click', function () {
      try { readFields(); } catch (e) { setStatus(e.message); return; }
      setStatus('Chargement…');
      pull().then(function (d) { setStatus(d.files.length + ' fichier(s) chargé(s).'); })
        .catch(function (e) { setStatus(e.message); });
    });

    panel.querySelector('#gfs-push').addEventListener('click', function () {
      try { readFields(); } catch (e) { setStatus(e.message); return; }
      setStatus('Enregistrement…');
      push().then(function () { setStatus('Enregistré dans data.json.'); })
        .catch(function (e) { setStatus(e.message); });
    });

    panel.querySelector('#gfs-file').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      addFile(file.name, file).then(function () {
        setStatus(file.name + ' ajouté en base64. Enregistrez pour publier.');
      }).catch(function (e) { setStatus(e.message); });
      ev.target.value = '';
    });

    if (cfg.pat) {
      pull().then(function (d) { setStatus(d.files.length + ' fichier(s) chargé(s).'); })
        .catch(function () { setStatus('Jeton à vérifier.'); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
