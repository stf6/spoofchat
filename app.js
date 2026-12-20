(() => {
  const STORAGE_KEY = "spoofchat_snap_state_v1";
  const DB_NAME = "spoofchat_media_db";
  const DB_STORE = "media";
  const APPLE_EMOJI_BASE =
    "https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/";

  const $ = (id) => document.getElementById(id);

  const els = {
    phoneFrame: $("phoneFrame"),
    iosStatusBar: $("iosStatusBar"),
    statusTime: $("statusTime"),
    batteryFill: $("batteryFill"),
    headerAvatar: $("headerAvatar"),
    headerContactName: $("headerContactName"),
    headerContactSub: $("headerContactSub"),
    chatFeed: $("chatFeed"),
    typingBar: $("typingBar"),
    typingAvatar: $("typingAvatar"),
    typingLabel: $("typingLabel"),

    snapViewer: $("snapViewer"),
    viewerVideo: $("viewerVideo"),
    viewerImage: $("viewerImage"),
    viewerProgress: $("viewerProgress"),
    viewerAvatar: $("viewerAvatar"),
    viewerName: $("viewerName"),
    viewerTime: $("viewerTime"),
    viewerTimer: $("viewerTimer"),
    viewerClose: $("viewerClose"),
    viewerCaption: $("viewerCaption"),

    btnRecordMode: $("btnRecordMode"),
    btnThemeLight: $("btnThemeLight"),
    btnThemeDark: $("btnThemeDark"),
    inputContactName: $("inputContactName"),
    inputContactSub: $("inputContactSub"),
    inputAvatarFile: $("inputAvatarFile"),
    btnClearAvatar: $("btnClearAvatar"),
    inputStatusTime: $("inputStatusTime"),
    inputBattery: $("inputBattery"),
    inputScale: $("inputScale"),

    btnSenderThem: $("btnSenderThem"),
    btnSenderMe: $("btnSenderMe"),
    inputMsgText: $("inputMsgText"),
    emojiStrip: $("emojiStrip"),
    chkSaved: $("chkSaved"),
    selectMsgStatus: $("selectMsgStatus"),
    btnSendMsg: $("btnSendMsg"),

    btnMediaSnap: $("btnMediaSnap"),
    btnMediaDirect: $("btnMediaDirect"),
    inputSnapFile: $("inputSnapFile"),
    inputSnapCaption: $("inputSnapCaption"),
    inputSnapTime: $("inputSnapTime"),
    inputSnapDuration: $("inputSnapDuration"),
    photoSecsField: $("photoSecsField"),
    btnSendSnap: $("btnSendSnap"),

    inputDividerText: $("inputDividerText"),
    btnAddDivider: $("btnAddDivider"),
    btnAddScreenshot: $("btnAddScreenshot"),
    btnToggleTyping: $("btnToggleTyping"),
    btnResetSnaps: $("btnResetSnaps"),
    btnLoadDemo: $("btnLoadDemo"),
    btnClearChat: $("btnClearChat"),
    recordToast: $("recordToast"),
  };

  let activeSender = "them";
  let activeMediaMode = "snap"; // "snap" | "media"
  let isTypingVisible = false;
  let viewerRaf = null;
  let activeSnapId = null;
  let activeViewerIsDirectMedia = false;
  let toastTimeout = null;
  const mediaUrls = new Map();

  const defaultSettings = {
    theme: "light",
    contactName: "Maya",
    contactSub: "",
    avatarDataUrl: "",
    statusTime: "9:41",
    battery: 82,
    scale: 1,
  };

  let state = {
    settings: { ...defaultSettings },
    messages: [],
  };

  // ===== IndexedDB for Local Video/Photo Blobs =====
  function openMediaDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveMediaBlob(id, blob) {
    try {
      const db = await openMediaDb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).put(blob, id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn("Media DB save skipped:", err);
    }
  }

  async function deleteMediaBlob(id) {
    try {
      const db = await openMediaDb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  async function clearAllMediaBlobs() {
    mediaUrls.forEach((url) => URL.revokeObjectURL(url));
    mediaUrls.clear();
    try {
      const db = await openMediaDb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  async function loadAllMediaBlobs() {
    try {
      const db = await openMediaDb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(DB_STORE, "readonly");
        const store = tx.objectStore(DB_STORE);
        const req = store.openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            if (cursor.value instanceof Blob) {
              mediaUrls.set(cursor.key, URL.createObjectURL(cursor.value));
            }
            cursor.continue();
          } else {
            resolve();
          }
        };
        req.onerror = () => resolve();
      });
    } catch (err) {
      console.warn("Media DB load skipped:", err);
    }
  }

  // ===== Apple Emoji Conversion (Fixes Android Emoji Giveaway) =====
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function emojiToCodepoint(emoji, stripFe0f) {
    const cps = [];
    for (const ch of emoji) {
      const cp = ch.codePointAt(0).toString(16).toLowerCase();
      if (stripFe0f && cp === "fe0f") continue;
      cps.push(cp);
    }
    return cps.join("-");
  }

  const EMOJI_REGEX =
    /(\p{Regional_Indicator}{2}|[#*0-9]\ufe0f?\u20e3|\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*)/gu;

  function renderAppleEmojiHtml(text) {
    if (!text) return "";
    const parts = [];
    let lastIndex = 0;
    let match;
    EMOJI_REGEX.lastIndex = 0;

    while ((match = EMOJI_REGEX.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(escapeHtml(text.slice(lastIndex, match.index)));
      }
      const raw = match[0];
      const hasZwj = raw.includes("\u200d");
      const primaryCode = emojiToCodepoint(raw, !hasZwj);
      const altCode = emojiToCodepoint(raw, hasZwj);
      const safeRaw = escapeHtml(raw);
      parts.push(
        `<img class="apple-emoji" src="${APPLE_EMOJI_BASE}${primaryCode}.png" alt="${safeRaw}" data-alt="${altCode}" onerror="if(!this.dataset.tried){this.dataset.tried='1';this.src='${APPLE_EMOJI_BASE}'+this.dataset.alt+'.png';}else{this.replaceWith(document.createTextNode(this.alt));}" />`
      );
      lastIndex = match.index + raw.length;
    }

    if (lastIndex < text.length) {
      parts.push(escapeHtml(text.slice(lastIndex)));
    }
    return parts.join("");
  }

  function formatDuration(seconds) {
    if (!isFinite(seconds) || seconds < 0) return "";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  }

  // ===== Authentic iOS Snapchat Snap Icons (Arrow = Sent, Square = Received) =====
  function createSnapIconSvg(sender, opened) {
    if (sender === "me") {
      if (opened) {
        return `<svg width="15" height="15" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="M4.2 3.1c0-.95 1.04-1.53 1.85-1.03l9.2 5.63c.77.47.77 1.59 0 2.06l-9.2 5.63c-.81.5-1.85-.08-1.85-1.03V3.1Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        </svg>`;
      }
      return `<svg width="15" height="15" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
        <path d="M3.6 2.95c0-1.02 1.12-1.65 1.99-1.12l9.75 5.97c.83.51.83 1.71 0 2.22l-9.75 5.97c-.87.53-1.99-.1-1.99-1.12V2.95Z"/>
      </svg>`;
    }

    if (opened) {
      return `<svg width="15" height="15" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <rect x="2.6" y="2.6" width="12.8" height="12.8" rx="3.2" stroke="currentColor" stroke-width="2.1"/>
      </svg>`;
    }
    return `<svg width="15" height="15" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
      <rect x="2" y="2" width="14" height="14" rx="3.6"/>
    </svg>`;
  }

  // ===== Persistence =====
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn("Could not save state:", err);
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          state.settings = { ...defaultSettings, ...(parsed.settings || {}) };
          state.messages = Array.isArray(parsed.messages) ? parsed.messages : [];
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  // ===== Demo Data =====
  function createDemoSvgDataUrl(title, sub, c1, c2) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="786" height="1704" viewBox="0 0 786 1704">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${c1}"/>
          <stop offset="100%" stop-color="${c2}"/>
        </linearGradient>
      </defs>
      <rect width="786" height="1704" fill="url(#g)"/>
      <circle cx="393" cy="660" r="175" fill="rgba(255,255,255,0.14)"/>
      <text x="393" y="675" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="38" font-weight="700">${title}</text>
      <text x="393" y="730" text-anchor="middle" fill="rgba(255,255,255,0.85)" font-family="sans-serif" font-size="24">${sub}</text>
    </svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  function loadDemoConversation() {
    state.settings.contactName = els.inputContactName.value.trim() || "Maya";
    state.messages = [
      { id: uid(), type: "divider", text: "TODAY" },
      {
        id: uid(),
        type: "chat",
        sender: "them",
        text: "WAIT did you actually just send that 😭💀",
        saved: true,
        status: "",
      },
      {
        id: uid(),
        type: "chat",
        sender: "me",
        text: "swear it was an accident 😂😂",
        saved: true,
        status: "",
      },
      {
        id: uid(),
        type: "snap",
        sender: "me",
        mediaType: "video",
        inlineSrc: createDemoSvgDataUrl("SENT SNAP", "Tap-to-view video snap", "#2a1b4e", "#9b55d6"),
        caption: "look what happened 😭",
        timeLabel: "4m ago",
        duration: 5,
        opened: false,
      },
      {
        id: uid(),
        type: "media",
        sender: "them",
        mediaType: "photo",
        inlineSrc: createDemoSvgDataUrl("CHAT MEDIA", "Tap thumbnail to expand", "#12263a", "#e06c9f"),
        caption: "saved straight from camera roll 👀",
        timeLabel: "2m ago",
      },
      {
        id: uid(),
        type: "chat",
        sender: "them",
        text: "tap that pic rn 😭",
        saved: false,
        status: "",
      },
    ];
    saveState();
    renderAll(true);
  }

  function uid() {
    return "m_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  // ===== UI Rendering =====
  function renderAvatarInto(container, name, dataUrl) {
    container.innerHTML = "";
    if (dataUrl) {
      const img = document.createElement("img");
      img.src = dataUrl;
      img.alt = name || "Avatar";
      container.appendChild(img);
    } else {
      container.textContent = (name || "?").trim().charAt(0).toUpperCase() || "?";
    }
  }

  function applySettings() {
    const s = state.settings;
    const isDark = s.theme === "dark";

    els.phoneFrame.classList.toggle("dark-mode", isDark);
    els.btnThemeLight.classList.toggle("active-neutral", !isDark);
    els.btnThemeDark.classList.toggle("active-neutral", isDark);

    els.headerContactName.textContent = s.contactName || "Maya";
    els.headerContactSub.innerHTML = renderAppleEmojiHtml(s.contactSub || "");
    els.typingLabel.textContent = `${s.contactName || "Maya"} is typing`;
    els.statusTime.textContent = s.statusTime || "9:41";

    const batt = Math.max(5, Math.min(100, Number(s.battery) || 82));
    els.batteryFill.style.width = `${batt}%`;
    if (batt <= 20) {
      els.batteryFill.style.background = isDark ? "#ff453a" : "#ff3b30";
    } else {
      els.batteryFill.style.background = isDark ? "#ffffff" : "#000000";
    }

    const scale = Number(s.scale) || 1;
    document.documentElement.style.setProperty("--phone-scale", String(scale));

    renderAvatarInto(els.headerAvatar, s.contactName, s.avatarDataUrl);
    renderAvatarInto(els.typingAvatar, s.contactName, s.avatarDataUrl);

    els.inputContactName.value = s.contactName;
    els.inputContactSub.value = s.contactSub;
    els.inputStatusTime.value = s.statusTime;
    els.inputBattery.value = String(batt);
    els.inputScale.value = String(scale);
  }

  function buildRailItemElement(item) {
    const rail = document.createElement("div");
    rail.className = "msg-rail-item" + (item.type === "chat" && item.saved ? " saved" : "");

    if (item.type === "chat") {
      const txt = document.createElement("div");
      txt.className = "msg-text";
      txt.innerHTML = renderAppleEmojiHtml(item.text);
      rail.appendChild(txt);

      rail.addEventListener("click", () => {
        if (document.body.classList.contains("record-mode")) return;
        item.saved = !item.saved;
        saveState();
        renderFeed(false);
      });

      if (item.status) {
        const st = document.createElement("div");
        st.className = "msg-status";
        st.textContent = item.status;
        rail.appendChild(st);
      }
    } else if (item.type === "snap") {
      const card = document.createElement("div");
      const mediaClass = item.mediaType === "video" ? "video" : "photo";
      card.className = `snap-card ${mediaClass}${item.opened ? " opened" : ""}`;

      const iconWrap = document.createElement("div");
      iconWrap.className = "snap-icon-wrap";
      iconWrap.innerHTML = createSnapIconSvg(item.sender, item.opened);

      const body = document.createElement("div");
      body.className = "snap-card-body";

      const title = document.createElement("div");
      title.className = "snap-card-title";
      if (item.opened) {
        title.textContent = "Opened";
      } else {
        title.textContent = item.sender === "me" ? "Delivered" : "New Snap";
      }

      const sub = document.createElement("div");
      sub.className = "snap-card-sub";
      if (item.opened) {
        sub.textContent = item.timeLabel || "Just now";
      } else {
        sub.textContent = item.timeLabel ? `Tap to view · ${item.timeLabel}` : "Tap to view";
      }

      body.appendChild(title);
      body.appendChild(sub);
      card.appendChild(iconWrap);
      card.appendChild(body);

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        openSnap(item);
      });

      rail.appendChild(card);
    } else if (item.type === "media") {
      const src = mediaUrls.get(item.id) || item.inlineSrc;
      const card = document.createElement("div");
      card.className = "chat-media-card";

      if (src) {
        if (item.mediaType === "video") {
          const vid = document.createElement("video");
          vid.className = "chat-media-thumb";
          vid.muted = true;
          vid.playsInline = true;
          vid.preload = "metadata";
          vid.src = `${src}#t=0.1`;

          const durBadge = document.createElement("div");
          durBadge.className = "chat-media-duration";
          durBadge.textContent = item.videoDurationLabel || "VIDEO";
          vid.addEventListener("loadedmetadata", () => {
            if (isFinite(vid.duration) && vid.duration > 0) {
              const formatted = formatDuration(vid.duration);
              durBadge.textContent = formatted;
              item.videoDurationLabel = formatted;
            }
          });

          const playBtn = document.createElement("div");
          playBtn.className = "chat-media-play";
          playBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M6.5 4.8c0-1.15 1.25-1.85 2.23-1.26l11.2 6.7c.95.57.95 1.95 0 2.52l-11.2 6.7c-.98.59-2.23-.11-2.23-1.26V4.8Z"/>
          </svg>`;

          card.appendChild(vid);
          card.appendChild(playBtn);
          card.appendChild(durBadge);
        } else {
          const img = document.createElement("img");
          img.className = "chat-media-thumb";
          img.src = src;
          img.alt = "Chat photo";
          card.appendChild(img);
        }
      }

      if (item.caption && item.caption.trim()) {
        const cap = document.createElement("div");
        cap.className = "chat-media-caption";
        cap.innerHTML = renderAppleEmojiHtml(item.caption.trim());
        card.appendChild(cap);
      }

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        openDirectMedia(item);
      });

      rail.appendChild(card);
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "msg-delete-btn";
    delBtn.textContent = "×";
    delBtn.title = "Delete item";
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      removeMessage(item.id);
    });
    rail.appendChild(delBtn);

    return rail;
  }

  function renderFeed(scrollToBottom = false) {
    els.chatFeed.innerHTML = "";
    const contactUpper = (state.settings.contactName || "THEM").toUpperCase();

    let currentGroup = null;
    let currentStack = null;
    let currentSender = null;

    const flushGroup = () => {
      if (currentGroup) {
        els.chatFeed.appendChild(currentGroup);
        currentGroup = null;
        currentStack = null;
        currentSender = null;
      }
    };

    state.messages.forEach((item) => {
      if (item.type === "divider") {
        flushGroup();
        const div = document.createElement("div");
        div.className = "date-divider";
        div.textContent = item.text;
        div.title = "Click to remove in Edit Mode";
        div.addEventListener("click", () => {
          if (!document.body.classList.contains("record-mode")) {
            removeMessage(item.id);
          }
        });
        els.chatFeed.appendChild(div);
        return;
      }

      if (item.type === "event") {
        flushGroup();
        const ev = document.createElement("div");
        ev.className = "sys-event";
        ev.textContent = item.text;
        ev.title = "Click to remove in Edit Mode";
        ev.addEventListener("click", () => {
          if (!document.body.classList.contains("record-mode")) {
            removeMessage(item.id);
          }
        });
        els.chatFeed.appendChild(ev);
        return;
      }

      // Stack consecutive items from the same sender under ONE header & rail
      if (!currentGroup || currentSender !== item.sender) {
        flushGroup();
        currentSender = item.sender;
        currentGroup = document.createElement("div");
        currentGroup.className = `msg-group ${item.sender}`;

        const senderEl = document.createElement("div");
        senderEl.className = "msg-sender";
        senderEl.textContent = item.sender === "me" ? "ME" : contactUpper;
        currentGroup.appendChild(senderEl);

        currentStack = document.createElement("div");
        currentStack.className = "msg-stack";
        currentGroup.appendChild(currentStack);
      }

      currentStack.appendChild(buildRailItemElement(item));
    });

    flushGroup();

    if (scrollToBottom) {
      els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
    }
  }

  function renderAll(scroll = false) {
    applySettings();
    renderFeed(scroll);
  }

  function removeMessage(id) {
    state.messages = state.messages.filter((m) => m.id !== id);
    if (mediaUrls.has(id)) {
      URL.revokeObjectURL(mediaUrls.get(id));
      mediaUrls.delete(id);
      deleteMediaBlob(id);
    }
    saveState();
    renderFeed(false);
  }

  // ===== Full-Screen Viewer (Handles Both Tap-to-View Snaps & Direct Chat Media) =====
  function stopSnapViewer(markOpened = true) {
    if (viewerRaf) {
      cancelAnimationFrame(viewerRaf);
      viewerRaf = null;
    }

    els.viewerVideo.pause();
    els.viewerVideo.loop = false;
    els.viewerVideo.onended = null;
    els.viewerVideo.removeAttribute("src");
    els.viewerVideo.load();
    els.viewerImage.style.display = "none";
    els.viewerVideo.style.display = "none";
    els.viewerProgress.style.width = "0%";
    els.snapViewer.classList.remove("active", "media-mode", "media-photo");

    if (markOpened && !activeViewerIsDirectMedia && activeSnapId) {
      const snap = state.messages.find((m) => m.id === activeSnapId);
      if (snap) {
        snap.opened = true;
        saveState();
        renderFeed(false);
      }
    }
    activeSnapId = null;
    activeViewerIsDirectMedia = false;
  }

  function populateViewerHeader(item) {
    const isMe = item.sender === "me";
    const displayName = isMe ? "Me" : state.settings.contactName || "Maya";

    els.viewerName.textContent = displayName;
    els.viewerTime.textContent = item.timeLabel || "Just now";
    renderAvatarInto(
      els.viewerAvatar,
      displayName,
      isMe ? "" : state.settings.avatarDataUrl
    );

    if (item.caption && item.caption.trim()) {
      els.viewerCaption.innerHTML = renderAppleEmojiHtml(item.caption.trim());
      els.viewerCaption.classList.add("has-text");
    } else {
      els.viewerCaption.innerHTML = "";
      els.viewerCaption.classList.remove("has-text");
    }
  }

  function openSnap(snap) {
    if (snap.opened && document.body.classList.contains("record-mode")) {
      return;
    }

    const src = mediaUrls.get(snap.id) || snap.inlineSrc;
    if (!src) {
      alert("This snap's file is no longer cached. Please re-attach it from the panel.");
      return;
    }

    activeSnapId = snap.id;
    activeViewerIsDirectMedia = false;
    populateViewerHeader(snap);

    els.viewerProgress.style.width = "0%";
    els.snapViewer.classList.remove("media-mode", "media-photo");
    els.snapViewer.classList.add("active");

    if (snap.mediaType === "video") {
      els.viewerImage.style.display = "none";
      els.viewerVideo.style.display = "block";
      els.viewerVideo.loop = false;
      els.viewerVideo.src = src;
      els.viewerVideo.currentTime = 0;
      els.viewerVideo.muted = false;
      els.viewerTimer.textContent = "•";

      const tickVideo = () => {
        const vid = els.viewerVideo;
        if (!els.snapViewer.classList.contains("active")) return;
        if (vid.duration && isFinite(vid.duration)) {
          const pct = Math.min(100, (vid.currentTime / vid.duration) * 100);
          els.viewerProgress.style.width = `${pct}%`;
          const remaining = Math.max(0, Math.ceil(vid.duration - vid.currentTime));
          els.viewerTimer.textContent = String(remaining);
        }
        viewerRaf = requestAnimationFrame(tickVideo);
      };

      els.viewerVideo.onended = () => stopSnapViewer(true);
      els.viewerVideo
        .play()
        .then(() => {
          viewerRaf = requestAnimationFrame(tickVideo);
        })
        .catch(() => {
          els.viewerVideo.muted = true;
          els.viewerVideo.play().catch(() => {});
          viewerRaf = requestAnimationFrame(tickVideo);
        });
    } else {
      els.viewerVideo.style.display = "none";
      els.viewerImage.style.display = "block";
      els.viewerImage.src = src;

      const durationMs = Math.max(1, Number(snap.duration) || 5) * 1000;
      const startTime = performance.now();

      const tickPhoto = (now) => {
        if (!els.snapViewer.classList.contains("active")) return;
        const elapsed = now - startTime;
        const pct = Math.min(100, (elapsed / durationMs) * 100);
        els.viewerProgress.style.width = `${pct}%`;
        const remaining = Math.max(0, Math.ceil((durationMs - elapsed) / 1000));
        els.viewerTimer.textContent = String(remaining);
        if (elapsed < durationMs) {
          viewerRaf = requestAnimationFrame(tickPhoto);
        } else {
          stopSnapViewer(true);
        }
      };

      viewerRaf = requestAnimationFrame(tickPhoto);
    }
  }

  function openDirectMedia(item) {
    const src = mediaUrls.get(item.id) || item.inlineSrc;
    if (!src) {
      alert("This media file is no longer cached. Please re-attach it from the panel.");
      return;
    }

    activeSnapId = item.id;
    activeViewerIsDirectMedia = true;
    populateViewerHeader(item);

    els.viewerProgress.style.width = "0%";
    els.snapViewer.classList.add("active", "media-mode");
    els.snapViewer.classList.toggle("media-photo", item.mediaType !== "video");

    if (item.mediaType === "video") {
      els.viewerImage.style.display = "none";
      els.viewerVideo.style.display = "block";
      els.viewerVideo.loop = true;
      els.viewerVideo.onended = null;
      els.viewerVideo.src = src;
      els.viewerVideo.currentTime = 0;
      els.viewerVideo.muted = false;

      const tickMediaVideo = () => {
        const vid = els.viewerVideo;
        if (!els.snapViewer.classList.contains("active")) return;
        if (vid.duration && isFinite(vid.duration)) {
          const pct = Math.min(100, (vid.currentTime / vid.duration) * 100);
          els.viewerProgress.style.width = `${pct}%`;
        }
        viewerRaf = requestAnimationFrame(tickMediaVideo);
      };

      els.viewerVideo
        .play()
        .then(() => {
          viewerRaf = requestAnimationFrame(tickMediaVideo);
        })
        .catch(() => {
          els.viewerVideo.muted = true;
          els.viewerVideo.play().catch(() => {});
          viewerRaf = requestAnimationFrame(tickMediaVideo);
        });
    } else {
      els.viewerVideo.style.display = "none";
      els.viewerImage.style.display = "block";
      els.viewerImage.src = src;
    }
  }

  // ===== Record Mode =====
  function showToast(msg) {
    els.recordToast.textContent = msg;
    els.recordToast.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      els.recordToast.classList.remove("show");
    }, 2600);
  }

  function toggleRecordMode(enable) {
    const shouldEnable =
      typeof enable === "boolean"
        ? enable
        : !document.body.classList.contains("record-mode");

    document.body.classList.toggle("record-mode", shouldEnable);
    if (shouldEnable) {
      showToast("Record Mode active — tap top iOS clock bar to exit");
    }
  }

  // ===== Switchers =====
  function setSender(sender) {
    activeSender = sender;
    els.btnSenderThem.classList.toggle("active-them", sender === "them");
    els.btnSenderMe.classList.toggle("active-me", sender === "me");
  }

  function setMediaMode(mode) {
    activeMediaMode = mode;
    const isDirect = mode === "media";
    els.btnMediaSnap.classList.toggle("active-purple", !isDirect);
    els.btnMediaDirect.classList.toggle("active-them", isDirect);
    els.photoSecsField.style.display = isDirect ? "none" : "flex";
    els.btnSendSnap.textContent = isDirect
      ? "Add Chat Media (Thumbnail)"
      : "Add Tap-to-View Snap";
    els.btnSendSnap.classList.toggle("btn-purple", !isDirect);
    els.btnSendSnap.classList.toggle("btn-primary", isDirect);
  }

  // ===== Event Listeners =====
  function bindEvents() {
    els.btnRecordMode.addEventListener("click", () => toggleRecordMode(true));

    els.iosStatusBar.addEventListener("click", () => {
      if (document.body.classList.contains("record-mode")) {
        toggleRecordMode(false);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (els.snapViewer.classList.contains("active")) {
          stopSnapViewer(true);
        } else if (document.body.classList.contains("record-mode")) {
          toggleRecordMode(false);
        }
      }
    });

    els.snapViewer.addEventListener("click", () => stopSnapViewer(true));

    // Theme Light / Dark
    els.btnThemeLight.addEventListener("click", () => {
      state.settings.theme = "light";
      saveState();
      applySettings();
    });

    els.btnThemeDark.addEventListener("click", () => {
      state.settings.theme = "dark";
      saveState();
      applySettings();
    });

    // Contact & iOS Status Bar inputs
    els.inputContactName.addEventListener("input", () => {
      state.settings.contactName = els.inputContactName.value || "Maya";
      saveState();
      renderAll(false);
    });

    els.inputContactSub.addEventListener("input", () => {
      state.settings.contactSub = els.inputContactSub.value;
      saveState();
      applySettings();
    });

    els.inputStatusTime.addEventListener("input", () => {
      state.settings.statusTime = els.inputStatusTime.value || "9:41";
      saveState();
      applySettings();
    });

    els.inputBattery.addEventListener("input", () => {
      state.settings.battery = Number(els.inputBattery.value) || 82;
      saveState();
      applySettings();
    });

    els.inputScale.addEventListener("input", () => {
      state.settings.scale = Number(els.inputScale.value) || 1;
      saveState();
      applySettings();
    });

    els.inputAvatarFile.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.settings.avatarDataUrl = String(reader.result || "");
        saveState();
        applySettings();
      };
      reader.readAsDataURL(file);
    });

    els.btnClearAvatar.addEventListener("click", () => {
      state.settings.avatarDataUrl = "";
      els.inputAvatarFile.value = "";
      saveState();
      applySettings();
    });

    // Sender & Media Mode buttons
    els.btnSenderThem.addEventListener("click", () => setSender("them"));
    els.btnSenderMe.addEventListener("click", () => setSender("me"));
    els.btnMediaSnap.addEventListener("click", () => setMediaMode("snap"));
    els.btnMediaDirect.addEventListener("click", () => setMediaMode("media"));

    // Quick Apple emoji strip
    els.emojiStrip.querySelectorAll(".emoji-chip").forEach((chip) => {
      chip.innerHTML = renderAppleEmojiHtml(chip.dataset.emoji);
      chip.addEventListener("click", () => {
        const emoji = chip.dataset.emoji;
        const input = els.inputMsgText;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
        input.focus();
        input.setSelectionRange(start + emoji.length, start + emoji.length);
      });
    });

    // Send chat message
    const handleSendChat = () => {
      const text = els.inputMsgText.value.trim();
      if (!text) return;
      state.messages.push({
        id: uid(),
        type: "chat",
        sender: activeSender,
        text,
        saved: els.chkSaved.checked,
        status: els.selectMsgStatus.value,
      });
      els.inputMsgText.value = "";
      saveState();
      renderFeed(true);
    };

    els.btnSendMsg.addEventListener("click", handleSendChat);
    els.inputMsgText.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleSendChat();
      }
    });

    // Attach Tap-to-View Snap OR Direct Chat Media Thumbnail
    els.btnSendSnap.addEventListener("click", async () => {
      const file = els.inputSnapFile.files && els.inputSnapFile.files[0];
      if (!file) {
        alert("Choose a video or photo file from your device first.");
        return;
      }

      const id = uid();
      const mediaType = file.type.startsWith("video/") ? "video" : "photo";
      const blobUrl = URL.createObjectURL(file);
      mediaUrls.set(id, blobUrl);
      await saveMediaBlob(id, file);

      if (activeMediaMode === "media") {
        state.messages.push({
          id,
          type: "media",
          sender: activeSender,
          mediaType,
          caption: els.inputSnapCaption.value.trim(),
          timeLabel: els.inputSnapTime.value.trim() || "Just now",
        });
      } else {
        state.messages.push({
          id,
          type: "snap",
          sender: activeSender,
          mediaType,
          caption: els.inputSnapCaption.value.trim(),
          timeLabel: els.inputSnapTime.value.trim() || "Just now",
          duration: Math.max(1, Number(els.inputSnapDuration.value) || 5),
          opened: false,
        });
      }

      els.inputSnapFile.value = "";
      els.inputSnapCaption.value = "";
      saveState();
      renderFeed(true);
    });

    // Dividers & system events
    els.btnAddDivider.addEventListener("click", () => {
      const text = els.inputDividerText.value.trim();
      if (!text) return;
      state.messages.push({ id: uid(), type: "divider", text });
      saveState();
      renderFeed(true);
    });

    els.btnAddScreenshot.addEventListener("click", () => {
      const who =
        activeSender === "me"
          ? "YOU TOOK A SCREENSHOT OF CHAT!"
          : `${(state.settings.contactName || "MAYA").toUpperCase()} TOOK A SCREENSHOT OF CHAT!`;
      state.messages.push({ id: uid(), type: "event", text: who });
      saveState();
      renderFeed(true);
    });

    els.btnToggleTyping.addEventListener("click", () => {
      isTypingVisible = !isTypingVisible;
      els.typingBar.classList.toggle("active", isTypingVisible);
    });

    els.btnResetSnaps.addEventListener("click", () => {
      state.messages.forEach((m) => {
        if (m.type === "snap") m.opened = false;
      });
      saveState();
      renderFeed(false);
    });

    els.btnLoadDemo.addEventListener("click", () => {
      loadDemoConversation();
    });

    els.btnClearChat.addEventListener("click", async () => {
      state.messages = [];
      await clearAllMediaBlobs();
      saveState();
      renderFeed(false);
    });
  }

  // ===== Init =====
  async function init() {
    const hasSaved = loadState();
    await loadAllMediaBlobs();
    bindEvents();
    setMediaMode("snap");
    if (!hasSaved || state.messages.length === 0) {
      loadDemoConversation();
    } else {
      renderAll(true);
    }
  }

  init();
})();
