// Firefox PDF Reader: the settings of the reader's copy of pdf.js's viewer.
// pdf.js sends "webviewerloaded" just before its viewer starts; the settings
// made here are the ones it starts with.
//
// Some of them are the reader's own and can be changed while reading, from
// the small round button at the bottom right of the window (it shows when the
// mouse moves) or with the key "," (comma):
//   - Colours: Dark (black pages, white text), Dim (dark grey pages, light
//     grey text) or Original (the PDF's own colours, as in other PDF apps).
//     Pictures keep their own colours in all three.
//   - Open PDFs full screen.
//   - Smooth scrolling (off: the mouse wheel and the arrow and page keys move
//     the pages straight away).
//   - Pages drawn ahead: how many pages beyond the screen are drawn before
//     they scroll into view (pdf.js alone draws one).
//   - Speed stats: a small box with the frame rate, page drawing times, the
//     pages drawn ahead and the graphics card.
// They are kept in this viewer's local storage, so every PDF opened in the
// reader uses them.

const SETTINGS_KEY = "firefoxPdfReader.settings";
const DEFAULTS = { colours: "dark", fullScreen: false, smoothScrolling: true, preRender: "more", stats: false };
const COLOURS = {
  // [page, text]: the page colours the reader's change in build/pdf.mjs
  // (readerColor) applies to text, lines and fills only
  dark: ["#000000", "#ffffff"],
  dim: ["#1e1e1e", "#e2e2e2"],
  original: null,
};
// Pages drawn beyond the screen, in the direction of scrolling and behind it
// (pdf.js's own: one ahead). Each drawn page takes some memory (about 10 MB
// for a page the width of a 1440-pixel screen, four times that on a
// high-resolution screen), so "most" is for computers with memory to spare.
const PRE_RENDER = {
  standard: null,
  more: { ahead: 4, behind: 2 },
  most: { ahead: 10, behind: 4 },
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    const settings = { ...DEFAULTS, ...saved };
    if (!(settings.colours in COLOURS)) {
      settings.colours = DEFAULTS.colours;
    }
    if (!(settings.preRender in PRE_RENDER)) {
      settings.preRender = DEFAULTS.preRender;
    }
    return settings;
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Nowhere to keep them: they last until this PDF is closed
  }
}

const settings = loadSettings();
// Read by the reader's change in viewer.mjs (forceRendering, getHighestPriority)
globalThis.readerPreRender = PRE_RENDER[settings.preRender];

document.addEventListener(
  "webviewerloaded",
  () => {
    const options = window.PDFViewerApplicationOptions;
    const colours = COLOURS[settings.colours];
    for (const [name, value] of Object.entries({
      // These settings, not ones the viewer may have saved in the browser
      disablePreferences: true,
      // Dark or dim pages with light text, pictures in their own colours: the
      // viewer asks for these page colours, and the reader's change in
      // build/pdf.mjs (readerColor) applies them to text, lines and fills
      // only. Original: no page colours, the PDF as it is.
      forcePageColors: !!colours,
      pageColorsBackground: colours ? colours[0] : "Canvas",
      pageColorsForeground: colours ? colours[1] : "CanvasText",
      // A dark viewer around the pages
      viewerCssTheme: 2,
      // Page width, one long vertical scroll, no spreads, sidebar closed
      defaultZoomValue: "page-width",
      scrollModeOnLoad: 0,
      spreadModeOnLoad: 0,
      sidebarViewOnLoad: 0,
      // A web link opens in a new window (Firefox's browser.link.open_newwindow)
      externalLinkTarget: 2,
      // Draw on the graphics card
      enableHWA: true,
      // Pages with page colours are drawn by the viewer itself, so its
      // separate drawing worker would only sit idle
      rendererSrc: "",
      // No sample PDF when no PDF is given
      defaultUrl: "",
    })) {
      options.set(name, value);
    }
  },
  { once: true }
);

// ---- Full screen
// The reader's profile lets its pages go full screen without a click
// (full-screen-api.allow-trusted-requests-only in user.js); should Firefox
// refuse anyway, the first click or key press in the window does it.
function goFullScreen() {
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) {
    return;
  }
  document.documentElement.requestFullscreen().catch(() => {
    const retry = () => {
      if (settings.fullScreen && !document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", retry, { once: true, capture: true });
    window.addEventListener("keydown", retry, { once: true, capture: true });
  });
}

// ---- Smooth scrolling off
// Firefox's smooth scrolling is a setting of the whole profile (user.js); a
// page can't turn it off. So with smooth scrolling off, the viewer moves the
// pages itself, straight away, for the mouse wheel and the scrolling keys.
const LINE = 19; // pixels in one "line" of a mouse wheel's step
function scrollerReady(container) {
  container.addEventListener(
    "wheel",
    event => {
      if (settings.smoothScrolling || event.ctrlKey || event.metaKey || event.defaultPrevented) {
        return;
      }
      const unit = event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? container.clientHeight : 1;
      event.preventDefault();
      container.scrollBy({ left: event.deltaX * unit, top: event.deltaY * unit, behavior: "instant" });
    },
    { passive: false }
  );
  window.addEventListener("keydown", event => {
    if (settings.smoothScrolling || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) {
      return;
    }
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
        (target.tagName === "BUTTON" && event.key === " "))) {
      return;
    }
    const page = container.clientHeight * 0.9;
    const step = {
      ArrowDown: LINE * 3,
      ArrowUp: -LINE * 3,
      PageDown: page,
      PageUp: -page,
      " ": event.shiftKey ? -page : page,
    }[event.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    container.scrollBy({ top: step, behavior: "instant" });
  }, true);
}

