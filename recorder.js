(() => {
  const FRAME_W = 393;
  const FRAME_H = 852;
  const FONT_STACK =
    '"Avenir Next", "Plus Jakarta Sans", "Nunito Sans", -apple-system, BlinkMacSystemFont, sans-serif';

  // Exact iPhone 9:19.5 presets with even dimensions for sharp H.264 High Profile encoding & modest file sizes
  const QUALITY_PRESETS = {
    retina3x: { width: 1180, height: 2556, bitrate: 10_000_000, fps: 30 },
    ultra: { width: 1368, height: 2964, bitrate: 13_500_000, fps: 30 },
    hd1080: { width: 1080, height: 2340, bitrate: 7_500_000, fps: 30 },
  };

  let recorder = null;
  let canvasStream = null;
  let rafId = null;
  let chunks = [];
  let timerInterval = null;
  let startMs = 0;
  let canvasEl = null;
  let ctx = null;
  let activePreset = QUALITY_PRESETS.retina3x;
  let audioCtx = null;
  let mediaAudioSource = null;
  let audioDest = null;
  let lastBlobUrl = null;
  let isRecording = false;
  let lineCache = new WeakMap();

  function pickMimeType() {
    if (!window.MediaRecorder) return "";
    const list = [
      "video/mp4;codecs=avc1.640033,mp4a.40.2",
      "video/mp4;codecs=avc1.64002a,mp4a.40.2",
      "video/mp4;codecs=avc1.640028,mp4a.40.2",
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4",
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=h264,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    for (const mime of list) {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return "";
  }

  function fmtTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function roundRect(c, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  function roundRightRect(c, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + w - rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.lineTo(x, y + h);
    c.closePath();
  }

  function drawMediaFit(c, media, x, y, w, h, fit) {
    const mw = media.videoWidth || media.naturalWidth;
    const mh = media.videoHeight || media.naturalHeight;
    if (!mw || !mh) return;
    const mediaRatio = mw / mh;
    const boxRatio = w / h;
    try {
      if (fit === "contain") {
        let dw = w;
        let dh = h;
        let dx = x;
        let dy = y;
        if (mediaRatio > boxRatio) {
          dh = w / mediaRatio;
          dy = y + (h - dh) / 2;
        } else {
          dw = h * mediaRatio;
          dx = x + (w - dw) / 2;
        }
        c.drawImage(media, dx, dy, dw, dh);
      } else {
        let sx = 0;
        let sy = 0;
        let sw = mw;
        let sh = mh;
        if (mediaRatio > boxRatio) {
          sw = mh * boxRatio;
          sx = (mw - sw) / 2;
        } else {
          sh = mw / boxRatio;
          sy = (mh - sh) / 2;
        }
        c.drawImage(media, sx, sy, sw, sh, x, y, w, h);
      }
    } catch (_) {}
  }

  function drawCircleAvatar(c, containerEl, x, y, size, bg, textColor) {
    c.save();
    c.beginPath();
    c.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    c.closePath();
    c.fillStyle = bg;
    c.fill();
    c.clip();

    const img = containerEl ? containerEl.querySelector("img") : null;
    if (img && img.complete && img.naturalWidth > 0) {
      drawMediaFit(c, img, x, y, size, size, "cover");
    } else if (containerEl) {
      c.fillStyle = textColor;
      c.font = `700 ${Math.round(size * 0.42)}px ${FONT_STACK}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText((containerEl.textContent || "?").trim().slice(0, 1), x + size / 2, y + size / 2 + 0.5);
    }
    c.restore();
  }

  function getCachedLines(textNode, containerWidth) {
    const str = textNode.textContent || "";
    const existing = lineCache.get(textNode);
    if (existing && existing.str === str && Math.abs(existing.w - containerWidth) < 1) {
      return existing.lines;
    }

    const range = document.createRange();
    range.selectNodeContents(textNode);
    const allRects = range.getClientRects();
    if (!allRects || allRects.length === 0) return [];

    if (allRects.length === 1) {
      const lines = [{ text: str, start: 0, end: str.length }];
      lineCache.set(textNode, { str, w: containerWidth, lines });
      return lines;
    }

    const lines = [];
    let lineStart = 0;
    let curTop = null;

    for (let i = 0; i < str.length; i++) {
      range.setStart(textNode, i);
      range.setEnd(textNode, i + 1);
      const r = range.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (curTop === null) {
        curTop = r.top;
        lineStart = i;
      } else if (Math.abs(r.top - curTop) > Math.max(3, r.height * 0.45)) {
        lines.push({ text: str.slice(lineStart, i), start: lineStart, end: i });
        lineStart = i;
        curTop = r.top;
      }
    }
    if (lineStart < str.length) {
      lines.push({ text: str.slice(lineStart), start: lineStart, end: str.length });
    }

    lineCache.set(textNode, { str, w: containerWidth, lines });
    return lines;
  }

  function drawRichText(c, el, fRect, sX, sY, overrideColor) {
    if (!el) return;
    const cs = getComputedStyle(el);
    const elRect = el.getBoundingClientRect();
    if (elRect.width <= 0 || elRect.height <= 0) return;

    const cssScale = el.offsetWidth > 0 ? (elRect.width * sX) / el.offsetWidth : 1;
    const fontSize = (parseFloat(cs.fontSize) || 15) * cssScale;
    const fontWeight = cs.fontWeight || "500";
    const color = overrideColor || cs.color || "#16191c";

    c.save();
    c.font = `${fontWeight} ${fontSize}px ${FONT_STACK}`;
    c.fillStyle = color;
    c.textAlign = "left";
    c.textBaseline = "middle";

    const range = document.createRange();

    for (const node of el.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "IMG") {
        if (node.complete && node.naturalWidth > 0) {
          const ir = node.getBoundingClientRect();
          const ix = (ir.left - fRect.left) * sX;
          const iy = (ir.top - fRect.top) * sY;
          const iw = ir.width * sX;
          const ih = ir.height * sY;
          try {
            c.drawImage(node, ix, iy, iw, ih);
          } catch (_) {}
        }
      } else if (node.nodeType === Node.TEXT_NODE && node.textContent) {
        const lines = getCachedLines(node, Math.round(elRect.width));
        for (const seg of lines) {
          if (!seg.text) continue;
          try {
            range.setStart(node, seg.start);
            range.setEnd(node, seg.end);
            const rr = range.getBoundingClientRect();
            if (rr.width === 0 && rr.height === 0) continue;
            const tx = (rr.left - fRect.left) * sX;
            const ty = (rr.top + rr.height / 2 - fRect.top) * sY;
            c.fillText(seg.text, tx, ty);
          } catch (_) {}
        }
      }
    }
    c.restore();
  }

  function getPalette(isDark) {
    if (isDark) {
      return {
        surface: "#121212",
        text: "#f3f4f6",
        muted: "#989fa8",
        tint: "#232428",
        divider: "#222327",
        cardBg: "#1b1c20",
        cardBorder: "#2c2e35",
        icon: "#f1f3f5",
        iconSoft: "#9aa1aa",
        statusFg: "#ffffff",
        batteryTrack: "rgba(255,255,255,0.34)",
        batteryCap: "rgba(255,255,255,0.45)",
        batteryText: "#000000",
        callDivider: "#353841",
        reactionBg: "#25272d",
        reactionBorder: "#343740",
        red: "#f23c57",
        blue: "#0fadff",
        purple: "#9b55d6",
      };
    }
    return {
      surface: "#ffffff",
      text: "#16191c",
      muted: "#7c8591",
      tint: "#f2f3f5",
      divider: "#eceff2",
      cardBg: "#ffffff",
      cardBorder: "#e5e8ed",
      icon: "#1c1f24",
      iconSoft: "#656d78",
      statusFg: "#000000",
      batteryTrack: "rgba(0,0,0,0.32)",
      batteryCap: "rgba(0,0,0,0.42)",
      batteryText: "#ffffff",
      callDivider: "#dadfe6",
      reactionBg: "#f1f3f6",
      reactionBorder: "#e2e6ec",
      red: "#f23c57",
      blue: "#0fadff",
      purple: "#9b55d6",
    };
  }

  function drawSnapIcon(c, x, y, isMe, isOpened, color) {
    c.save();
    if (isMe) {
      c.beginPath();
      c.moveTo(x + 3, y + 2);
      c.lineTo(x + 14, y + 8);
      c.lineTo(x + 3, y + 14);
      c.closePath();
      c.lineJoin = "round";
      if (isOpened) {
        c.strokeStyle = color;
        c.lineWidth = 2;
        c.stroke();
      } else {
        c.fillStyle = color;
        c.fill();
      }
    } else {
      roundRect(c, x + 1.5, y + 1.5, 13, 13, 3.2);
      if (isOpened) {
        c.strokeStyle = color;
        c.lineWidth = 2;
        c.stroke();
      } else {
        c.fillStyle = color;
        c.fill();
      }
    }
    c.restore();
  }

  function drawStatusBar(c, p) {
    const timeEl = document.getElementById("statusTime");
    const battEl = document.getElementById("batteryFill");
    const pctEl = document.getElementById("batteryPct");

    c.fillStyle = p.surface;
    c.fillRect(0, 0, FRAME_W, 54);

    // Modern iOS bold 16.5px status clock
    c.fillStyle = p.statusFg;
    c.font = `700 16.5px -apple-system, "Plus Jakarta Sans", sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText((timeEl ? timeEl.textContent : "9:41").trim(), 54, 34);

    // Cellular Signal Bars
    const sigX = 299;
    const sigY = 28;
    const heights = [4.5, 6.5, 9, 11.5];
    c.fillStyle = p.statusFg;
    heights.forEach((h, i) => {
      roundRect(c, sigX + i * 4.5, sigY + (12 - h), 3, h, 1);
      c.fill();
    });

    // Wi-Fi
    const wx = 329;
    const wy = 38.5;
    c.fillStyle = p.statusFg;
    c.beginPath();
    c.arc(wx, wy, 1.4, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = p.statusFg;
    c.lineWidth = 1.6;
    c.lineCap = "round";
    c.beginPath();
    c.arc(wx, wy, 4.4, -Math.PI * 0.78, -Math.PI * 0.22);
    c.stroke();
    c.beginPath();
    c.arc(wx, wy, 7.8, -Math.PI * 0.78, -Math.PI * 0.22);
    c.stroke();

    // iOS 16+ Battery Pill with Percentage Inside
    const bx = 343;
    const by = 27.5;
    const bw = 26;
    const bh = 13;
    const pct = Math.max(5, Math.min(100, parseFloat(battEl && battEl.style.width) || 82));
    const fillColor = (battEl && battEl.style.background) || p.statusFg;
    const pctText = (pctEl && pctEl.textContent) ? pctEl.textContent.trim() : String(Math.round(pct));
    const pctColor = (pctEl && pctEl.style.color) || p.batteryText;

    c.save();
    roundRect(c, bx, by, bw, bh, 4);
    c.fillStyle = p.batteryTrack;
    c.fill();
    c.clip();

    c.fillStyle = fillColor;
    c.fillRect(bx, by, (bw * pct) / 100, bh);

    c.fillStyle = pctColor;
    c.font = `800 9.5px -apple-system, "Plus Jakarta Sans", sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(pctText, bx + bw / 2, by + bh / 2 + 0.5);
    c.restore();

    roundRect(c, bx + bw + 1.5, by + 4.2, 1.8, 4.5, 0.8);
    c.fillStyle = p.batteryCap;
    c.fill();
  }

  function drawHeader(c, p, fRect, sX, sY) {
    const y0 = 54;
    const h = 56;
    c.fillStyle = p.surface;
    c.fillRect(0, y0, FRAME_W, h);
    c.fillStyle = p.divider;
    c.fillRect(0, y0 + h - 1, FRAME_W, 1);

    const avatarEl = document.getElementById("headerAvatar");
    const nameEl = document.getElementById("headerContactName");
    const subEl = document.getElementById("headerContactSub");

    drawCircleAvatar(c, avatarEl, 14, y0 + 8, 38, p.tint, p.muted);

    const hasSub = subEl && subEl.textContent.trim().length > 0;
    c.fillStyle = p.text;
    c.font = `700 17.5px ${FONT_STACK}`;
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText((nameEl ? nameEl.textContent : "Maya").trim(), 62, hasSub ? y0 + 21 : y0 + 27);

    if (hasSub) {
      drawRichText(c, subEl, fRect, sX, sY, p.muted);
    }

    roundRect(c, 265, y0 + 9, 89, 36, 18);
    c.fillStyle = p.tint;
    c.fill();

    c.fillStyle = p.callDivider;
    c.fillRect(309, y0 + 18, 1, 18);

    c.save();
    c.translate(279, y0 + 18);
    c.scale(0.75, 0.75);
    c.fillStyle = p.icon;
    const phonePath = new Path2D(
      "M6.42 3.35a2.1 2.1 0 0 1 2.47.62l1.73 2.16a2.1 2.1 0 0 1-.16 2.79l-1.1 1.1a.65.65 0 0 0-.14.74 12.1 12.1 0 0 0 4.02 4.02.65.65 0 0 0 .74-.14l1.1-1.1a2.1 2.1 0 0 1 2.79-.16l2.16 1.73a2.1 2.1 0 0 1 .62 2.47l-.64 1.6a2.4 2.4 0 0 1-2.55 1.48C10.02 19.72 4.28 13.98 3.34 6.54a2.4 2.4 0 0 1 1.48-2.55l1.6-.64Z"
    );
    c.fill(phonePath);
    c.restore();

    c.save();
    c.translate(321, y0 + 17);
    c.scale(0.82, 0.82);
    c.fillStyle = p.icon;
    roundRect(c, 2.2, 6.2, 13.2, 11.6, 3.1);
    c.fill();
    const camTri = new Path2D(
      "M16.6 10.22l3.68-2.34a1.05 1.05 0 0 1 1.62.89v6.46a1.05 1.05 0 0 1-1.62.89l-3.68-2.34a1.05 1.05 0 0 1 0-1.76Z"
    );
    c.fill(camTri);
    c.restore();

    c.strokeStyle = p.iconSoft;
    c.lineWidth = 2.3;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(368, y0 + 21);
    c.lineTo(374, y0 + 27);
    c.lineTo(368, y0 + 33);
    c.stroke();
  }

  function drawBottomBar(c, p) {
    const compY = FRAME_H - 73;
    c.fillStyle = p.surface;
    c.fillRect(0, compY, FRAME_W, 73);
    c.fillStyle = p.divider;
    c.fillRect(0, compY, FRAME_W, 1);

    c.fillStyle = p.tint;
    c.beginPath();
    c.arc(29, compY + 26, 19, 0, Math.PI * 2);
    c.fill();

    c.save();
    c.translate(19, compY + 16);
    c.scale(0.83, 0.83);
    c.fillStyle = p.icon;
    const camPath = new Path2D(
      "M8.6 4.2a2 2 0 0 1 1.6-.8h3.6a2 2 0 0 1 1.6.8l.95 1.3h2.15A3.5 3.5 0 0 1 22 9v8.5A3.5 3.5 0 0 1 18.5 21h-13A3.5 3.5 0 0 1 2 17.5V9a3.5 3.5 0 0 1 3.5-3.5h2.15l.95-1.3ZM12 17.2a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4Zm0-2.3a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8Z"
    );
    c.fill(camPath);
    c.restore();

    roundRect(c, 56, compY + 7, 210, 38, 19);
    c.fillStyle = p.tint;
    c.fill();

    c.fillStyle = p.muted;
    c.font = `500 15px ${FONT_STACK}`;
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText("Send a chat", 70, compY + 26.5);

    c.save();
    c.translate(240, compY + 17.5);
    c.scale(0.7, 0.7);
    c.fillStyle = p.iconSoft;
    roundRect(c, 8.5, 2.5, 7, 11.5, 3.5);
    c.fill();
    const micBase = new Path2D(
      "M5.8 11a1 1 0 1 0-2 0 8.2 8.2 0 0 0 7.2 8.14V21H8.8a1 1 0 1 0 0 2h6.4a1 1 0 1 0 0-2H13v-1.86A8.2 8.2 0 0 0 20.2 11a1 1 0 1 0-2 0 6.2 6.2 0 0 1-12.4 0Z"
    );
    c.fill(micBase);
    c.restore();

    c.strokeStyle = p.icon;
    c.lineWidth = 1.9;
    c.beginPath();
    c.arc(286, compY + 26, 9.5, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = p.icon;
    c.beginPath();
    c.arc(283, compY + 23.5, 1.1, 0, Math.PI * 2);
    c.arc(289, compY + 23.5, 1.1, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(286, compY + 26.2, 4.2, 0.2, Math.PI - 0.2);
    c.stroke();

    c.strokeStyle = p.icon;
    c.lineWidth = 1.8;
    roundRect(c, 310, compY + 17, 13.5, 13.5, 3);
    c.stroke();
    c.beginPath();
    c.moveTo(323.5, compY + 20.5);
    c.lineTo(325, compY + 20.5);
    c.arcTo(328, compY + 20.5, 328, compY + 23.5, 3);
    c.lineTo(328, compY + 30.5);
    c.arcTo(328, compY + 33.5, 325, compY + 33.5, 3);
    c.lineTo(318, compY + 33.5);
    c.arcTo(315, compY + 33.5, 315, compY + 30.5, 3);
    c.stroke();

    c.fillStyle = p.tint;
    c.beginPath();
    c.arc(363, compY + 26, 16, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = p.icon;
    c.lineWidth = 2.2;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(363, compY + 20);
    c.lineTo(363, compY + 32);
    c.moveTo(357, compY + 26);
    c.lineTo(369, compY + 26);
    c.stroke();

    roundRect(c, (FRAME_W - 134) / 2, FRAME_H - 13, 134, 5, 2.5);
    c.fillStyle = p.statusFg;
    c.fill();
  }

  function drawChatFeed(c, p, fRect, sX, sY) {
    const feed = document.getElementById("chatFeed");
    if (!feed) return;
    const feedR = feed.getBoundingClientRect();
    const fy = (feedR.top - fRect.top) * sY;
    const fh = feedR.height * sY;

    c.save();
    c.beginPath();
    c.rect(0, fy, FRAME_W, fh);
    c.clip();

    const rel = (el) => {
      const r = el.getBoundingClientRect();
      return {
        x: (r.left - fRect.left) * sX,
        y: (r.top - fRect.top) * sY,
        w: r.width * sX,
        h: r.height * sY,
      };
    };

    for (const child of feed.children) {
      const cr = rel(child);
      if (cr.y + cr.h < fy - 20 || cr.y > fy + fh + 20) continue;

      if (child.classList.contains("date-divider") || child.classList.contains("sys-event")) {
        c.fillStyle = p.muted;
        c.font = `700 11px ${FONT_STACK}`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(child.textContent.trim().toUpperCase(), FRAME_W / 2, cr.y + cr.h / 2);
        continue;
      }

      if (!child.classList.contains("msg-group")) continue;
      const isMe = child.classList.contains("me");
      const accent = isMe ? p.red : p.blue;

      const senderEl = child.querySelector(".msg-sender");
      if (senderEl) {
        const sr = rel(senderEl);
        c.fillStyle = accent;
        c.font = `800 11px ${FONT_STACK}`;
        c.textAlign = "left";
        c.textBaseline = "middle";
        c.fillText(senderEl.textContent.trim().toUpperCase(), sr.x, sr.y + sr.h / 2);
      }

      const items = child.querySelectorAll(".msg-rail-item");
      for (const itemEl of items) {
        const ir = rel(itemEl);
        if (ir.y + ir.h < fy - 10 || ir.y > fy + fh + 10) continue;

        const isSaved = itemEl.classList.contains("saved");
        if (isSaved) {
          // Flush-left grey saved box against vertical rail
          roundRightRect(c, ir.x, ir.y, ir.w, ir.h, 6);
          c.fillStyle = p.tint;
          c.fill();
          c.fillStyle = accent;
          c.fillRect(ir.x, ir.y, 3.5, ir.h);
        } else {
          roundRect(c, ir.x, ir.y + 1, 2.5, Math.max(4, ir.h - 2), 1);
          c.fillStyle = accent;
          c.fill();
        }

        const qBox = itemEl.querySelector(".reply-quote-box");
        if (qBox) {
          const qr = rel(qBox);
          const qFromMe = qBox.classList.contains("from-me");
          const qAccent = qFromMe ? p.red : p.blue;
          roundRect(c, qr.x, qr.y + 2, 2.5, Math.max(8, qr.h - 4), 1.2);
          c.fillStyle = qAccent;
          c.fill();

          const qSender = qBox.querySelector(".reply-quote-sender");
          if (qSender) {
            const qsr = rel(qSender);
            c.fillStyle = qAccent;
            c.font = `800 10px ${FONT_STACK}`;
            c.textAlign = "left";
            c.textBaseline = "middle";
            c.fillText(qSender.textContent.trim().toUpperCase(), qsr.x, qsr.y + qsr.h / 2);
          }

          const qText = qBox.querySelector(".reply-quote-text");
          if (qText) {
            const qtr = rel(qText);
            c.save();
            c.beginPath();
            c.rect(qtr.x, qtr.y - 2, qtr.w, qtr.h + 4);
            c.clip();
            drawRichText(c, qText, fRect, sX, sY, p.muted);
            c.restore();
          }
        }

        const msgText = itemEl.querySelector(".msg-text");
        if (msgText) {
          drawRichText(c, msgText, fRect, sX, sY, p.text);
        }

        const msgStatus = itemEl.querySelector(".msg-status");
        if (msgStatus) {
          const msr = rel(msgStatus);
          c.fillStyle = p.muted;
          c.font = `700 10px ${FONT_STACK}`;
          c.textAlign = "left";
          c.textBaseline = "middle";
          c.fillText(msgStatus.textContent.trim().toUpperCase(), msr.x, msr.y + msr.h / 2);
        }

        const snapCard = itemEl.querySelector(".snap-card");
        if (snapCard) {
          const scr = rel(snapCard);
          const isVideo = snapCard.classList.contains("video");
          const isOpened = snapCard.classList.contains("opened");
          const snapColor = isVideo ? p.purple : p.red;

          roundRect(c, scr.x, scr.y, scr.w, scr.h, 10);
          c.fillStyle = p.cardBg;
          c.fill();
          c.strokeStyle = p.cardBorder;
          c.lineWidth = 1;
          c.stroke();

          drawSnapIcon(c, scr.x + 11, scr.y + (scr.h - 16) / 2, isMe, isOpened, snapColor);

          const titleEl = snapCard.querySelector(".snap-card-title");
          const subEl = snapCard.querySelector(".snap-card-sub");
          if (titleEl) {
            const tr = rel(titleEl);
            c.fillStyle = isOpened ? p.muted : snapColor;
            c.font = `${isOpened ? "600" : "700"} 13.5px ${FONT_STACK}`;
            c.textAlign = "left";
            c.textBaseline = "middle";
            c.fillText(titleEl.textContent.trim(), tr.x, tr.y + tr.h / 2);
          }
          if (subEl) {
            const sbr = rel(subEl);
            c.fillStyle = p.muted;
            c.font = `500 11px ${FONT_STACK}`;
            c.textAlign = "left";
            c.textBaseline = "middle";
            c.fillText(subEl.textContent.trim(), sbr.x, sbr.y + sbr.h / 2);
          }
        }

        const mediaCard = itemEl.querySelector(".chat-media-card");
        if (mediaCard) {
          const mcr = rel(mediaCard);
          c.save();
          roundRect(c, mcr.x, mcr.y, mcr.w, mcr.h, 14);
          c.fillStyle = "#14161b";
          c.fill();
          c.clip();

          const thumb = mediaCard.querySelector(".chat-media-thumb");
          if (thumb) {
            drawMediaFit(c, thumb, mcr.x, mcr.y, mcr.w, mcr.h, "cover");
          }

          const playEl = mediaCard.querySelector(".chat-media-play");
          if (playEl) {
            const cx = mcr.x + mcr.w / 2;
            const cy = mcr.y + mcr.h / 2;
            c.fillStyle = "rgba(0,0,0,0.52)";
            c.beginPath();
            c.arc(cx, cy, 21, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = "rgba(255,255,255,0.35)";
            c.lineWidth = 1.5;
            c.stroke();

            c.fillStyle = "#fff";
            c.beginPath();
            c.moveTo(cx - 5, cy - 8);
            c.lineTo(cx + 9, cy);
            c.lineTo(cx - 5, cy + 8);
            c.closePath();
            c.fill();
          }

          const durEl = mediaCard.querySelector(".chat-media-duration");
          if (durEl) {
            const dr = rel(durEl);
            roundRect(c, dr.x, dr.y, dr.w, dr.h, 9);
            c.fillStyle = "rgba(0,0,0,0.58)";
            c.fill();
            c.fillStyle = "#fff";
            c.font = `700 10.5px ${FONT_STACK}`;
            c.textAlign = "center";
            c.textBaseline = "middle";
            c.fillText(durEl.textContent.trim(), dr.x + dr.w / 2, dr.y + dr.h / 2);
          }

          const capEl = mediaCard.querySelector(".chat-media-caption");
          if (capEl) {
            const capR = rel(capEl);
            c.fillStyle = "rgba(0,0,0,0.64)";
            c.fillRect(mcr.x, capR.y, mcr.w, capR.h);
            drawRichText(c, capEl, fRect, sX, sY, "#ffffff");
          }

          c.restore();

          roundRect(c, mcr.x, mcr.y, mcr.w, mcr.h, 14);
          c.strokeStyle = p.cardBorder;
          c.lineWidth = 1;
          c.stroke();
        }

        const pills = itemEl.querySelectorAll(".reaction-pill");
        for (const pill of pills) {
          const pr = rel(pill);
          roundRect(c, pr.x, pr.y, pr.w, pr.h, pr.h / 2);
          c.fillStyle = p.reactionBg;
          c.fill();
          c.strokeStyle = p.reactionBorder;
          c.lineWidth = 1;
          c.stroke();
          drawRichText(c, pill, fRect, sX, sY, p.text);
        }
      }
    }
    c.restore();
  }

  function drawTypingBar(c, p, fRect, sX, sY) {
    const bar = document.getElementById("typingBar");
    if (!bar || !bar.classList.contains("active")) return;
    const br = bar.getBoundingClientRect();
    const y = (br.top - fRect.top) * sY;
    const h = br.height * sY;

    c.fillStyle = p.surface;
    c.fillRect(0, y, FRAME_W, h);

    const avEl = document.getElementById("typingAvatar");
    drawCircleAvatar(c, avEl, 14, y + (h - 24) / 2, 24, p.tint, p.muted);
    c.strokeStyle = p.blue;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(26, y + h / 2, 12, 0, Math.PI * 2);
    c.stroke();

    const lbl = document.getElementById("typingLabel");
    c.fillStyle = p.blue;
    c.font = `700 12px ${FONT_STACK}`;
    c.textAlign = "left";
    c.textBaseline = "middle";
    const text = lbl ? lbl.textContent.trim() : "typing";
    c.fillText(text, 46, y + h / 2);

    const tw = c.measureText(text).width;
    const phase = (performance.now() / 300) % 3;
    for (let i = 0; i < 3; i++) {
      const active = Math.abs(phase - i) < 0.7;
      c.fillStyle = active ? p.blue : "rgba(15,173,255,0.35)";
      c.beginPath();
      c.arc(46 + tw + 10 + i * 8, y + h / 2 + (active ? -1.5 : 0), 2.5, 0, Math.PI * 2);
      c.fill();
    }
  }

  function drawSnapViewer(c, fRect, sX, sY) {
    const viewer = document.getElementById("snapViewer");
    const vid = document.getElementById("viewerVideo");
    const img = document.getElementById("viewerImage");
    const isMediaMode = viewer.classList.contains("media-mode");
    const isMediaPhoto = viewer.classList.contains("media-photo");
    const isOwnSnap = viewer.classList.contains("own-snap");
    const hideTimer = viewer.classList.contains("hide-timer") || isMediaMode;
    const fit = isMediaMode ? "contain" : "cover";

    c.fillStyle = "#000000";
    c.fillRect(0, 0, FRAME_W, FRAME_H);

    if (vid && vid.style.display !== "none" && vid.readyState >= 1 && vid.videoWidth > 0) {
      drawMediaFit(c, vid, 0, 0, FRAME_W, FRAME_H, fit);
    } else if (img && img.style.display !== "none" && img.complete && img.naturalWidth > 0) {
      drawMediaFit(c, img, 0, 0, FRAME_W, FRAME_H, fit);
    }

    const topGrad = c.createLinearGradient(0, 0, 0, 145);
    topGrad.addColorStop(0, "rgba(0,0,0,0.62)");
    topGrad.addColorStop(0.65, "rgba(0,0,0,0.22)");
    topGrad.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = topGrad;
    c.fillRect(0, 0, FRAME_W, 145);

    if (!(isMediaMode && isMediaPhoto)) {
      roundRect(c, 14, 54, FRAME_W - 28, 2.5, 1.25);
      c.fillStyle = "rgba(255,255,255,0.35)";
      c.fill();

      const progEl = document.getElementById("viewerProgress");
      const pct = Math.max(0, Math.min(100, parseFloat(progEl && progEl.style.width) || 0));
      if (pct > 0) {
        roundRect(c, 14, 54, ((FRAME_W - 28) * pct) / 100, 2.5, 1.25);
        c.fillStyle = "#ffffff";
        c.fill();
      }
    }

    const avEl = document.getElementById("viewerAvatar");
    const nameEl = document.getElementById("viewerName");
    const timeEl = document.getElementById("viewerTime");
    drawCircleAvatar(c, avEl, 14, 67, 34, "rgba(255,255,255,0.2)", "#ffffff");

    const nameText = (nameEl ? nameEl.textContent : "Maya").trim();
    c.fillStyle = "#ffffff";
    c.font = `700 15px ${FONT_STACK}`;
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText(nameText, 57, 84);
    const nw = c.measureText(nameText).width;

    c.fillStyle = "rgba(255,255,255,0.85)";
    c.font = `500 12px ${FONT_STACK}`;
    c.fillText((timeEl ? timeEl.textContent : "").trim(), 57 + nw + 8, 84.5);

    // Circular countdown ring ONLY on timed photo snaps (no extra X in Direct Media)
    if (!hideTimer) {
      const timerEl = document.getElementById("viewerTimer");
      c.fillStyle = "rgba(0,0,0,0.25)";
      c.beginPath();
      c.arc(330, 84, 14, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.92)";
      c.lineWidth = 2;
      c.stroke();

      c.fillStyle = "#ffffff";
      c.font = `700 12px ${FONT_STACK}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText((timerEl ? timerEl.textContent : "5").trim(), 330, 84.5);
    }

    // 3 vertical dots menu
    c.fillStyle = "rgba(255,255,255,0.95)";
    [77.5, 84, 90.5].forEach((dy) => {
      c.beginPath();
      c.arc(366, dy, 1.8, 0, Math.PI * 2);
      c.fill();
    });

    // Caption bar (respects custom Y% position & slim padding via DOM rect)
    const capEl = document.getElementById("viewerCaption");
    if (capEl && capEl.classList.contains("has-text")) {
      const cr = capEl.getBoundingClientRect();
      const cy = (cr.top - fRect.top) * sY;
      const ch = cr.height * sY;
      c.fillStyle = "rgba(0,0,0,0.64)";
      c.fillRect(0, cy, FRAME_W, ch);
      drawRichText(c, capEl, fRect, sX, sY, "#ffffff");
    }

    // Bottom overlay (hide Send a chat row on own sent snaps)
    const botGrad = c.createLinearGradient(0, FRAME_H - 110, 0, FRAME_H);
    botGrad.addColorStop(0, "rgba(0,0,0,0)");
    botGrad.addColorStop(1, "rgba(0,0,0,0.55)");
    c.fillStyle = botGrad;
    c.fillRect(0, FRAME_H - 110, FRAME_W, 110);

    if (!isOwnSnap) {
      const pillW = isMediaMode ? 269 : 317;
      roundRect(c, 14, FRAME_H - 69, pillW, 40, 20);
      c.fillStyle = "rgba(255,255,255,0.22)";
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.2)";
      c.lineWidth = 1;
      c.stroke();

      c.fillStyle = "rgba(255,255,255,0.92)";
      c.font = `600 14.5px ${FONT_STACK}`;
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillText("Send a chat", 30, FRAME_H - 49);

      // Bookmark / Save icon in Direct Chat Media mode
      if (isMediaMode) {
        c.fillStyle = "rgba(255,255,255,0.22)";
        c.beginPath();
        c.arc(311, FRAME_H - 49, 20, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = "rgba(255,255,255,0.2)";
        c.lineWidth = 1;
        c.stroke();

        c.save();
        c.translate(302.5, FRAME_H - 57.5);
        c.scale(0.71, 0.71);
        c.strokeStyle = "#ffffff";
        c.lineWidth = 2.4;
        c.lineJoin = "round";
        c.lineCap = "round";
        const bmPath = new Path2D("M6 4.5A2.5 2.5 0 0 1 8.5 2h7A2.5 2.5 0 0 1 18 4.5V21l-6-3.8L6 21V4.5Z");
        c.stroke(bmPath);
        c.restore();
      }

      // Forward / Send circle
      c.fillStyle = "rgba(255,255,255,0.22)";
      c.beginPath();
      c.arc(359, FRAME_H - 49, 20, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.2)";
      c.lineWidth = 1;
      c.stroke();

      c.save();
      c.translate(350, FRAME_H - 58);
      c.scale(0.75, 0.75);
      c.fillStyle = "#ffffff";
      const sendPath = new Path2D(
        "M21.4 3.6a1.1 1.1 0 0 0-1.15-.24L3.3 9.9a1.1 1.1 0 0 0 .06 2.07l6.45 2.15 2.15 6.45a1.1 1.1 0 0 0 2.07.06l6.54-16.95a1.1 1.1 0 0 0-.17-1.08Z"
      );
      c.fill(sendPath);
      c.restore();
    }

    roundRect(c, (FRAME_W - 134) / 2, FRAME_H - 17, 134, 5, 2.5);
    c.fillStyle = "rgba(255,255,255,0.9)";
    c.fill();
  }

  function renderFrame() {
    const phoneFrame = document.getElementById("phoneFrame");
    if (!phoneFrame || !ctx) return;
    const fRect = phoneFrame.getBoundingClientRect();
    if (fRect.width <= 0 || fRect.height <= 0) return;

    const sX = FRAME_W / fRect.width;
    const sY = FRAME_H / fRect.height;
    const scaleX = activePreset.width / FRAME_W;
    const scaleY = activePreset.height / FRAME_H;
    const isDark = phoneFrame.classList.contains("dark-mode");
    const hideIsland = phoneFrame.classList.contains("hide-island");
    const viewer = document.getElementById("snapViewer");
    const p = getPalette(isDark);

    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (viewer && viewer.classList.contains("active")) {
      drawSnapViewer(ctx, fRect, sX, sY);
    } else {
      ctx.fillStyle = p.surface;
      ctx.fillRect(0, 0, FRAME_W, FRAME_H);
      drawChatFeed(ctx, p, fRect, sX, sY);
      drawTypingBar(ctx, p, fRect, sX, sY);
      drawHeader(ctx, p, fRect, sX, sY);
      drawStatusBar(ctx, p);
      drawBottomBar(ctx, p);
    }

    if (!hideIsland) {
      roundRect(ctx, (FRAME_W - 120) / 2, 11, 120, 34, 17);
      ctx.fillStyle = "#000000";
      ctx.fill();
    }

    ctx.restore();
  }

  function setupViewerAudioTrack() {
    try {
      const vid = document.getElementById("viewerVideo");
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!vid || !AudioCtx) return null;
      if (!audioCtx) {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      if (!mediaAudioSource) {
        mediaAudioSource = audioCtx.createMediaElementSource(vid);
        mediaAudioSource.connect(audioCtx.destination);
      }
      if (!audioDest) {
        audioDest = audioCtx.createMediaStreamDestination();
        mediaAudioSource.connect(audioDest);
      }
      const track = audioDest.stream.getAudioTracks()[0];
      return track && track.readyState === "live" ? track : null;
    } catch (err) {
      console.warn("Audio routing fallback (video-only):", err);
      return null;
    }
  }

  function triggerDownload(url, ext) {
    const filename = `spoofchat-${Date.now()}.${ext}`;
    const bar = document.getElementById("downloadBar");
    const link = document.getElementById("downloadLink");
    const label = document.getElementById("downloadLabel");
    if (bar && link) {
      link.href = url;
      link.download = filename;
      if (label) {
        label.textContent = `${activePreset.width}×${activePreset.height} ready (.${ext})`;
      }
      bar.classList.add("active");
    }

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function cleanupCanvasStream() {
    if (canvasStream) {
      canvasStream.getVideoTracks().forEach((t) => {
        try {
          t.stop();
        } catch (_) {}
      });
      canvasStream = null;
    }
  }

  function stop() {
    if (!isRecording) return;
    isRecording = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch (_) {
        cleanupCanvasStream();
      }
    } else {
      cleanupCanvasStream();
    }
    const pill = document.getElementById("capturePill");
    if (pill) pill.classList.remove("active");
  }

  async function start(options, onFinish, showToast) {
    if (isRecording) return;
    if (!window.MediaRecorder) {
      if (showToast) showToast("This browser does not support MediaRecorder.");
      return;
    }

    const qualityKey = (options && options.quality) || "retina3x";
    activePreset = QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.retina3x;
    lineCache = new WeakMap();

    if (!canvasEl) {
      canvasEl = document.createElement("canvas");
    }
    if (canvasEl.width !== activePreset.width || canvasEl.height !== activePreset.height) {
      canvasEl.width = activePreset.width;
      canvasEl.height = activePreset.height;
    }
    ctx = canvasEl.getContext("2d", { alpha: false });

    if (typeof canvasEl.captureStream !== "function") {
      if (showToast) showToast("Canvas video capture is unsupported on this browser.");
      return;
    }

    renderFrame();

    cleanupCanvasStream();
    canvasStream = canvasEl.captureStream(activePreset.fps);
    const tracks = [...canvasStream.getVideoTracks()];
    const audioTrack = setupViewerAudioTrack();
    if (audioTrack) {
      tracks.push(audioTrack);
    }
    const combinedStream = new MediaStream(tracks);

    const mimeType = pickMimeType();
    chunks = [];

    try {
      recorder = mimeType
        ? new MediaRecorder(combinedStream, {
            mimeType,
            videoBitsPerSecond: activePreset.bitrate,
          })
        : new MediaRecorder(combinedStream, {
            videoBitsPerSecond: activePreset.bitrate,
          });
    } catch (_) {
      recorder = new MediaRecorder(combinedStream);
    }

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = () => {
      const finalType = (recorder && recorder.mimeType) || mimeType || "video/webm";
      const ext = finalType.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(chunks, { type: finalType });
      cleanupCanvasStream();
      recorder = null;

      if (blob.size > 0) {
        if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
        lastBlobUrl = URL.createObjectURL(blob);
        triggerDownload(lastBlobUrl, ext);
        if (showToast) {
          const mb = (blob.size / (1024 * 1024)).toFixed(1);
          showToast(`Saved ${activePreset.width}×${activePreset.height} (${mb} MB .${ext})`);
        }
      } else if (showToast) {
        showToast("Recording was empty — try recording for at least 1 second.");
      }
      if (typeof onFinish === "function") onFinish();
    };

    isRecording = true;
    recorder.start(250);
    startMs = Date.now();

    const pill = document.getElementById("capturePill");
    const timerEl = document.getElementById("captureTimer");
    if (timerEl) timerEl.textContent = "0:00";
    if (pill) pill.classList.add("active");

    timerInterval = setInterval(() => {
      if (timerEl) timerEl.textContent = fmtTime((Date.now() - startMs) / 1000);
    }, 400);

    const loop = () => {
      if (!isRecording) return;
      renderFrame();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  window.SpoofChatRecorder = {
    start,
    stop,
    isActive: () => isRecording,
  };
})();
