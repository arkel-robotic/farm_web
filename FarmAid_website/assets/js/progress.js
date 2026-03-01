/* File: assets/js/progress.js
   Progress Albums (photo/video) stored locally via IndexedDB.
   No backend required. Works offline in modern browsers. */

(() => {
  "use strict";

  const APP_ID = "progress-app";
  const DB_NAME = "farmaid_progress_db";
  const DB_VERSION = 1;
  const STORE_ALBUMS = "albums";
  const STORE_MEDIA = "media";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function uid(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function formatDate(iso) {
    try {
      const d = new Date(iso);
      return new Intl.DateTimeFormat("sq-AL", { year: "numeric", month: "short", day: "2-digit" }).format(d);
    } catch {
      return "";
    }
  }

  function humanBytes(bytes) {
    const units = ["B", "KB", "MB", "GB"];
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i += 1;
    }
    return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function toast(title, detail = "") {
    const host = ensureToastHost();
    const node = document.createElement("div");
    node.className = "toast";
    node.innerHTML = `<strong>${escapeHtml(title)}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ""}`;
    host.appendChild(node);
    window.setTimeout(() => node.remove(), 3600);
  }

  function ensureToastHost() {
    let host = $(".toast-host");
    if (!host) {
      host = document.createElement("div");
      host.className = "toast-host";
      document.body.appendChild(host);
    }
    return host;
  }

  function escapeHtml(s) {
    return String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function requestToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;

        if (!db.objectStoreNames.contains(STORE_ALBUMS)) {
          const s = db.createObjectStore(STORE_ALBUMS, { keyPath: "id" });
          s.createIndex("by_updatedAt", "updatedAt", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          const s = db.createObjectStore(STORE_MEDIA, { keyPath: "id" });
          s.createIndex("by_albumId", "albumId", { unique: false });
          s.createIndex("by_createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function tx(db, storeName, mode = "readonly") {
    return db.transaction(storeName, mode).objectStore(storeName);
  }

  async function getAllAlbums(db) {
    const store = tx(db, STORE_ALBUMS);
    const req = store.getAll();
    const albums = await requestToPromise(req);
    albums.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    return albums;
  }

  async function putAlbum(db, album) {
    const store = tx(db, STORE_ALBUMS, "readwrite");
    await requestToPromise(store.put(album));
  }

  async function deleteAlbum(db, albumId) {
    const media = await getMediaByAlbum(db, albumId);
    const mediaStore = tx(db, STORE_MEDIA, "readwrite");
    await Promise.all(media.map((m) => requestToPromise(mediaStore.delete(m.id))));

    const store = tx(db, STORE_ALBUMS, "readwrite");
    await requestToPromise(store.delete(albumId));
  }

  async function getMediaByAlbum(db, albumId) {
    const store = tx(db, STORE_MEDIA);
    const idx = store.index("by_albumId");
    const req = idx.getAll(albumId);
    const items = await requestToPromise(req);
    items.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return items;
  }

  async function putMedia(db, item) {
    const store = tx(db, STORE_MEDIA, "readwrite");
    await requestToPromise(store.put(item));
  }

  async function deleteMedia(db, mediaId) {
    const store = tx(db, STORE_MEDIA, "readwrite");
    await requestToPromise(store.delete(mediaId));
  }

  function fileToMediaPayload(file, albumId) {
    const type = file.type.startsWith("video/") ? "video" : "image";
    return {
      id: uid("m"),
      albumId,
      type,
      filename: file.name || (type === "video" ? "video" : "image"),
      size: file.size || 0,
      mime: file.type || "",
      blob: file,
      createdAt: new Date().toISOString(),
    };
  }

  function ensureLightbox() {
    let lb = $(".lb");
    if (lb) return lb;

    lb = document.createElement("div");
    lb.className = "lb";
    lb.innerHTML = `
      <div class="panel">
        <div class="bar">
          <div class="title" id="lbTitle">Media</div>
          <div class="controls">
            <a class="button small" href="#" id="lbPrev"><span class="icon solid fa-arrow-left"></span></a>
            <a class="button small" href="#" id="lbNext"><span class="icon solid fa-arrow-right"></span></a>
            <a class="button small" href="#" id="lbDownload"><span class="icon solid fa-download"></span></a>
            <a class="button small" href="#" id="lbDelete"><span class="icon solid fa-trash"></span></a>
            <a class="button small" href="#" id="lbClose"><span class="icon solid fa-times"></span></a>
          </div>
        </div>
        <div class="content" id="lbContent"></div>
      </div>
    `;
    document.body.appendChild(lb);
    lb.addEventListener("click", (e) => {
      if (e.target === lb) closeLightbox();
    });
    window.addEventListener("keydown", (e) => {
      if (!lb.classList.contains("open")) return;
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowLeft") navigateLightbox(-1);
      if (e.key === "ArrowRight") navigateLightbox(1);
    });

    $("#lbClose", lb).addEventListener("click", (e) => {
      e.preventDefault();
      closeLightbox();
    });
    $("#lbPrev", lb).addEventListener("click", (e) => {
      e.preventDefault();
      navigateLightbox(-1);
    });
    $("#lbNext", lb).addEventListener("click", (e) => {
      e.preventDefault();
      navigateLightbox(1);
    });

    $("#lbDelete", lb).addEventListener("click", async (e) => {
      e.preventDefault();
      await deleteCurrentFromLightbox();
    });

    return lb;
  }

  let lightboxState = { items: [], index: 0, urls: new Map() };
  let gridUrls = new Map();

  function revokeLightboxUrls() {
    for (const url of lightboxState.urls.values()) URL.revokeObjectURL(url);
    lightboxState.urls.clear();
  }

  function closeLightbox() {
    const lb = ensureLightbox();
    lb.classList.remove("open");
    $("#lbContent", lb).innerHTML = "";
    revokeLightboxUrls();
  }


  async function deleteCurrentFromLightbox() {
    const item = lightboxState.items[lightboxState.index];
    if (!item) return;

    const ok = window.confirm(`Ta fshijmë këtë ${item.type === "video" ? "video" : "foto"}?`);
    if (!ok) return;

    closeLightbox();

    if (window.__FarmAidProgress?.deleteMedia) {
      await window.__FarmAidProgress.deleteMedia(item.id);
      toast("Media u fshi.", item.filename || "");
    } else {
      toast("Nuk mund të fshihet tani.", "Progresi ende nuk është inicializuar.");
    }
  }

  function navigateLightbox(delta) {
    const next = lightboxState.index + delta;
    if (next < 0 || next >= lightboxState.items.length) return;
    openLightboxAt(next);
  }

  function openLightbox(items, index = 0) {
    lightboxState = { items, index, urls: new Map() };
    openLightboxAt(index);
  }

  function openLightboxAt(index) {
    const lb = ensureLightbox();
    const item = lightboxState.items[index];
    lightboxState.index = index;

    $("#lbTitle", lb).textContent = item.filename || "Media";
    const content = $("#lbContent", lb);
    content.innerHTML = "";

    revokeLightboxUrls();
    const url = URL.createObjectURL(item.blob);
    lightboxState.urls.set(item.id, url);

    if (item.type === "video") {
      const v = document.createElement("video");
      v.src = url;
      v.controls = true;
      v.playsInline = true;
      v.preload = "metadata";
      content.appendChild(v);
    } else {
      const img = document.createElement("img");
      img.src = url;
      img.alt = item.filename || "Foto";
      content.appendChild(img);
    }

    const dl = $("#lbDownload", lb);
    dl.href = url;
    dl.download = item.filename || (item.type === "video" ? "video.mp4" : "image.jpg");

    lb.classList.add("open");
  }

  function createProgressMarkup(root) {
    root.innerHTML = `
      <div class="progress-toolbar fa-card">
        <div class="left">
          <span class="fa-badge"><span class="fa-dot"></span> <span><strong>Progresi</strong> – albume foto/video</span></span>
          <span class="hint" style="color: rgba(255,255,255,0.65);">Ruhet lokalisht në shfletues (IndexedDB).</span>
        </div>
        <div class="right">
          <input id="albumName" type="text" placeholder="Emri i albumit (p.sh. Prototipi v2)" />
          <a href="#" id="addAlbum" class="button small primary">Shto album</a>
          <a href="#" id="renameAlbum" class="button small">Riemërto</a>
          <a href="#" id="deleteAlbum" class="button small">Fshi</a>
        </div>
      </div>

      <div class="progress-shell" style="margin-top: 1.1rem;">
        <aside class="fa-card">
          <h3 style="margin-bottom:0.6rem;">Albumet</h3>
          <ul class="album-list" id="albumList"></ul>
          <div class="dropzone" id="dropzone">
            <strong>Drag & Drop</strong> foto/video këtu<br />
            ose përdor <a href="#" id="pickFiles">Zgjidh file</a>.
            <div style="margin-top:0.5rem; color: rgba(255,255,255,0.62); font-size:0.9rem;">
              Këshillë: video të shkurtra (për performancë).
            </div>
          </div>
          <input id="fileInput" type="file" accept="image/*,video/*" multiple style="display:none;" />
        </aside>

        <main class="fa-card">
          <div style="display:flex; align-items: baseline; justify-content: space-between; gap: 1rem; flex-wrap: wrap;">
            <div>
              <h3 id="activeAlbumTitle" style="margin-bottom:0.2rem;">Album</h3>
              <p id="activeAlbumMeta" style="margin:0; color: rgba(255,255,255,0.7);">—</p>
            </div>
            <div style="display:flex; gap: 0.6rem; align-items:center; flex-wrap: wrap;">
              <a href="#" id="addMedia" class="button small primary"><span class="icon solid fa-plus"></span> Shto media</a>
              <a href="#milestones" class="button small scrolly"><span class="icon solid fa-flag"></span> Milestone</a>
            </div>
          </div>

          <div id="mediaEmpty" class="dropzone" style="margin-top: 1rem;">
            <strong>Nuk ka media ende.</strong><br />
            Shto foto/video për të dokumentuar progresin.
          </div>

          <div class="media-grid" id="mediaGrid" style="display:none;"></div>
        </main>
      </div>
    `;
  }

  function renderAlbums({ albums, selectedAlbumId, countsByAlbumId }) {
    const list = $("#albumList");
    list.innerHTML = "";

    for (const a of albums) {
      const count = countsByAlbumId.get(a.id) || 0;
      const li = document.createElement("li");
      li.className = "album-item";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = selectedAlbumId === a.id ? "active" : "";
      btn.innerHTML = `
        <span class="meta">
          <span style="font-weight: 800;">${escapeHtml(a.name)}</span>
          <small>Update: ${escapeHtml(formatDate(a.updatedAt || a.createdAt))}</small>
        </span>
        <span class="count">${count}</span>
      `;
      btn.addEventListener("click", () => window.__FarmAidProgress.selectAlbum(a.id));
      li.appendChild(btn);
      list.appendChild(li);
    }
  }

  function renderMedia({ items, album }) {
    const grid = $("#mediaGrid");
    const empty = $("#mediaEmpty");
    const title = $("#activeAlbumTitle");
    const meta = $("#activeAlbumMeta");

    title.textContent = album ? album.name : "Album";
    meta.textContent = album ? `${items.length} media • Krijuar: ${formatDate(album.createdAt)}` : "—";

    if (!items.length) {
      grid.style.display = "none";
      empty.style.display = "block";
      return;
    }

    empty.style.display = "none";
    grid.style.display = "grid";
    grid.innerHTML = "";

    for (const u of gridUrls.values()) URL.revokeObjectURL(u);
    gridUrls.clear();

    items.forEach((item, idx) => {
      const url = URL.createObjectURL(item.blob);
      gridUrls.set(item.id, url);

      const card = document.createElement("div");
      card.className = "media-card";
      card.classList.add("fa-reveal");

      const pill = document.createElement("div");
      pill.className = "media-pill";
      pill.textContent = item.type === "video" ? "VIDEO" : "FOTO";
      card.appendChild(pill);

      let thumb;
      if (item.type === "video") {
        thumb = document.createElement("video");
        thumb.className = "thumb";
        thumb.src = url;
        thumb.muted = true;
        thumb.playsInline = true;
        thumb.preload = "metadata";
      } else {
        thumb = document.createElement("img");
        thumb.className = "thumb";
        thumb.src = url;
        thumb.alt = item.filename || "Foto";
        thumb.loading = "lazy";
      }
      card.appendChild(thumb);

      const overlay = document.createElement("div");
      overlay.className = "overlay";

      const name = document.createElement("div");
      name.className = "title";
      name.textContent = item.filename || (item.type === "video" ? "Video" : "Foto");

      const actions = document.createElement("div");
      actions.className = "actions";

      const viewBtn = document.createElement("button");
      viewBtn.className = "icon-btn";
      viewBtn.type = "button";
      viewBtn.title = "Shiko";
      viewBtn.innerHTML = `<span class="icon solid fa-expand"></span>`;
      viewBtn.addEventListener("click", () => openLightbox(items, idx));

      const delBtn = document.createElement("button");
      delBtn.className = "icon-btn";
      delBtn.type = "button";
      delBtn.title = "Fshi";
      delBtn.innerHTML = `<span class="icon solid fa-trash"></span>`;
      delBtn.addEventListener("click", async () => {
        const ok = window.confirm("Ta fshijmë këtë media?");
        if (!ok) return;
        await window.__FarmAidProgress.deleteMedia(item.id);
      });

      actions.appendChild(viewBtn);
      actions.appendChild(delBtn);

      overlay.appendChild(name);
      overlay.appendChild(actions);
      card.appendChild(overlay);

      card.addEventListener("click", (e) => {
        const btn = e.target.closest && e.target.closest(".icon-btn");
        if (btn) return;
        openLightbox(items, idx);
      });

      grid.appendChild(card);
      requestAnimationFrame(() => card.classList.add("is-inview"));
    });
  }

  async function countMediaByAlbum(db, albums) {
    const counts = new Map(albums.map((a) => [a.id, 0]));
    const store = tx(db, STORE_MEDIA);
    const all = await requestToPromise(store.getAll());
    for (const m of all) counts.set(m.albumId, (counts.get(m.albumId) || 0) + 1);
    return counts;
  }

  async function ensureSeed(db) {
    const albums = await getAllAlbums(db);
    if (albums.length) return albums;

    const now = new Date().toISOString();
    const seed = [
      { id: uid("a"), name: "Prototipi v1", createdAt: now, updatedAt: now },
      { id: uid("a"), name: "Testimet në terren", createdAt: now, updatedAt: now },
    ];

    for (const a of seed) await putAlbum(db, a);
    return getAllAlbums(db);
  }

  async function init() {
    const root = document.getElementById(APP_ID);
    if (!root) return;

    if (!("indexedDB" in window)) {
      root.innerHTML = `<div class="fa-card"><h3>Shfletuesi nuk e suporton IndexedDB</h3><p>Progresi me albume kërkon një shfletues modern (Chrome/Edge/Firefox/Safari).</p></div>`;
      return;
    }

    createProgressMarkup(root);

    const db = await openDb();
    const albums = await ensureSeed(db);

    const state = {
      db,
      albums,
      selectedAlbumId: albums[0]?.id || null,
      media: [],
      countsByAlbumId: new Map(),
    };

    async function refreshAlbums() {
      state.albums = await getAllAlbums(state.db);
      state.countsByAlbumId = await countMediaByAlbum(state.db, state.albums);

      if (!state.selectedAlbumId && state.albums[0]) state.selectedAlbumId = state.albums[0].id;
      if (state.selectedAlbumId && !state.albums.some((a) => a.id === state.selectedAlbumId)) {
        state.selectedAlbumId = state.albums[0]?.id || null;
      }

      renderAlbums(state);
    }

    async function refreshMedia() {
      if (!state.selectedAlbumId) return;
      state.media = await getMediaByAlbum(state.db, state.selectedAlbumId);
      const album = state.albums.find((a) => a.id === state.selectedAlbumId);
      renderMedia({ items: state.media, album });
    }

    async function selectAlbum(albumId) {
      state.selectedAlbumId = albumId;
      await refreshAlbums();
      await refreshMedia();

      const panel = document.querySelector("#mediaGrid") || document.querySelector("#mediaEmpty");
      if (panel) {
        panel.classList.remove("fa-pop");
        void panel.offsetWidth;
        panel.classList.add("fa-pop");
        window.setTimeout(() => panel.classList.remove("fa-pop"), 420);
      }
    }

    async function addAlbum(name) {
      const clean = (name || "").trim();
      if (!clean) {
        toast("Emri i albumit është i detyrueshëm.");
        return;
      }
      const now = new Date().toISOString();
      const album = { id: uid("a"), name: clean, createdAt: now, updatedAt: now };
      await putAlbum(state.db, album);
      state.selectedAlbumId = album.id;
      toast("Albumi u shtua.", clean);
      await refreshAlbums();
      await refreshMedia();
    }

    async function renameAlbum() {
      const album = state.albums.find((a) => a.id === state.selectedAlbumId);
      if (!album) return;
      const next = window.prompt("Emri i ri i albumit:", album.name);
      if (next == null) return;
      const clean = next.trim();
      if (!clean) return;
      album.name = clean;
      album.updatedAt = new Date().toISOString();
      await putAlbum(state.db, album);
      toast("Albumi u riemërtua.", clean);
      await refreshAlbums();
      await refreshMedia();
    }

    async function removeAlbum() {
      const album = state.albums.find((a) => a.id === state.selectedAlbumId);
      if (!album) return;
      const ok = window.confirm(`Ta fshijmë albumin "${album.name}" dhe gjithë mediat brenda?`);
      if (!ok) return;
      await deleteAlbum(state.db, album.id);
      toast("Albumi u fshi.", album.name);
      state.selectedAlbumId = null;
      await refreshAlbums();
      await refreshMedia();
    }

    async function addFiles(fileList) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!files.length) return;

      const album = state.albums.find((a) => a.id === state.selectedAlbumId);
      if (!album) {
        toast("Zgjidh një album përpara se të ngarkosh media.");
        return;
      }

      const accepted = files.filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));
      const rejected = files.filter((f) => !accepted.includes(f));

      for (const f of rejected) toast("File i papranueshëm u anashkalua.", f.name);

      for (const f of accepted) {
        const payload = fileToMediaPayload(f, album.id);
        await putMedia(state.db, payload);
      }

      album.updatedAt = new Date().toISOString();
      await putAlbum(state.db, album);

      toast("Media u shtua.", `${accepted.length} file • ${humanBytes(accepted.reduce((s, f) => s + (f.size || 0), 0))}`);
      await refreshAlbums();
      await refreshMedia();
    }

    async function removeMedia(mediaId) {
      await deleteMedia(state.db, mediaId);
      await refreshAlbums();
      await refreshMedia();
    }

    // Expose minimal API for event handlers.
    window.__FarmAidProgress = {
      selectAlbum,
      deleteMedia: removeMedia,
    };

    // Wire UI.
    const input = $("#albumName");
    $("#addAlbum").addEventListener("click", async (e) => {
      e.preventDefault();
      await addAlbum(input.value);
      input.value = "";
    });
    input.addEventListener("keydown", async (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        await addAlbum(input.value);
        input.value = "";
      }
    });

    $("#renameAlbum").addEventListener("click", async (e) => {
      e.preventDefault();
      await renameAlbum();
    });
    $("#deleteAlbum").addEventListener("click", async (e) => {
      e.preventDefault();
      await removeAlbum();
    });

    const fileInput = $("#fileInput");
    const pickFiles = $("#pickFiles");
    pickFiles.addEventListener("click", (e) => {
      e.preventDefault();
      fileInput.click();
    });
    $("#addMedia").addEventListener("click", (e) => {
      e.preventDefault();
      fileInput.click();
    });
    fileInput.addEventListener("change", async () => {
      await addFiles(fileInput.files);
      fileInput.value = "";
    });

    const dz = $("#dropzone");
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", async (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      const dt = e.dataTransfer;
      if (dt?.files?.length) await addFiles(dt.files);
    });

    await refreshAlbums();
    await refreshMedia();
  }

  // Boot
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    void init();
  }
})();