// ---- The settings panel
const PANEL = `
<h2>Reader settings</h2>
<fieldset>
  <legend>Colours</legend>
  <label><input type="radio" name="colours" value="dark">
    <span>Dark<small>Black pages, white text</small></span></label>
  <label><input type="radio" name="colours" value="dim">
    <span>Dim<small>Dark grey pages, light grey text</small></span></label>
  <label><input type="radio" name="colours" value="original">
    <span>Original<small>The PDF's own colours, as in other PDF apps</small></span></label>
</fieldset>
<fieldset>
  <legend>Window</legend>
  <label><input type="checkbox" name="fullScreen"> <span>Open PDFs full screen</span></label>
  <label><input type="checkbox" name="smoothScrolling"> <span>Smooth scrolling</span></label>
</fieldset>
<fieldset>
  <legend>Speed</legend>
  <label><input type="radio" name="preRender" value="standard">
    <span>Draw 1 page ahead<small>Least memory</small></span></label>
  <label><input type="radio" name="preRender" value="more">
    <span>Draw 4 pages ahead, 2 behind</span></label>
  <label><input type="radio" name="preRender" value="most">
    <span>Draw 10 pages ahead, 4 behind<small>Fastest scrolling, most memory</small></span></label>
  <label><input type="checkbox" name="stats"> <span>Show speed stats</span></label>
</fieldset>
<p class="note">Pictures always keep their own colours. Changes apply to every PDF; press , (comma) to open this.</p>
`;

function panelReady() {
  // Its look, reader.css: a file of its own, since the viewer's page allows
  // no styles written into it (its Content-Security-Policy)
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "reader.css";
  document.head.append(style);

  const button = document.createElement("button");
  button.id = "readerSettingsButton";
  button.type = "button";
  button.title = "Reader settings (,)";
  button.setAttribute("aria-label", "Reader settings");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "readerSettingsPanel");
  button.textContent = "⚙";

  const panel = document.createElement("form");
  panel.id = "readerSettingsPanel";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Reader settings");
  panel.innerHTML = PANEL;
  panel.addEventListener("submit", e => e.preventDefault());
  document.body.append(button, panel);

  const sync = () => {
    panel.elements.colours.value = settings.colours;
    panel.elements.fullScreen.checked = settings.fullScreen;
    panel.elements.smoothScrolling.checked = settings.smoothScrolling;
    panel.elements.preRender.value = settings.preRender;
    panel.elements.stats.checked = settings.stats;
  };
  sync();

  const toggle = open => {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) {
      sync();
      panel.querySelector("input:checked, input")?.focus();
    }
  };
  button.addEventListener("click", () => toggle(panel.hidden));

  panel.addEventListener("change", event => {
    const input = event.target;
    if (input.name === "colours") {
      settings.colours = input.value;
      saveSettings(settings);
      // The page colours are given to the viewer as it starts: start it
      // again with the new ones, at the same place (its page, zoom and
      // position, given after the "#" as pdf.js's viewer reads them).
      const here = window.PDFViewerApplication?.pdfViewer?._location?.pdfOpenParams || "";
      // (The window's history entry is cleared, or pdf.js would go back to
      // where it says the PDF was first opened.)
      history.replaceState(null, "", location.href.split("#")[0] + here);
      setTimeout(() => location.reload(), 0);
      return;
    }
    if (input.name === "fullScreen") {
      settings.fullScreen = input.checked;
      saveSettings(settings);
      if (input.checked) {
        goFullScreen();
      } else if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      return;
    }
    if (input.name === "smoothScrolling") {
      settings.smoothScrolling = input.checked;
      saveSettings(settings);
      return;
    }
    if (input.name === "preRender") {
      settings.preRender = input.value;
      saveSettings(settings);
      globalThis.readerPreRender = PRE_RENDER[settings.preRender];
      window.PDFViewerApplication?.pdfViewer?.update();
      return;
    }
    if (input.name === "stats") {
      settings.stats = input.checked;
      saveSettings(settings);
      showStats(settings.stats);
    }
  });

  // Esc or a click outside closes the panel; "," opens and closes it.
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      toggle(false);
      button.focus();
      return;
    }
    const target = event.target;
    const typing = target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && target.type !== "radio" && target.type !== "checkbox");
    if (event.key === "," && !event.ctrlKey && !event.metaKey && !event.altKey && !typing) {
      event.preventDefault();
      event.stopPropagation();
      toggle(panel.hidden);
    }
  }, true);
  window.addEventListener("pointerdown", event => {
    if (!panel.hidden && !panel.contains(event.target) && !button.contains(event.target)) {
      toggle(false);
    }
  }, true);

  // The button shows while the mouse moves, and fades a little after.
  let hideTimer = 0;
  window.addEventListener("mousemove", () => {
    button.classList.add("shown");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => button.classList.remove("shown"), 2500);
  }, { passive: true });

  // Other reader windows may change the settings: take them up here too
  // (colours: from the next PDF opened, or when this one is opened again).
  window.addEventListener("storage", event => {
    if (event.key === SETTINGS_KEY) {
      const fresh = loadSettings();
      settings.fullScreen = fresh.fullScreen;
      settings.smoothScrolling = fresh.smoothScrolling;
      sync();
    }
  });
}

