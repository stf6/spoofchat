(() => {
  const STORAGE_KEY = "spoofchat_snap_state_v1";
  const DB_NAME = "spoofchat_media_db";
  const DB_STORE = "media";
  const APPLE_EMOJI_BASE =
    "https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/";
  const REACTION_EMOJIS = ["❤️", "😂", "😭", "🔥", "💀", "👀", "👍"];

  const $ = (id) => document.getElementById(id);

  const els = {
    phoneFrame: $("phoneFrame"),
    iosStatusBar: $("iosStatusBar"),
    statusTime: $("statusTime"),
    batteryFill: $("batteryFill"),
    batteryPct: $("batteryPct"),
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
    viewerCaption: $("viewerCaption"),

    btnRecordMode: $("btnRecordMode"),
    btnCaptureUi: $("btnCaptureUi"),
    selectRecordQuality: $("selectRecordQuality"),
    selectRecordFps: $("selectRecordFps"),
    chkSquareRecord: $("chkSquareRecord"),
    chkShowIsland: $("chkShowIsland"),
    chkAutoResetSnaps: $("chkAutoResetSnaps"),
    captureHint: $("captureHint"),
    btnStopCapture: $("btnStopCapture"),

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
    replyBanner: $("replyBanner"),
    replyBannerText: $("replyBannerText"),
    btnClearReply: $("btnClearReply"),
    inputMsgText: $("inputMsgText"),
    emojiStrip: $("emojiStrip"),
    chkSaved: $("chkSaved"),
    selectMsgStatus: $("selectMsgStatus"),
    btnSendMsg: $("btnSendMsg"),

    btnMediaSnap: $("btnMediaSnap"),
    btnMediaDirect: $("btnMediaDirect"),
    inputSnapFile: $("inputSnapFile"),
    inputSnapCaption: $("inputSnapCaption"),
    inputSnapCaptionY: $("inputSnapCaptionY"),
    captionYValue: $("captionYValue"),
    inputSnapTime: $("inputSnapTime"),
    inputSnapDuration: $("inputSnapDuration"),
    photoSecsField: $("photoSecsField"),
    snapOpenedRow: $("snapOpenedRow"),
    chkSnapStartOpened: $("chkSnapStartOpened"),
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
  let activeMediaMode = "snap";
  let activeReply = null;
  let openReactionPickerId = null;
  let isTypingVisible = false;
  let viewerRaf = null;
  let activeSnapId = null;
  let activeViewerIsDirectMedia = false;
  let lastViewerVideoSrc = "";
  let toastTimeout = null;
  const mediaUrls = new Map();
  const posterUrls = new Map();

  const defaultSettings = {
    theme: "light",
    squareCorners: true,
    showIsland: false,
    autoResetSnaps: false,
    recordQuality: "retina3x",
    recordFps: 30,
    v2DefaultsApplied: true,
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
    posterUrls.clear();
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

  // ===== Extract Static JPEG Poster for Inline Video Thumbnails =====
  function extractVideoPoster(blobUrl) {
    return new Promise((resolve) => {
      const tempVid = document.createElement("video");
      tempVid.muted = true;
      tempVid.playsInline = true;
      tempVid.preload = "auto";

      let settled = false;
      const finish = (poster, durationLabel) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        try {
          tempVid.pause();
          tempVid.removeAttribute("src");
          tempVid.load();
        } catch (_) {}
        resolve({ poster, durationLabel });
      };

      const timeout = setTimeout(() => finish("", ""), 4000);

      const captureFrame = () => {
        const durLabel =
          isFinite(tempVid.duration) && tempVid.duration > 0
            ? formatDuration(tempVid.duration)
            : "";
        try {
          const vw = tempVid.videoWidth || 352;
          const vh = tempVid.videoHeight || 476;
          const maxW = 540;
          const scale = Math.min(1, maxW / vw);
          const c = document.createElement("canvas");
          c.width = Math.max(2, Math.round(vw * scale));
          c.height = Math.max(2, Math.round(vh * scale));
          const cx = c.getContext("2d");
          cx.drawImage(tempVid, 0, 0, c.width, c.height);
          finish(c.toDataURL("image/jpeg", 0.9), durLabel);
        } catch (_) {
          finish("", durLabel);
        }
      };

      tempVid.onloadeddata = () => {
        const target =
          isFinite(tempVid.duration) && tempVid.duration > 0.25 ? 0.15 : 0;
        if (target > 0) {
          tempVid.onseeked = captureFrame;
          try {
            tempVid.currentTime = target;
          } catch (_) {
            captureFrame();
          }
        } else {
          captureFrame();
        }
      };

      tempVid.onerror = () => finish("", "");
      tempVid.src = blobUrl;
      tempVid.load();
    });
  }

  async function warmMissingVideoPosters() {
    let changed = false;
    for (const item of state.messages) {
      if (item.type === "media" && item.mediaType === "video") {
        if (posterUrls.has(item.id) || item.posterDataUrl) {
          if (item.posterDataUrl && !posterUrls.has(item.id)) {
            posterUrls.set(item.id, item.posterDataUrl);
          }
          continue;
        }
        const src = mediaUrls.get(item.id);
        if (!src) continue;
        const { poster, durationLabel } = await extractVideoPoster(src);
        if (poster) {
          posterUrls.set(item.id, poster);
          changed = true;
        }
        if (durationLabel && !item.videoDurationLabel) {
          item.videoDurationLabel = durationLabel;
          changed = true;
        }
      }
    }
    if (changed) {
      saveState();
      renderFeed(false);
    }
  }

  // ===== Apple Emoji Conversion (CORS-safe for Canvas Recording) =====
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
        `<img class="apple-emoji" crossorigin="anonymous" src="${APPLE_EMOJI_BASE}${primaryCode}.png" alt="${safeRaw}" data-alt="${altCode}" onerror="if(!this.dataset.tried){this.dataset.tried='1';this.src='${APPLE_EMOJI_BASE}'+this.dataset.alt+'.png';}else{this.replaceWith(document.createTextNode(this.alt));}" />`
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

  // ===== Authentic iOS Snapchat Snap Icons =====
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
          const loadedSettings = { ...defaultSettings, ...(parsed.settings || {}) };
          if (!parsed.settings || !parsed.settings.v2DefaultsApplied) {
            loadedSettings.recordQuality = "retina3x";
            loadedSettings.autoResetSnaps = false;
            loadedSettings.v2DefaultsApplied = true;
          }
          if (!["retina3x", "ultra", "hd1080"].includes(loadedSettings.recordQuality)) {
            loadedSettings.recordQuality = "retina3x";
          }
          loadedSettings.recordFps = Number(loadedSettings.recordFps) === 60 ? 60 : 30;
          state.settings = loadedSettings;
          state.messages = Array.isArray(parsed.messages) ? parsed.messages : [];
          saveState();
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  // ===== Demo Data =====
  function createDemoSvgDataUrl(title, sub, c1, c2) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="2556" viewBox="0 0 1180 2556">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${c1}"/>
          <stop offset="100%" stop-color="${c2}"/>
        </linearGradient>
      </defs>
      <rect width="1180" height="2556" fill="url(#g)"/>
      <circle cx="590" cy="990" r="260" fill="rgba(255,255,255,0.14)"/>
      <text x="590" y="1010" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="56" font-weight="700">${title}</text>
      <text x="590" y="1095" text-anchor="middle" fill="rgba(255,255,255,0.85)" font-family="sans-serif" font-size="36">${sub}</text>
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
        reactions: ["😂"],
      },
      {
        id: uid(),
        type: "chat",
        sender: "me",
        text: "swear it was an accident 😂😂",
        saved: true,
        status: "",
        replyTo: {
          sender: "them",
          snippet: "WAIT did you actually just send that 😭💀",
        },
        reactions: ["💀"],
      },
      {
        id: uid(),
        type: "snap",
        sender: "me",
        mediaType: "video",
        inlineSrc: createDemoSvgDataUrl("SENT SNAP", "Own sent snap (no reply bar)", "#2a1b4e", "#9b55d6"),
        caption: "look what happened 😭",
        captionY: 62,
        timeLabel: "4m ago",
        duration: 5,
        opened: true,
      },
      {
        id: uid(),
        type: "media",
        sender: "them",
        mediaType: "photo",
        inlineSrc: createDemoSvgDataUrl("CHAT MEDIA", "Tap thumbnail to expand", "#12263a", "#e06c9f"),
        caption: "saved straight from camera roll 👀",
        captionY: 56,
        timeLabel: "2m ago",
        reactions: ["❤️"],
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
    clearActiveReply();
    saveState();
    renderAll(true);
  }

  function uid() {
    return "m_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  // ===== Quoted Reply Helpers =====
  function getItemSnippet(item) {
    if (item.type === "chat") return item.text || "Chat";
    if (item.type === "snap") {
      return item.caption ? item.caption : item.mediaType === "video" ? "Video Snap" : "Snap";
    }
    if (item.type === "media") {
      return item.caption ? item.caption : item.mediaType === "video" ? "Video" : "Photo";
    }
    return "Message";
  }

  function setActiveReply(item) {
    const contactUpper = (state.settings.contactName || "THEM").toUpperCase();
    activeReply = {
      sender: item.sender,
      snippet: getItemSnippet(item),
    };
    const who = item.sender === "me" ? "ME" : contactUpper;
    els.replyBannerText.textContent = `Replying to ${who}: "${activeReply.snippet}"`;
    els.replyBanner.style.borderLeftColor =
      item.sender === "me" ? "var(--snap-red)" : "var(--snap-blue)";
    els.replyBanner.classList.add("active");
    els.inputMsgText.focus();
  }

  function clearActiveReply() {
    activeReply = null;
    els.replyBanner.classList.remove("active");
    els.replyBannerText.textContent = "";
  }

  // ===== Reaction Helpers =====
  function toggleReaction(item, emoji) {
    if (!Array.isArray(item.reactions)) item.reactions = [];
    const idx = item.reactions.indexOf(emoji);
    if (idx >= 0) {
      item.reactions.splice(idx, 1);
    } else {
      item.reactions.push(emoji);
    }
    saveState();
    renderFeed(false);
  }

  // ===== Dynamic Recording Preset Labels (Smart Bitrate Scaling for 30/60 fps) =====
  function getPresetMetaSafe(qualityKey, fps) {
    const rec = window.SpoofChatRecorder;
    if (rec && typeof rec.getPresetMeta === "function") {
      return rec.getPresetMeta(qualityKey, fps);
    }
    const table = {
      retina3x: { width: 1180, height: 2556, label: "3x Retina", b30: 10, b60: 13.5 },
      ultra: { width: 1368, height: 2964, label: "Ultra Sharp", b30: 13.5, b60: 18 },
      hd1080: { width: 1080, height: 2340, label: "Full HD", b30: 7.5, b60: 10 },
    };
    const row = table[qualityKey] || table.retina3x;
    const safeFps = Number(fps) === 60 ? 60 : 30;
    return {
      width: row.width,
      height: row.height,
      label: row.label,
      fps: safeFps,
      mbps: safeFps === 60 ? row.b60 : row.b30,
    };
  }

  function updateRecordUiLabels() {
    const fps = Number(state.settings.recordFps) === 60 ? 60 : 30;
    const quality = state.settings.recordQuality || "retina3x";

    if (els.selectRecordQuality) {
      Array.from(els.selectRecordQuality.options).forEach((opt) => {
        const m = getPresetMetaSafe(opt.value, fps);
        opt.textContent = `${m.width}×${m.height} (${m.mbps} Mbps)`;
      });
    }

    const active = getPresetMetaSafe(quality, fps);
    if (els.btnCaptureUi) {
      els.btnCaptureUi.textContent = `Record UI Frame Only (${active.label} · ${fps} fps)`;
    }
    if (els.captureHint) {
      const estMb = Math.round((active.mbps * 15) / 8);
      let hint = `iPhone ${active.label} · ${active.width}×${active.height} @ ${fps} fps · ${active.mbps} Mbps (~${estMb} MB per 15s).`;
      if (quality === "ultra" && fps === 60) {
        hint += " Note: Ultra + 60 fps approaches H.264 Level 5.1 limits and may drop frames on some tablets.";
      }
      els.captureHint.textContent = hint;
    }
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
    els.phoneFrame.classList.toggle("square-corners", Boolean(s.squareCorners));
    els.phoneFrame.classList.toggle("hide-island", !s.showIsland);

    els.btnThemeLight.classList.toggle("active-neutral", !isDark);
    els.btnThemeDark.classList.toggle("active-neutral", isDark);
    els.chkSquareRecord.checked = Boolean(s.squareCorners);
    els.chkShowIsland.checked = Boolean(s.showIsland);
    if (els.chkAutoResetSnaps) els.chkAutoResetSnaps.checked = Boolean(s.autoResetSnaps);
    if (els.selectRecordQuality) els.selectRecordQuality.value = s.recordQuality || "retina3x";
    if (els.selectRecordFps) els.selectRecordFps.value = String(Number(s.recordFps) === 60 ? 60 : 30);
    updateRecordUiLabels();

    els.headerContactName.textContent = s.contactName || "Maya";
    els.headerContactSub.innerHTML = renderAppleEmojiHtml(s.contactSub || "");
    els.typingLabel.textContent = `${s.contactName || "Maya"} is typing`;
    els.statusTime.textContent = s.statusTime || "9:41";

    const batt = Math.max(5, Math.min(100, Math.round(Number(s.battery) || 82)));
    els.batteryFill.style.width = `${batt}%`;
    if (els.batteryPct) {
      els.batteryPct.textContent = String(batt);
    }
    if (batt <= 20) {
      els.batteryFill.style.background = isDark ? "#ff453a" : "#ff3b30";
      if (els.batteryPct) els.batteryPct.style.color = "#ffffff";
    } else {
      els.batteryFill.style.background = isDark ? "#ffffff" : "#000000";
      if (els.batteryPct) els.batteryPct.style.color = isDark ? "#000000" : "#ffffff";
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
    const contactUpper = (state.settings.contactName || "THEM").toUpperCase();
    const rail = document.createElement("div");
    rail.className = "msg-rail-item" + (item.type === "chat" && item.saved ? " saved" : "");

    if (item.replyTo && item.replyTo.snippet) {
      const qBox = document.createElement("div");
      qBox.className = `reply-quote-box ${item.replyTo.sender === "me" ? "from-me" : "from-them"}`;

      const qSender = document.createElement("div");
      qSender.className = "reply-quote-sender";
      qSender.textContent = item.replyTo.sender === "me" ? "ME" : contactUpper;

      const qText = document.createElement("div");
      qText.className = "reply-quote-text";
      qText.innerHTML = renderAppleEmojiHtml(item.replyTo.snippet);

      qBox.appendChild(qSender);
      qBox.appendChild(qText);
      rail.appendChild(qBox);
    }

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
        if (item.sender === "me") {
          sub.textContent = item.timeLabel || "Just now";
        } else {
          sub.textContent = item.timeLabel ? `Tap to replay · ${item.timeLabel}` : "Tap to replay";
        }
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
          const cachedPoster = posterUrls.get(item.id) || item.posterDataUrl;
          if (cachedPoster) {
            const img = document.createElement("img");
            img.className = "chat-media-thumb";
            img.src = cachedPoster;
            img.alt = "Video thumbnail";
            card.appendChild(img);
          } else {
            const placeholder = document.createElement("div");
            placeholder.className = "chat-media-thumb";
            placeholder.style.background = "#1a1d24";
            card.appendChild(placeholder);
          }

          const durBadge = document.createElement("div");
          durBadge.className = "chat-media-duration";
          durBadge.textContent = item.videoDurationLabel || "VIDEO";

          const playBtn = document.createElement("div");
          playBtn.className = "chat-media-play";
          playBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M6.5 4.8c0-1.15 1.25-1.85 2.23-1.26l11.2 6.7c.95.57.95 1.95 0 2.52l-11.2 6.7c-.98.59-2.23-.11-2.23-1.26V4.8Z"/>
          </svg>`;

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
        const capY = Number.isFinite(Number(item.captionY)) ? Number(item.captionY) : 56;
        cap.style.top = `${capY}%`;
        cap.innerHTML = renderAppleEmojiHtml(item.caption.trim());
        card.appendChild(cap);
      }

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        openDirectMedia(item);
      });

      rail.appendChild(card);
    }

    if (Array.isArray(item.reactions) && item.reactions.length > 0) {
      const reactRow = document.createElement("div");
      reactRow.className = "msg-reactions";
      item.reactions.forEach((em) => {
        const pill = document.createElement("span");
        pill.className = "reaction-pill";
        pill.innerHTML = renderAppleEmojiHtml(em);
        pill.title = "Tap to remove reaction in Edit Mode";
        pill.addEventListener("click", (e) => {
          e.stopPropagation();
          if (document.body.classList.contains("record-mode")) return;
          toggleReaction(item, em);
        });
        reactRow.appendChild(pill);
      });
      rail.appendChild(reactRow);
    }

    if (openReactionPickerId === item.id) {
      const picker = document.createElement("div");
      picker.className = "reaction-picker-bar";
      REACTION_EMOJIS.forEach((em) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className =
          "reaction-pick-btn" +
          (Array.isArray(item.reactions) && item.reactions.includes(em) ? " active" : "");
        btn.innerHTML = renderAppleEmojiHtml(em);
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleReaction(item, em);
        });
        picker.appendChild(btn);
      });
      rail.appendChild(picker);
    }

    const actions = document.createElement("div");
    actions.className = "msg-actions";

    if (item.type === "snap") {
      const toggleStateBtn = document.createElement("button");
      toggleStateBtn.type = "button";
      toggleStateBtn.className = "msg-act-btn";
      toggleStateBtn.title = item.opened ? "Switch to New / Unopened" : "Switch to Opened (Replayable)";
      toggleStateBtn.innerHTML = item.opened
        ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`
        : `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><line x1="3" y1="3" x2="21" y2="21"/></svg>`;
      toggleStateBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        item.opened = !item.opened;
        saveState();
        renderFeed(false);
      });
      actions.appendChild(toggleStateBtn);
    }

    const replyBtn = document.createElement("button");
    replyBtn.type = "button";
    replyBtn.className = "msg-act-btn";
    replyBtn.title = "Quote reply";
    replyBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`;
    replyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setActiveReply(item);
    });

    const reactBtn = document.createElement("button");
    reactBtn.type = "button";
    reactBtn.className = "msg-act-btn";
    reactBtn.title = "Add emoji reaction";
    reactBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M8.5 14.5a4 4 0 0 0 7 0"/><circle cx="9.2" cy="9.8" r="1" fill="currentColor" stroke="none"/><circle cx="14.8" cy="9.8" r="1" fill="currentColor" stroke="none"/></svg>`;
    reactBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openReactionPickerId = openReactionPickerId === item.id ? null : item.id;
      renderFeed(false);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "msg-act-btn del";
    delBtn.title = "Delete";
    delBtn.innerHTML = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>`;
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      removeMessage(item.id);
    });

    actions.appendChild(replyBtn);
    actions.appendChild(reactBtn);
    actions.appendChild(delBtn);
    rail.appendChild(actions);

    return rail;
  }

  function renderFeed(scrollToBottom = false) {
    const prevScrollTop = els.chatFeed.scrollTop;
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
    } else {
      els.chatFeed.scrollTop = prevScrollTop;
    }
  }

  function renderAll(scroll = false) {
    applySettings();
    renderFeed(scroll);
  }

  function removeMessage(id) {
    if (openReactionPickerId === id) openReactionPickerId = null;
    state.messages = state.messages.filter((m) => m.id !== id);
    posterUrls.delete(id);
    if (mediaUrls.has(id)) {
      URL.revokeObjectURL(mediaUrls.get(id));
      mediaUrls.delete(id);
      deleteMediaBlob(id);
    }
    saveState();
    renderFeed(false);
  }

  // ===== Full-Screen Viewer (Web-Audio-Safe Video Lifecycle) =====
  function playViewerVideo(src, shouldLoop, onEndedCallback) {
    const vid = els.viewerVideo;
    els.viewerImage.style.display = "none";
    vid.style.display = "block";
    vid.loop = shouldLoop;
    vid.onended = onEndedCallback || null;
    vid.muted = false;

    if (lastViewerVideoSrc !== src) {
      lastViewerVideoSrc = src;
      vid.src = src;
    } else {
      try {
        vid.currentTime = 0;
      } catch (_) {}
    }

    const attemptPlay = () => {
      vid.play().catch(() => {
        vid.muted = true;
        vid.play().catch(() => {});
      });
    };

    if (vid.readyState >= 2) {
      try {
        vid.currentTime = 0;
      } catch (_) {}
      attemptPlay();
    } else {
      const onCanPlay = () => {
        vid.removeEventListener("canplay", onCanPlay);
        attemptPlay();
      };
      vid.addEventListener("canplay", onCanPlay);
      attemptPlay();
    }
  }

  function stopSnapViewer(markOpened = true) {
    if (viewerRaf) {
      cancelAnimationFrame(viewerRaf);
      viewerRaf = null;
    }

    els.viewerVideo.pause();
    els.viewerVideo.loop = false;
    els.viewerVideo.onended = null;
    els.viewerImage.style.display = "none";
    els.viewerVideo.style.display = "none";
    els.viewerProgress.style.width = "0%";
    els.snapViewer.classList.remove("active", "media-mode", "media-photo", "own-snap", "hide-timer");

    if (markOpened && !activeViewerIsDirectMedia && activeSnapId) {
      const snap = state.messages.find((m) => m.id === activeSnapId);
      if (snap && !snap.opened) {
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

    els.snapViewer.classList.toggle("own-snap", isMe);
    els.viewerName.textContent = displayName;
    els.viewerTime.textContent = item.timeLabel || "Just now";
    renderAvatarInto(
      els.viewerAvatar,
      displayName,
      isMe ? "" : state.settings.avatarDataUrl
    );

    const capY = Number.isFinite(Number(item.captionY)) ? Number(item.captionY) : 56;
    els.viewerCaption.style.top = `${capY}%`;

    if (item.caption && item.caption.trim()) {
      els.viewerCaption.innerHTML = renderAppleEmojiHtml(item.caption.trim());
      els.viewerCaption.classList.add("has-text");
    } else {
      els.viewerCaption.innerHTML = "";
      els.viewerCaption.classList.remove("has-text");
    }
  }

  function openSnap(snap) {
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
    els.snapViewer.classList.toggle("hide-timer", snap.mediaType === "video");
    els.snapViewer.classList.add("active");

    if (snap.mediaType === "video") {
      playViewerVideo(src, false, () => stopSnapViewer(true));

      const tickVideo = () => {
        const vid = els.viewerVideo;
        if (!els.snapViewer.classList.contains("active")) return;
        if (vid.duration && isFinite(vid.duration)) {
          const pct = Math.min(100, (vid.currentTime / vid.duration) * 100);
          els.viewerProgress.style.width = `${pct}%`;
        }
        viewerRaf = requestAnimationFrame(tickVideo);
      };
      viewerRaf = requestAnimationFrame(tickVideo);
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
    els.snapViewer.classList.add("active", "media-mode", "hide-timer");
    els.snapViewer.classList.toggle("media-photo", item.mediaType !== "video");

    if (item.mediaType === "video") {
      playViewerVideo(src, true, null);

      const tickMediaVideo = () => {
        const vid = els.viewerVideo;
        if (!els.snapViewer.classList.contains("active")) return;
        if (vid.duration && isFinite(vid.duration)) {
          const pct = Math.min(100, (vid.currentTime / vid.duration) * 100);
          els.viewerProgress.style.width = `${pct}%`;
        }
        viewerRaf = requestAnimationFrame(tickMediaVideo);
      };
      viewerRaf = requestAnimationFrame(tickMediaVideo);
    } else {
      els.viewerVideo.style.display = "none";
      els.viewerImage.style.display = "block";
      els.viewerImage.src = src;
    }
  }

  // ===== Android-Compatible UI-Only Recorder =====
  function resetAllSnapsIfNeeded() {
    let anyReset = false;
    state.messages.forEach((m) => {
      if (m.type === "snap" && m.opened) {
        m.opened = false;
        anyReset = true;
      }
    });
    if (anyReset) {
      saveState();
    }
    return anyReset;
  }

  function startUiCapture() {
    if (!window.SpoofChatRecorder) {
      showToast("Recorder module failed to load — refresh page.");
      return;
    }
    let needsRender = false;
    if (state.settings.autoResetSnaps === true) {
      if (resetAllSnapsIfNeeded()) needsRender = true;
    }
    if (openReactionPickerId) {
      openReactionPickerId = null;
      needsRender = true;
    }
    if (needsRender) {
      renderFeed(false);
    }

    document.body.classList.add("record-mode");
    requestAnimationFrame(() => {
      window.SpoofChatRecorder.start(
        {
          quality: state.settings.recordQuality || "retina3x",
          fps: Number(state.settings.recordFps) === 60 ? 60 : 30,
        },
        () => {
          document.body.classList.remove("record-mode");
        },
        showToast
      );
    });
  }

  function stopUiCapture() {
    if (window.SpoofChatRecorder && window.SpoofChatRecorder.isActive()) {
      window.SpoofChatRecorder.stop();
    }
  }

  // ===== Record Mode =====
  function showToast(msg) {
    els.recordToast.textContent = msg;
    els.recordToast.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      els.recordToast.classList.remove("show");
    }, 3200);
  }

  function toggleRecordMode(enable, announce = true) {
    const shouldEnable =
      typeof enable === "boolean"
        ? enable
        : !document.body.classList.contains("record-mode");

    if (shouldEnable) {
      let needsRender = false;
      if (state.settings.autoResetSnaps === true && resetAllSnapsIfNeeded()) {
        needsRender = true;
      }
      if (openReactionPickerId) {
        openReactionPickerId = null;
        needsRender = true;
      }
      if (needsRender) {
        renderFeed(false);
      }
    }

    document.body.classList.toggle("record-mode", shouldEnable);
    if (shouldEnable && announce) {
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
    if (els.snapOpenedRow) {
      els.snapOpenedRow.style.display = isDirect ? "none" : "flex";
    }
    els.btnSendSnap.textContent = isDirect
      ? "Add Chat Media (Thumbnail)"
      : "Add Tap-to-View Snap";
    els.btnSendSnap.classList.toggle("btn-purple", !isDirect);
    els.btnSendSnap.classList.toggle("btn-primary", isDirect);
  }

  // ===== Event Listeners =====
  function bindEvents() {
    els.btnRecordMode.addEventListener("click", () => toggleRecordMode(true));
    els.btnCaptureUi.addEventListener("click", startUiCapture);
    els.btnStopCapture.addEventListener("click", stopUiCapture);

    if (els.selectRecordQuality) {
      els.selectRecordQuality.addEventListener("change", () => {
        state.settings.recordQuality = els.selectRecordQuality.value;
        saveState();
        updateRecordUiLabels();
      });
    }

    if (els.selectRecordFps) {
      els.selectRecordFps.addEventListener("change", () => {
        state.settings.recordFps = Number(els.selectRecordFps.value) === 60 ? 60 : 30;
        saveState();
        updateRecordUiLabels();
      });
    }

    els.chkSquareRecord.addEventListener("change", () => {
      state.settings.squareCorners = els.chkSquareRecord.checked;
      saveState();
      applySettings();
    });

    els.chkShowIsland.addEventListener("change", () => {
      state.settings.showIsland = els.chkShowIsland.checked;
      saveState();
      applySettings();
    });

    if (els.chkAutoResetSnaps) {
      els.chkAutoResetSnaps.addEventListener("change", () => {
        state.settings.autoResetSnaps = els.chkAutoResetSnaps.checked;
        saveState();
      });
    }

    if (els.inputSnapCaptionY && els.captionYValue) {
      els.inputSnapCaptionY.addEventListener("input", () => {
        els.captionYValue.textContent = `${els.inputSnapCaptionY.value}%`;
      });
    }

    els.iosStatusBar.addEventListener("click", () => {
      if (document.body.classList.contains("record-mode")) {
        if (window.SpoofChatRecorder && window.SpoofChatRecorder.isActive()) {
          stopUiCapture();
        } else {
          toggleRecordMode(false);
        }
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (els.snapViewer.classList.contains("active")) {
          stopSnapViewer(true);
        } else if (window.SpoofChatRecorder && window.SpoofChatRecorder.isActive()) {
          stopUiCapture();
        } else if (document.body.classList.contains("record-mode")) {
          toggleRecordMode(false);
        }
      }
    });

    els.snapViewer.addEventListener("click", () => stopSnapViewer(true));
    els.btnClearReply.addEventListener("click", clearActiveReply);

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

    els.btnSenderThem.addEventListener("click", () => setSender("them"));
    els.btnSenderMe.addEventListener("click", () => setSender("me"));
    els.btnMediaSnap.addEventListener("click", () => setMediaMode("snap"));
    els.btnMediaDirect.addEventListener("click", () => setMediaMode("media"));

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

    const handleSendChat = () => {
      const text = els.inputMsgText.value.trim();
      if (!text) return;
      const msg = {
        id: uid(),
        type: "chat",
        sender: activeSender,
        text,
        saved: els.chkSaved.checked,
        status: els.selectMsgStatus.value,
      };
      if (activeReply) {
        msg.replyTo = { ...activeReply };
      }
      state.messages.push(msg);
      els.inputMsgText.value = "";
      clearActiveReply();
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

      let poster = "";
      let videoDurationLabel = "";
      if (activeMediaMode === "media" && mediaType === "video") {
        const extracted = await extractVideoPoster(blobUrl);
        poster = extracted.poster;
        videoDurationLabel = extracted.durationLabel;
        if (poster) posterUrls.set(id, poster);
      }

      const captionY = els.inputSnapCaptionY ? Number(els.inputSnapCaptionY.value) || 56 : 56;

      const item =
        activeMediaMode === "media"
          ? {
              id,
              type: "media",
              sender: activeSender,
              mediaType,
              caption: els.inputSnapCaption.value.trim(),
              captionY,
              timeLabel: els.inputSnapTime.value.trim() || "Just now",
              videoDurationLabel,
            }
          : {
              id,
              type: "snap",
              sender: activeSender,
              mediaType,
              caption: els.inputSnapCaption.value.trim(),
              captionY,
              timeLabel: els.inputSnapTime.value.trim() || "Just now",
              duration: Math.max(1, Number(els.inputSnapDuration.value) || 5),
              opened: Boolean(els.chkSnapStartOpened && els.chkSnapStartOpened.checked),
            };

      if (activeReply) {
        item.replyTo = { ...activeReply };
      }

      state.messages.push(item);
      els.inputSnapFile.value = "";
      els.inputSnapCaption.value = "";
      clearActiveReply();
      saveState();
      renderFeed(true);
    });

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
      openReactionPickerId = null;
      clearActiveReply();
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
      warmMissingVideoPosters();
    }
  }

  init();
})();
