(() => {
  globalThis.YTOverlay = globalThis.YTOverlay || {};
  const root = globalThis.YTOverlay;

  function safeGetItem(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSetItem(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  }

  function clampNumber(value, min, max, fallback) {
    if (value === null || value === "") return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
  }

  const SETTING_DEFS = {
    visible: {
      read: () => {
        const primary = safeGetItem("youtubeOverlayVisible");
        if (primary !== null) return primary === "true";
        const legacy = safeGetItem("overlayVisible");
        if (legacy !== null) return legacy === "true";
        safeSetItem("youtubeOverlayVisible", "true");
        return true;
      },
      coerce: (value) => Boolean(value),
      write: (value) => {
        const serialized = String(value);
        safeSetItem("youtubeOverlayVisible", serialized);
        safeSetItem("overlayVisible", serialized);
      },
    },
    opacity: {
      read: () => clampNumber(safeGetItem("chatOverlayOpacity"), 0, 100, 50),
      coerce: (value) => clampNumber(value, 0, 100, 50),
      write: (value) => safeSetItem("chatOverlayOpacity", String(value)),
    },
    blur: {
      read: () => clampNumber(safeGetItem("chatOverlayBlur"), 0, 20, 8),
      coerce: (value) => clampNumber(value, 0, 20, 8),
      write: (value) => safeSetItem("chatOverlayBlur", String(value)),
    },
    seamless: {
      read: () => safeGetItem("chatOverlaySeamlessMode") === "true",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlaySeamlessMode", String(value)),
    },
    autoHideHeader: {
      read: () => safeGetItem("chatOverlayAutoHideHeader") !== "false",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayAutoHideHeader", String(value)),
    },
    hideTicker: {
      read: () => safeGetItem("chatOverlayHideTicker") === "true",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayHideTicker", String(value)),
    },
    hideHeader: {
      read: () => safeGetItem("chatOverlayHideHeader") === "true",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayHideHeader", String(value)),
    },
    hideInput: {
      read: () => safeGetItem("chatOverlayHideInput") !== "false",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayHideInput", String(value)),
    },
    theaterMode: {
      read: () => safeGetItem("chatOverlayTheaterMode") !== "false",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayTheaterMode", String(value)),
    },
    fontSize: {
      read: () => clampNumber(safeGetItem("chatOverlayFontSize"), 11, 20, 13),
      coerce: (value) => clampNumber(value, 11, 20, 13),
      write: (value) => safeSetItem("chatOverlayFontSize", String(value)),
    },
    textShadow: {
      read: () => safeGetItem("chatOverlayTextShadow") === "true",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayTextShadow", String(value)),
    },
    compactMode: {
      read: () => safeGetItem("chatOverlayCompactMode") === "true",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayCompactMode", String(value)),
    },
    clickThrough: {
      read: () => safeGetItem("chatOverlayClickThrough") === "true",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayClickThrough", String(value)),
    },
    hoverOpacity: {
      read: () => safeGetItem("chatOverlayHoverOpacity") === "true",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayHoverOpacity", String(value)),
    },
    authorColors: {
      read: () => safeGetItem("chatOverlayAuthorColors") !== "false",
      coerce: (value) => Boolean(value),
      write: (value) => safeSetItem("chatOverlayAuthorColors", String(value)),
    },
  };

  const state = {};
  for (const [key, def] of Object.entries(SETTING_DEFS)) {
    state[key] = def.read();
  }

  const listeners = new Set();

  function get(key) {
    return state[key];
  }

  function getAll() {
    return { ...state };
  }

  function set(key, value) {
    const def = SETTING_DEFS[key];
    if (!def) return undefined;
    const nextValue = def.coerce(value);
    def.write(nextValue);
    if (Object.is(state[key], nextValue)) {
      return nextValue;
    }
    state[key] = nextValue;
    const snapshot = { ...state };
    for (const listener of Array.from(listeners)) {
      listener(key, nextValue, snapshot);
    }
    return nextValue;
  }

  function subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function parseBound(key) {
    const raw = safeGetItem(key);
    if (raw === null || raw === "") return null;
    const num = Number.parseFloat(raw);
    return Number.isFinite(num) ? num : null;
  }

  function getBounds() {
    const left = parseBound("chatOverlayLeft");
    const top = parseBound("chatOverlayTop");
    const width = parseBound("chatOverlayWidth");
    const height = parseBound("chatOverlayHeight");
    if (left === null || top === null || width === null || height === null) {
      return null;
    }
    return { left, top, width, height };
  }

  function setBounds(bounds, options = {}) {
    if (!bounds || typeof bounds !== "object") return false;
    const rawLeft = Number(bounds.left);
    const rawTop = Number(bounds.top);
    const rawWidth = Number(bounds.width);
    const rawHeight = Number(bounds.height);
    if (
      !Number.isFinite(rawLeft) ||
      !Number.isFinite(rawTop) ||
      !Number.isFinite(rawWidth) ||
      !Number.isFinite(rawHeight)
    ) {
      return false;
    }

    const entries = [
      ["chatOverlayLeft", Math.max(0, Math.min(100, rawLeft))],
      ["chatOverlayTop", Math.max(0, Math.min(100, rawTop))],
      ["chatOverlayWidth", Math.max(1, Math.min(100, rawWidth))],
      ["chatOverlayHeight", Math.max(1, Math.min(100, rawHeight))],
    ];
    for (const [storageKey, num] of entries) {
      safeSetItem(storageKey, num.toFixed(2));
    }
    if (options.notify !== false) {
      const nextBounds = getBounds();
      const snapshot = { ...state };
      for (const listener of Array.from(listeners)) {
        listener("bounds", nextBounds, snapshot);
      }
    }
    return true;
  }

  root.store = {
    get,
    getAll,
    set,
    subscribe,
    getBounds,
    setBounds,
  };
})();