// ---- Speed stats
// A web page can't read how busy the computer's processor or graphics card
// is, so the box shows what the viewer can measure itself: frames drawn per
// second and the slowest frame (smooth scrolling needs about 60 frames a
// second, each under 17 ms), how long pages take to draw, how many pages are
// drawn and ready, and which graphics card Firefox draws with. Firefox's own
// task manager (Shift+Esc; Ctrl+W comes back to the PDF) shows its use of
// the processor and memory.
let stats = null;
function graphicsCard() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) {
      return "no WebGL (drawing on the processor)";
    }
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return String(name);
  } catch {
    return "unknown";
  }
}
function statsReady() {
  const box = document.createElement("div");
  box.id = "readerStats";
  box.setAttribute("aria-live", "off");
  document.body.append(box);
  const state = { box, frames: [], draws: [], started: new Map(), last: null, timer: 0, raf: 0, card: graphicsCard() };
  const listen = bus => {
    bus.on("pagerender", ({ pageNumber }) => state.started.set(pageNumber, performance.now()));
    bus.on("pagerendered", ({ pageNumber, cssTransform, isDetailView, timestamp }) => {
      const t0 = state.started.get(pageNumber);
      state.started.delete(pageNumber);
      if (cssTransform || t0 === undefined) {
        return;
      }
      state.last = { page: pageNumber, ms: timestamp - t0, detail: isDetailView };
      state.draws.push(timestamp - t0);
      if (state.draws.length > 30) {
        state.draws.shift();
      }
    });
  };
  // The viewer may not have started yet: it starts just after this file
  const hook = () => {
    const app = window.PDFViewerApplication;
    app.initializedPromise.then(() => listen(app.eventBus));
  };
  if (window.PDFViewerApplication) {
    hook();
  } else {
    document.addEventListener("webviewerloaded", hook, { once: true });
  }
  return state;
}
function statsFrame(now) {
  const f = stats.frames;
  f.push(now);
  while (f.length && now - f[0] > 1000) {
    f.shift();
  }
  stats.raf = requestAnimationFrame(statsFrame);
}
function statsShow() {
  const f = stats.frames;
  let slowest = 0;
  for (let i = 1; i < f.length; i++) {
    slowest = Math.max(slowest, f[i] - f[i - 1]);
  }
  const pages = window.PDFViewerApplication?.pdfViewer?._pages || [];
  const drawn = pages.filter(p => p.renderingState === 3).length; // 3: finished
  const avg = stats.draws.length ? stats.draws.reduce((a, b) => a + b, 0) / stats.draws.length : null;
  const ahead = PRE_RENDER[settings.preRender];
  const lines = [
    ["Frames", `${f.length} per second, slowest ${Math.round(slowest)} ms`],
    ["Last page drawn", stats.last ? `page ${stats.last.page} in ${Math.round(stats.last.ms)} ms` : "\u2013"],
    ["Average page", avg === null ? "\u2013" : `${Math.round(avg)} ms (last ${stats.draws.length})`],
    ["Pages ready", `${drawn} of ${pages.length}`],
    ["Drawn ahead", ahead ? `${ahead.ahead} ahead, ${ahead.behind} behind` : "1 ahead"],
    ["Graphics", stats.card],
    ["CPU and memory", "Shift+Esc (Ctrl+W to come back)"],
  ];
  stats.box.replaceChildren(...lines.map(([k, v]) => {
    const row = document.createElement("div");
    const key = document.createElement("span");
    key.textContent = k;
    row.append(key, document.createTextNode(v));
    return row;
  }));
}
function showStats(on) {
  if (on) {
    stats ||= statsReady();
    stats.box.hidden = false;
    if (!stats.raf) {
      stats.raf = requestAnimationFrame(statsFrame);
      stats.timer = setInterval(statsShow, 500);
      statsShow();
    }
  } else if (stats) {
    stats.box.hidden = true;
    cancelAnimationFrame(stats.raf);
    clearInterval(stats.timer);
    stats.raf = stats.timer = 0;
    stats.frames.length = 0;
  }
}

function start() {
  panelReady();
  const container = document.getElementById("viewerContainer");
  if (container) {
    scrollerReady(container);
  }
  if (settings.fullScreen) {
    goFullScreen();
  }
  if (settings.stats) {
    showStats(true);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
