// Firefox PDF Reader: the settings of the reader's copy of pdf.js's viewer.
// pdf.js sends "webviewerloaded" just before its viewer starts; the settings
// made here are the ones it starts with.
//
// Three of them are the reader's own and can be changed while reading, from
// the small round button at the bottom right of the window (it shows when the
// mouse moves) or with the key "," (comma):
//   - Colours: Dark (black pages, white text), Dim (dark grey pages, light
//     grey text) or Original (the PDF's own colours, as in other PDF apps).
//     Pictures keep their own colours in all three.
//   - Open PDFs full screen.
//   - Smooth scrolling (off: the mouse wheel and the arrow and page keys move
//     the pages straight away).
// They are kept in this viewer's local storage, so every PDF opened in the
// reader uses them.

const SETTINGS_KEY = "firefoxPdfReader.settings";
const DEFAULTS = { colours: "dark", fullScreen: false, smoothScrolling: true };
const COLOURS = {
  // [page, text]: the page colours the reader's change in build/pdf.mjs
  // (readerColor) applies to text, lines and fills only
  dark: ["#000000", "#ffffff"],
  dim: ["#1e1e1e", "#e2e2e2"],
  original: null,
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    const settings = { ...DEFAULTS, ...saved };
    if (!(settings.colours in COLOURS)) {
      settings.colours = DEFAULTS.colours;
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

function start() {
  panelReady();
  const container = document.getElementById("viewerContainer");
  if (container) {
    scrollerReady(container);
  }
  if (settings.fullScreen) {
    goFullScreen();
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
