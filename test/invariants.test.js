const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const srcJsDir = path.join(__dirname, "..", "src", "js");
const TRIALS = 200;

function createRng(seed = 0x5eed1234) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function randBetween(rng, min, max) {
  return min + rng() * (max - min);
}

function createFakeLocalStorage() {
  const data = new Map();
  return {
    getItem(k) {
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      data.set(k, String(v));
    },
    removeItem(k) {
      data.delete(k);
    },
    clear() {
      data.clear();
    },
  };
}

function createFakeStyle() {
  const props = new Map();
  return {
    setProperty(k, v) {
      props.set(k, String(v));
    },
    getPropertyValue(k) {
      return props.get(k) ?? "";
    },
    removeProperty(k) {
      props.delete(k);
      if (k === "display") this.display = "";
    },
    width: "",
    height: "",
    maxWidth: "",
    borderStyle: "",
    borderWidth: "",
    outline: "",
    display: "",
    position: "",
    zIndex: "",
    backgroundColor: "",
    pointerEvents: "",
    left: "",
    top: "",
    right: "",
    bottom: "",
    transform: "",
    backdropFilter: "",
    webkitBackdropFilter: "",
  };
}

function createFakeClassList() {
  const set = new Set();
  return {
    add(...names) {
      for (const n of names) set.add(n);
    },
    remove(...names) {
      for (const n of names) set.delete(n);
    },
    contains(name) {
      return set.has(name);
    },
    toggle(name, force) {
      const next = force === undefined ? !set.has(name) : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      return next;
    },
  };
}

function createFakeNode(tagName = "div") {
  const attrs = new Map();
  const listeners = new Map();
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id: "",
    className: "",
    textContent: "",
    title: "",
    children: [],
    childNodes: [],
    parentNode: null,
    parentElement: null,
    offsetParent: null,
    offsetLeft: 0,
    offsetTop: 0,
    offsetWidth: 0,
    offsetHeight: 0,
    clientWidth: 0,
    clientHeight: 0,
    style: createFakeStyle(),
    classList: createFakeClassList(),
    get isConnected() {
      return Boolean(this._connected);
    },
    set isConnected(v) {
      this._connected = Boolean(v);
    },
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    },
    get firstChild() {
      return this.childNodes[0] || null;
    },
    get childElementCount() {
      return this.children.length;
    },
    setAttribute(k, v) {
      const val = String(v);
      attrs.set(k, val);
      if (k === "id") this.id = val;
      if (k === "class") this.className = val;
      if (k === "src") this.src = val;
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    toggleAttribute(k, force) {
      const next = force === undefined ? !attrs.has(k) : Boolean(force);
      if (next) attrs.set(k, "");
      else attrs.delete(k);
      return next;
    },
    appendChild(child) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      propagateConnected(child, this._connected);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      child.parentElement = this;
      const idx = ref ? this.childNodes.indexOf(ref) : -1;
      if (idx >= 0) {
        this.childNodes.splice(idx, 0, child);
      } else {
        this.childNodes.push(child);
      }
      if (child.nodeType === 1) {
        this.children = this.childNodes.filter((n) => n.nodeType === 1);
      }
      propagateConnected(child, this._connected);
      return child;
    },
    replaceChildren(...nodes) {
      for (const c of this.childNodes) {
        c.parentNode = null;
        c.parentElement = null;
        propagateConnected(c, false);
      }
      this.childNodes = [];
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    },
    remove() {
      if (!this.parentNode) return;
      const p = this.parentNode;
      p.childNodes = p.childNodes.filter((n) => n !== this);
      p.children = p.children.filter((n) => n !== this);
      this.parentNode = null;
      this.parentElement = null;
      propagateConnected(this, false);
    },
    contains(other) {
      if (other === this) return true;
      for (const c of this.childNodes) {
        if (c === other || c.contains?.(other)) return true;
      }
      return false;
    },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, once: Boolean(opts?.once), opts });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      listeners.set(
        type,
        list.filter((entry) => entry.fn !== fn),
      );
    },
    listenerCount(type) {
      return (listeners.get(type) || []).length;
    },
    dispatchEvent(evt) {
      const list = [...(listeners.get(evt.type) || [])];
      for (const entry of list) {
        if (entry.once) this.removeEventListener(evt.type, entry.fn);
        entry.fn.call(this, evt);
      }
    },
    setPointerCapture() {},
    matches() {
      return false;
    },
    closest() {
      return null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    getClientRects() {
      return [];
    },
  };
  return node;
}

function propagateConnected(node, connected) {
  node._connected = Boolean(connected);
  if (node.childNodes) {
    for (const c of node.childNodes) propagateConnected(c, connected);
  }
}

function createFakeComment(text) {
  return {
    nodeType: 8,
    textContent: text,
    parentNode: null,
    parentElement: null,
    childNodes: [],
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.childNodes = this.parentNode.childNodes.filter(
        (n) => n !== this,
      );
      this.parentNode = null;
      this.parentElement = null;
    },
  };
}

function loadScripts(files, overrides = {}) {
  const localStorage = overrides.localStorage || createFakeLocalStorage();
  const rootEl = createFakeNode("html");
  rootEl._connected = true;
  const body = createFakeNode("body");
  rootEl.appendChild(body);

  const timers = [];
  let nextTimerId = 1;
  const observedTargets = [];

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      this.targets = [];
    }
    observe(target) {
      this.targets.push(target);
      observedTargets.push({ observer: this, target });
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  const fakeDocument = overrides.document || {
    documentElement: rootEl,
    body,
    readyState: "complete",
    fullscreenElement: null,
    createElement: (tag) => createFakeNode(tag),
    createElementNS: (_ns, tag) => createFakeNode(tag),
    createComment: (txt) => createFakeComment(txt),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const fakeWindow = {
    location: { href: "https://www.youtube.com/watch?v=VIDEO_A", pathname: "/watch", search: "?v=VIDEO_A", origin: "https://www.youtube.com" },
    innerWidth: 1280,
    innerHeight: 720,
    top: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    ytInitialPlayerResponse: null,
    ytInitialData: null,
    ...overrides.window,
  };
  fakeWindow.top = fakeWindow;

  const context = {
    globalThis: null,
    window: fakeWindow,
    location: fakeWindow.location,
    document: fakeDocument,
    localStorage,
    MutationObserver: FakeMutationObserver,
    Event: class Event {
      constructor(type) {
        this.type = type;
      }
    },
    Node: { ELEMENT_NODE: 1 },
    HTMLButtonElement: class HTMLButtonElement {},
    URL,
    Date,
    performance: overrides.performance || { now: () => Date.now() },
    console,
    requestAnimationFrame: (cb) => {
      cb();
      return 1;
    },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, delay) => {
      const id = nextTimerId++;
      timers.push({ id, fn, delay, type: "timeout", cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    setInterval: (fn, delay) => {
      const id = nextTimerId++;
      timers.push({ id, fn, delay, type: "interval", cleared: false });
      return id;
    },
    clearInterval: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    ...overrides.globals,
  };
  context.globalThis = context;
  vm.createContext(context);

  for (const file of files) {
    const code = fs.readFileSync(path.join(srcJsDir, file), "utf8");
    vm.runInContext(code, context, { filename: file });
  }

  return {
    context,
    root: context.YTOverlay,
    localStorage,
    document: fakeDocument,
    window: fakeWindow,
    timers,
    observedTargets,
  };
}

describe("store.js property tests", () => {
  it("numeric settings always stay finite within [min, max]", () => {
    const rng = createRng(101);
    const { root } = loadScripts(["store.js"]);
    const bounds = {
      opacity: [0, 100],
      blur: [0, 20],
      fontSize: [11, 20],
    };
    const weirdValues = [
      NaN,
      Infinity,
      -Infinity,
      null,
      undefined,
      "",
      " ",
      "abc",
      {},
      -9999,
      9999,
      -0,
    ];
    for (const [key, [min, max]] of Object.entries(bounds)) {
      for (const w of weirdValues) {
        const result = root.store.set(key, w);
        assert.ok(Number.isFinite(result), `${key} not finite for ${String(w)}`);
        assert.ok(result >= min && result <= max, `${key}=${result} out of [${min}, ${max}]`);
        assert.equal(root.store.get(key), result);
      }
      for (let i = 0; i < TRIALS; i++) {
        const candidate = randBetween(rng, -500, 500);
        const result = root.store.set(key, candidate);
        assert.ok(Number.isFinite(result));
        assert.ok(result >= min && result <= max);
      }
    }
  });

  it("setBounds() is atomic when any field is invalid or missing", () => {
    const rng = createRng(102);
    const { root } = loadScripts(["store.js"]);
    const initial = { left: 12, top: 34, width: 25, height: 60 };
    assert.equal(root.store.setBounds(initial), true);

    const badValues = [NaN, Infinity, -Infinity, undefined, "nope", {}];
    const keys = ["left", "top", "width", "height"];
    for (let i = 0; i < TRIALS; i++) {
      const candidate = {
        left: randBetween(rng, 0, 100),
        top: randBetween(rng, 0, 100),
        width: randBetween(rng, 1, 100),
        height: randBetween(rng, 1, 100),
      };
      const badKey = keys[Math.floor(rng() * keys.length)];
      candidate[badKey] = badValues[Math.floor(rng() * badValues.length)];
      assert.equal(root.store.setBounds(candidate), false);
      const after = root.store.getBounds();
      assert.equal(after.left, initial.left);
      assert.equal(after.top, initial.top);
      assert.equal(after.width, initial.width);
      assert.equal(after.height, initial.height);
    }
  });

  it("setBounds() clamps left/top to [0,100] and width/height to [1,100]", () => {
    const rng = createRng(103);
    const { root } = loadScripts(["store.js"]);
    for (let i = 0; i < TRIALS; i++) {
      const candidate = {
        left: randBetween(rng, -500, 500),
        top: randBetween(rng, -500, 500),
        width: randBetween(rng, -500, 500),
        height: randBetween(rng, -500, 500),
      };
      assert.equal(root.store.setBounds(candidate), true);
      const stored = root.store.getBounds();
      assert.ok(stored.left >= 0 && stored.left <= 100);
      assert.ok(stored.top >= 0 && stored.top <= 100);
      assert.ok(stored.width >= 1 && stored.width <= 100);
      assert.ok(stored.height >= 1 && stored.height <= 100);
    }
  });
});

describe("ui.js property tests", () => {
  it("debounce() never schedules unbounded delays even if clock jumps backward", () => {
    const rng = createRng(201);
    let now = 10000;
    const { root, timers } = loadScripts(["store.js", "ui.js"], {
      performance: { now: () => now },
    });
    const wait = 250;
    const fn = root.ui.debounce(() => {}, wait);
    fn();
    for (let i = 0; i < TRIALS; i++) {
      now -= Math.floor(randBetween(rng, 100, 5000));
      fn();
    }
    for (const t of timers.filter((x) => x.type === "timeout")) {
      assert.ok(
        t.delay >= 0 && t.delay <= wait,
        `delay ${t.delay} outside [0, ${wait}]`,
      );
    }
  });

  it("restoreContainerPosition() stays in parent bounds across arbitrary viewports", () => {
    const rng = createRng(202);
    const { root, localStorage } = loadScripts(["store.js", "ui.js"]);
    for (let i = 0; i < TRIALS; i++) {
      const pw = Math.floor(randBetween(rng, 40, 2560));
      const ph = Math.floor(randBetween(rng, 40, 1440));
      const container = createFakeNode("div");
      container.offsetParent = { clientWidth: pw, clientHeight: ph };

      if (i % 4 === 0) {
        localStorage.clear();
      } else {
        root.store.setBounds({
          left: randBetween(rng, -50, 150),
          top: randBetween(rng, -50, 150),
          width: randBetween(rng, 1, 150),
          height: randBetween(rng, 1, 150),
        });
      }

      root.ui.restoreContainerPosition(container);
      const w = Number.parseFloat(container.style.width);
      const h = Number.parseFloat(container.style.height);
      const l = Number.parseFloat(container.style.left);
      const t = Number.parseFloat(container.style.top);

      assert.ok(w >= 0 && w <= pw * 0.9 + 1e-6, `w=${w} > 0.9*${pw}`);
      assert.ok(h >= 0 && h <= ph * 0.9 + 1e-6, `h=${h} > 0.9*${ph}`);
      assert.ok(l >= 0 && l <= Math.max(0, pw - w) + 1e-6, `l=${l} out of [0, ${pw - w}]`);
      assert.ok(t >= 0 && t <= Math.max(0, ph - h) + 1e-6, `t=${t} out of [0, ${ph - h}]`);
    }
  });

  it("makeResizable() never produces negative dimensions and conserves opposite edge on w/n", () => {
    const rng = createRng(203);
    const { root } = loadScripts(["store.js", "ui.js"]);
    const dirs = ["nw", "ne", "sw", "se"];

    for (const dir of dirs) {
      for (let i = 0; i < TRIALS; i++) {
        const pw = Math.floor(randBetween(rng, 50, 1920));
        const ph = Math.floor(randBetween(rng, 50, 1080));
        const startLeft = Math.floor(randBetween(rng, -100, pw + 50));
        const startTop = Math.floor(randBetween(rng, -100, ph + 50));
        const startW = Math.floor(randBetween(rng, 20, 600));
        const startH = Math.floor(randBetween(rng, 20, 500));
        const deltaX = Math.floor(randBetween(rng, -800, 800));
        const deltaY = Math.floor(randBetween(rng, -800, 800));

        const el = createFakeNode("div");
        el.offsetParent = { clientWidth: pw, clientHeight: ph };
        el.offsetLeft = startLeft;
        el.offsetTop = startTop;
        el.offsetWidth = startW;
        el.offsetHeight = startH;
        const handle = createFakeNode("div");

        root.ui.makeResizable(el, handle, dir);
        handle.dispatchEvent({
          type: "pointerdown",
          pointerId: 1,
          clientX: 0,
          clientY: 0,
          preventDefault() {},
          stopPropagation() {},
        });
        handle.dispatchEvent({
          type: "pointermove",
          pointerId: 1,
          clientX: deltaX,
          clientY: deltaY,
        });
        handle.dispatchEvent({ type: "pointerup", pointerId: 1 });

        const w = Number.parseFloat(el.style.width);
        const h = Number.parseFloat(el.style.height);
        const l = Number.parseFloat(el.style.left);
        const t = Number.parseFloat(el.style.top);

        assert.ok(w >= 0, `dir=${dir} negative width ${w}`);
        assert.ok(h >= 0, `dir=${dir} negative height ${h}`);
        if (dir.includes("e")) {
          assert.ok(w <= Math.max(0, pw - startLeft - 5) + 1e-6);
        }
        if (dir.includes("s")) {
          assert.ok(h <= Math.max(0, ph - startTop - 5) + 1e-6);
        }
        if (dir.includes("w")) {
          assert.equal(l + w, startLeft + startW);
        }
        if (dir.includes("n")) {
          assert.equal(t + h, startTop + startH);
        }
      }
    }
  });
});

describe("chat-iframe.js property tests", () => {
  it("hideHeader and autoHideHeader attributes are mutually exclusive", () => {
    const rng = createRng(301);
    const { root } = loadScripts(["store.js", "ui.js", "chat-iframe.js"]);
    const docRoot = createFakeNode("html");
    const body = createFakeNode("body");
    const doc = {
      documentElement: docRoot,
      body,
      createElement: (t) => createFakeNode(t),
      createElementNS: (_ns, t) => createFakeNode(t),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const iframe = createFakeNode("iframe");
    iframe.contentDocument = doc;

    for (let i = 0; i < TRIALS; i++) {
      root.chatIframe.applyTheme(iframe, {
        hideHeader: rng() > 0.5,
        autoHideHeader: rng() > 0.5,
        hideTicker: rng() > 0.5,
        hideInput: rng() > 0.5,
        textShadow: rng() > 0.5,
        compactMode: rng() > 0.5,
        fontSize: Math.floor(randBetween(rng, 11, 20)),
      });
      const both =
        docRoot.hasAttribute("data-yt-overlay-hide-header") &&
        docRoot.hasAttribute("data-yt-overlay-auto-hide-header");
      assert.equal(both, false);
    }
  });

  it("clearTheme() tears down banner interactions, listeners, close buttons, and dismissed styles", () => {
    const { root } = loadScripts(["store.js", "ui.js", "chat-iframe.js"]);
    const docRoot = createFakeNode("html");
    const body = createFakeNode("body");
    const header = createFakeNode("yt-live-chat-banner-header-renderer");
    const banner = createFakeNode("yt-live-chat-banner-renderer");
    banner.classList.add("yt-overlay-dismissed");
    banner.style.setProperty("display", "none", "important");
    banner.style.display = "none";

    const docListeners = new Map();
    const doc = {
      documentElement: docRoot,
      body,
      createElement: (t) => createFakeNode(t),
      createElementNS: (_ns, t) => createFakeNode(t),
      querySelector: (sel) => (sel === ".yt-overlay-banner-menu" ? null : null),
      querySelectorAll: (sel) => {
        if (sel === "yt-live-chat-banner-header-renderer") return [header];
        if (sel === ".yt-overlay-banner-close-btn")
          return header.children.filter((c) =>
            c.className.includes("yt-overlay-banner-close-btn"),
          );
        if (sel === ".yt-overlay-dismissed")
          return banner.classList.contains("yt-overlay-dismissed")
            ? [banner]
            : [];
        return [];
      },
      addEventListener(type, fn, capture) {
        docListeners.set(`${type}:${Boolean(capture)}`, fn);
      },
      removeEventListener(type, fn, capture) {
        if (docListeners.get(`${type}:${Boolean(capture)}`) === fn) {
          docListeners.delete(`${type}:${Boolean(capture)}`);
        }
      },
    };
    const iframe = createFakeNode("iframe");
    iframe.contentDocument = doc;

    assert.equal(root.chatIframe.applyTheme(iframe, { fontSize: 15 }), true);
    assert.equal(doc._ytOverlayBannerInteractionsInit, true);
    assert.equal(header.children.length, 1);
    assert.equal(docListeners.has("click:true"), true);

    root.chatIframe.clearTheme(iframe);
    assert.equal(docRoot.hasAttribute("data-yt-overlay-active"), false);
    assert.equal(docRoot.style.getPropertyValue("--yt-overlay-font-size"), "");
    assert.equal(doc._ytOverlayBannerInteractionsInit, undefined);
    assert.equal(header.children.length, 0);
    assert.equal(banner.classList.contains("yt-overlay-dismissed"), false);
    assert.equal(banner.style.getPropertyValue("display"), "");
    assert.equal(docListeners.has("click:true"), false);
  });

  it("authorColors assigns deterministic pastel hues to plain viewers, skips roles, and clears cleanly", () => {
    const { root } = loadScripts(["store.js", "ui.js", "chat-iframe.js"]);
    const docRoot = createFakeNode("html");
    const body = createFakeNode("body");

    const viewerA1 = createFakeNode("span");
    viewerA1.textContent = "Alice";
    const viewerA2 = createFakeNode("span");
    viewerA2.textContent = "Alice";
    const mod = createFakeNode("span");
    mod.textContent = "ModUser";
    mod.classList.add("moderator");
    const owner = createFakeNode("span");
    owner.textContent = "OwnerUser";
    owner.setAttribute("type", "owner");
    const member = createFakeNode("span");
    member.textContent = "MemberUser";
    member.classList.add("member");

    const allAuthors = [viewerA1, viewerA2, mod, owner, member];
    const doc = {
      documentElement: docRoot,
      body,
      createElement: (t) => createFakeNode(t),
      createElementNS: (_ns, t) => createFakeNode(t),
      querySelector: () => null,
      querySelectorAll: (sel) => {
        if (sel === "yt-live-chat-text-message-renderer #author-name") {
          return allAuthors;
        }
        if (sel === "[data-yt-overlay-author-hashed]") {
          return allAuthors.filter(
            (el) => el.getAttribute("data-yt-overlay-author-hashed") === "true",
          );
        }
        return [];
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const iframe = createFakeNode("iframe");
    iframe.contentDocument = doc;

    root.chatIframe.applyTheme(iframe, { authorColors: true, fontSize: 13 });
    assert.equal(docRoot.hasAttribute("data-yt-overlay-author-colors"), true);
    assert.equal(viewerA1.getAttribute("data-yt-overlay-author-hashed"), "true");
    assert.equal(viewerA2.getAttribute("data-yt-overlay-author-hashed"), "true");
    assert.equal(
      viewerA1.style.getPropertyValue("--yt-overlay-author-color"),
      viewerA2.style.getPropertyValue("--yt-overlay-author-color"),
    );
    assert.equal(mod.getAttribute("data-yt-overlay-author-hashed"), null);
    assert.equal(owner.getAttribute("data-yt-overlay-author-hashed"), null);
    assert.equal(member.getAttribute("data-yt-overlay-author-hashed"), null);

    root.chatIframe.clearTheme(iframe);
    assert.equal(docRoot.hasAttribute("data-yt-overlay-author-colors"), false);
    assert.equal(viewerA1.getAttribute("data-yt-overlay-author-hashed"), null);
    assert.equal(
      viewerA1.style.getPropertyValue("--yt-overlay-author-color"),
      "",
    );
  });
});

describe("overlay.js property tests", () => {
  it("setVisible(..., { persist: false }) never mutates stored visible preference", () => {
    const rng = createRng(401);
    const { root } = loadScripts([
      "store.js",
      "youtube.js",
      "ui.js",
      "chat-iframe.js",
      "settings.js",
      "overlay.js",
    ]);
    const container = createFakeNode("div");
    const iframeBox = createFakeNode("div");
    const toggleBtn = createFakeNode("button");

    root.store.set("visible", true);
    for (let i = 0; i < TRIALS; i++) {
      root.overlay.setVisible(rng() > 0.5, container, iframeBox, toggleBtn, {
        persist: false,
      });
      assert.equal(root.store.get("visible"), true);
    }
    root.overlay.toggle(container, iframeBox, toggleBtn);
    assert.equal(root.store.get("visible"), !root.overlay.isVisible() ? true : root.overlay.isVisible());
  });

  it("detachChatSource() restores exact original pointerEvents on borrowed iframe", () => {
    const initialValues = ["", "auto", "all", "none"];
    for (const orig of initialValues) {
      const nativeHost = createFakeNode("ytd-live-chat-frame");
      nativeHost._connected = true;
      const borrowedIframe = createFakeNode("iframe");
      borrowedIframe.id = "chatframe";
      borrowedIframe.setAttribute(
        "src",
        "https://www.youtube.com/live_chat?v=VIDEO_A",
      );
      borrowedIframe.style.pointerEvents = orig;
      nativeHost.appendChild(borrowedIframe);

      const docRoot = createFakeNode("html");
      docRoot._connected = true;
      const body = createFakeNode("body");
      docRoot.appendChild(body);
      body.appendChild(nativeHost);

      const slot = createFakeNode("div");
      body.appendChild(slot);

      const { root } = loadScripts(
        [
          "store.js",
          "youtube.js",
          "ui.js",
          "chat-iframe.js",
          "settings.js",
          "overlay.js",
        ],
        {
          document: {
            documentElement: docRoot,
            body,
            readyState: "complete",
            createElement: (t) => createFakeNode(t),
            createElementNS: (_ns, t) => createFakeNode(t),
            createComment: (txt) => createFakeComment(txt),
            getElementById: (id) =>
              id === "movie_player"
                ? { getVideoData: () => ({ video_id: "VIDEO_A", isLive: true }) }
                : null,
            querySelector: (sel) => {
              if (sel === "#chatframe" || sel.includes("live_chat")) {
                return sel === "ytd-live-chat-frame" ? nativeHost : borrowedIframe;
              }
              if (sel === "ytd-live-chat-frame") return nativeHost;
              return null;
            },
            querySelectorAll: (sel) => {
              if (sel.includes("chatframe")) return [borrowedIframe];
              return [];
            },
            addEventListener: () => {},
            removeEventListener: () => {},
          },
        },
      );

      assert.equal(root.overlay.attachChatSource(slot), true);
      borrowedIframe.style.pointerEvents = "none";
      root.overlay.detachChatSource();
      assert.equal(borrowedIframe.style.pointerEvents, orig);
      assert.equal(borrowedIframe.parentNode, nativeHost);
    }
  });

  it("pending restore queue drops stale iframe instead of inserting into a new video's host", () => {
    let currentHref = "https://www.youtube.com/watch?v=VIDEO_A";
    let currentHost = null;
    const borrowedIframe = createFakeNode("iframe");
    borrowedIframe.id = "chatframe";
    borrowedIframe.setAttribute(
      "src",
      "https://www.youtube.com/live_chat?v=VIDEO_A",
    );
    const oldHost = createFakeNode("ytd-live-chat-frame");
    oldHost._connected = true;
    oldHost.appendChild(borrowedIframe);

    const docRoot = createFakeNode("html");
    docRoot._connected = true;
    const body = createFakeNode("body");
    docRoot.appendChild(body);
    const slot = createFakeNode("div");
    body.appendChild(slot);

    const { root, observedTargets } = loadScripts(
      [
        "store.js",
        "youtube.js",
        "ui.js",
        "chat-iframe.js",
        "settings.js",
        "overlay.js",
      ],
      {
        window: {
          location: {
            get href() {
              return currentHref;
            },
            pathname: "/watch",
            search: "?v=VIDEO_A",
            origin: "https://www.youtube.com",
          },
        },
        document: {
          documentElement: docRoot,
          body,
          readyState: "complete",
          createElement: (t) => createFakeNode(t),
          createElementNS: (_ns, t) => createFakeNode(t),
          createComment: (txt) => createFakeComment(txt),
          getElementById: (id) =>
            id === "movie_player"
              ? { getVideoData: () => ({ video_id: "VIDEO_A", isLive: true }) }
              : null,
          querySelector: (sel) => {
            if (sel === "ytd-live-chat-frame") return currentHost;
            if (sel === "#chatframe" || sel.includes("live_chat"))
              return borrowedIframe;
            return null;
          },
          querySelectorAll: (sel) =>
            sel.includes("chatframe") ? [borrowedIframe] : [],
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      },
    );

    assert.equal(root.overlay.attachChatSource(slot), true);
    // Detach old host so restoreBorrowed fails and queues restore
    oldHost._connected = false;
    for (const c of [...oldHost.childNodes]) c.remove();
    root.overlay.detachChatSource();

    // Navigate to VIDEO_B with a fresh host
    currentHref = "https://www.youtube.com/watch?v=VIDEO_B";
    const newHost = createFakeNode("ytd-live-chat-frame");
    newHost._connected = true;
    currentHost = newHost;
    for (const entry of observedTargets) {
      entry.observer.cb([]);
    }
    assert.equal(newHost.childNodes.length, 0);
  });

  it("detachChatSource() removes managed iframe load/error listeners", () => {
    const docRoot = createFakeNode("html");
    docRoot._connected = true;
    const body = createFakeNode("body");
    docRoot.appendChild(body);
    const slot = createFakeNode("div");
    body.appendChild(slot);

    const { root } = loadScripts(
      [
        "store.js",
        "youtube.js",
        "ui.js",
        "chat-iframe.js",
        "settings.js",
        "overlay.js",
      ],
      {
        document: {
          documentElement: docRoot,
          body,
          readyState: "complete",
          createElement: (t) => createFakeNode(t),
          createElementNS: (_ns, t) => createFakeNode(t),
          createComment: (txt) => createFakeComment(txt),
          getElementById: (id) =>
            id === "movie_player"
              ? { getVideoData: () => ({ video_id: "VIDEO_A", isLive: true }) }
              : null,
          querySelector: () => null,
          querySelectorAll: () => [],
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      },
    );

    assert.equal(root.overlay.attachChatSource(slot), true);
    const managed = slot.children[0];
    assert.ok(managed.listenerCount("load") >= 1);
    assert.equal(managed.listenerCount("error"), 1);

    root.overlay.detachChatSource();
    assert.equal(managed.listenerCount("error"), 0);
    assert.equal(managed._ytOverlayManagedLoad, undefined);
    assert.equal(managed._ytOverlayManagedError, undefined);
  });
});

describe("youtube.js property tests", () => {
  it("isLiveBroadcast() and hasArchiveReplaySignal() are mutually exclusive", () => {
    const replayIframe = createFakeNode("iframe");
    replayIframe.id = "chatframe";
    replayIframe.setAttribute(
      "src",
      "https://www.youtube.com/live_chat_replay?v=VIDEO_A",
    );

    const { root } = loadScripts(["youtube.js"], {
      document: {
        documentElement: createFakeNode("html"),
        body: createFakeNode("body"),
        readyState: "complete",
        getElementById: (id) =>
          id === "movie_player"
            ? { getVideoData: () => ({ video_id: "VIDEO_A", isLive: true }) }
            : null,
        querySelector: (sel) => {
          if (sel === "#chatframe" || sel.includes("live_chat"))
            return replayIframe;
          return null;
        },
        querySelectorAll: () => [],
      },
    });

    assert.equal(root.youtube.isLiveBroadcast(), true);
    assert.equal(root.youtube.hasArchiveReplaySignal(), false);
  });

  it("isLiveBroadcast() reflects in-place live transition immediately (no 1s stale cache)", () => {
    let isLive = false;
    const { root } = loadScripts(["youtube.js"], {
      document: {
        documentElement: createFakeNode("html"),
        body: createFakeNode("body"),
        readyState: "complete",
        getElementById: (id) =>
          id === "movie_player"
            ? { getVideoData: () => ({ video_id: "VIDEO_A", isLive }) }
            : null,
        querySelector: () => null,
        querySelectorAll: () => [],
      },
    });

    assert.equal(root.youtube.isLiveBroadcast(), false);
    isLive = true;
    assert.equal(root.youtube.isLiveBroadcast(), true);
  });

  it("getVideoId() never returns stale fallback video IDs on non-watch pages", () => {
    const nonWatchUrls = [
      "https://www.youtube.com/",
      "https://www.youtube.com/shorts/abc123",
      "https://www.youtube.com/feed/subscriptions",
      "https://www.youtube.com/results?search_query=test",
    ];
    for (const href of nonWatchUrls) {
      const parsed = new URL(href);
      const { root } = loadScripts(["youtube.js"], {
        window: {
          location: {
            href,
            pathname: parsed.pathname,
            search: parsed.search,
            origin: parsed.origin,
          },
          ytInitialPlayerResponse: { videoDetails: { videoId: "STALE_ID" } },
        },
        document: {
          documentElement: createFakeNode("html"),
          body: createFakeNode("body"),
          readyState: "complete",
          getElementById: () => null,
          querySelector: (sel) =>
            sel === 'meta[property="og:url"]'
              ? { content: "https://www.youtube.com/watch?v=STALE_OG" }
              : null,
          querySelectorAll: () => [],
        },
      });
      assert.equal(root.youtube.getVideoId(), null, `leaked ID on ${href}`);
    }
  });

  it("isIframeForCurrentVideo() rejects substring matches and mismatched replay continuations", () => {
    const { root } = loadScripts(["youtube.js"], {
      window: {
        ytInitialData: {
          contents: {
            twoColumnWatchNextResults: {
              conversationBar: {
                liveChatRenderer: {
                  continuations: [
                    { reloadContinuationData: { continuation: "NEW_CONT" } },
                  ],
                },
              },
            },
          },
        },
      },
    });

    const substringIframe = createFakeNode("iframe");
    substringIframe.setAttribute(
      "src",
      "https://www.youtube.com/live_chat?v=OTHER_VID&continuation=xxVIDEO_Ayy",
    );
    substringIframe.setAttribute(
      "data-yt-overlay-stale-src",
      "https://www.youtube.com/live_chat?v=OLD",
    );
    assert.equal(
      root.youtube.isIframeForCurrentVideo(substringIframe, "VIDEO_A"),
      false,
    );

    const wrongContReplay = createFakeNode("iframe");
    wrongContReplay.setAttribute(
      "src",
      "https://www.youtube.com/live_chat_replay?continuation=OLD_CONT",
    );
    assert.equal(
      root.youtube.isIframeForCurrentVideo(wrongContReplay, "VIDEO_A"),
      false,
    );
  });
});

describe("theater-layout.js property tests", () => {
  it("never sets data-yt-native-theater-normal while data-yt-overlay-theater-active is present", () => {
    const docRoot = createFakeNode("html");
    docRoot.setAttribute("data-yt-overlay-theater-active", "true");
    const watchEl = createFakeNode("ytd-watch-flexy");
    watchEl.setAttribute("theater", "");

    const { root } = loadScripts(["youtube.js", "theater-layout.js"], {
      document: {
        documentElement: docRoot,
        body: createFakeNode("body"),
        readyState: "complete",
        getElementById: () => null,
        querySelector: (sel) =>
          sel.includes("ytd-watch-flexy") ? watchEl : null,
        querySelectorAll: () => [],
      },
    });

    const controller = root.theaterLayout.createController({ target: "normal" });
    controller.init();
    controller.applyLayout();
    assert.equal(docRoot.hasAttribute("data-yt-native-theater-normal"), false);
    controller.destroy();
  });

  it("attaches observer when watch container mounts after init()", () => {
    let watchEl = null;
    const docRoot = createFakeNode("html");
    const { root, observedTargets } = loadScripts(
      ["youtube.js", "theater-layout.js"],
      {
        document: {
          documentElement: docRoot,
          body: createFakeNode("body"),
          readyState: "complete",
          getElementById: () => null,
          querySelector: (sel) =>
            sel.includes("ytd-watch-flexy") ? watchEl : null,
          querySelectorAll: () => [],
        },
      },
    );

    const controller = root.theaterLayout.createController({ target: "normal" });
    controller.init();
    assert.equal(
      observedTargets.some((x) => x.target === docRoot),
      true,
    );

    watchEl = createFakeNode("ytd-watch-flexy");
    controller.applyLayout();
    assert.equal(
      observedTargets.some((x) => x.target === watchEl),
      true,
    );
    controller.destroy();
  });
});

describe("background.js property tests", () => {
  it("only dispatches TOGGLE_OVERLAY to genuine youtube.com /watch or /live/ URLs", () => {
    const sent = [];
    let clickHandler = null;
    const extApi = {
      action: {
        onClicked: {
          addListener(fn) {
            clickHandler = fn;
          },
        },
      },
      tabs: {
        sendMessage(tabId, msg) {
          sent.push({ tabId, msg });
          return Promise.resolve();
        },
      },
    };
    loadScripts(["background.js"], { globals: { browser: extApi } });
    assert.ok(clickHandler);

    const badUrls = [
      "https://evil.com/?next=https://youtube.com/watch?v=123",
      "https://notyoutube.com/watch?v=123",
      "https://youtube.com/shorts/abc",
      "https://www.youtube.com/results?search_query=live",
      "javascript:youtube.com/watch",
      "",
    ];
    for (const url of badUrls) {
      clickHandler({ id: 1, url });
    }
    assert.equal(sent.length, 0);

    const goodUrls = [
      "https://www.youtube.com/watch?v=abc123",
      "https://youtube.com/live/xyz789",
      "https://m.youtube.com/watch?v=def456",
    ];
    for (const url of goodUrls) {
      clickHandler({ id: 2, url });
    }
    assert.equal(sent.length, goodUrls.length);
  });
});

describe("content.js lifecycle invariants", () => {
  it("responds inactive_view to TOGGLE_OVERLAY outside active view and cleans up listeners on unload", () => {
    let messageHandler = null;
    const docListeners = new Map();
    const winListeners = new Map();
    const extApi = {
      runtime: {
        onMessage: {
          addListener(fn) {
            messageHandler = fn;
          },
          removeListener(fn) {
            if (messageHandler === fn) messageHandler = null;
          },
        },
      },
    };
    const fakeDoc = {
      documentElement: createFakeNode("html"),
      body: createFakeNode("body"),
      readyState: "complete",
      fullscreenElement: null,
      createElement: (t) => createFakeNode(t),
      createElementNS: (_ns, t) => createFakeNode(t),
      createComment: (txt) => createFakeComment(txt),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(type, fn) {
        docListeners.set(type, fn);
      },
      removeEventListener(type, fn) {
        if (docListeners.get(type) === fn) docListeners.delete(type);
      },
    };
    const fakeWin = {
      location: {
        href: "https://www.youtube.com/watch?v=VIDEO_A",
        pathname: "/watch",
        search: "?v=VIDEO_A",
        origin: "https://www.youtube.com",
      },
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener(type, fn) {
        winListeners.set(type, fn);
      },
      removeEventListener(type, fn) {
        if (winListeners.get(type) === fn) winListeners.delete(type);
      },
      dispatchEvent: () => {},
      matchMedia: () => ({ matches: false }),
      getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    };

    loadScripts(
      [
        "store.js",
        "youtube.js",
        "ui.js",
        "theater-layout.js",
        "chat-iframe.js",
        "settings.js",
        "overlay.js",
        "content.js",
      ],
      {
        document: fakeDoc,
        window: fakeWin,
        globals: { browser: extApi },
      },
    );

    assert.ok(messageHandler, "messageListener should be registered at lifecycle");
    let response = null;
    messageHandler({ type: "TOGGLE_OVERLAY" }, {}, (res) => {
      response = res;
    });
    assert.equal(response?.success, false);
    assert.equal(response?.reason, "inactive_view");

    assert.ok(docListeners.has("yt-navigate-start"));
    assert.ok(docListeners.has("yt-navigate-finish"));
    assert.ok(docListeners.has("yt-page-data-updated"));
    assert.ok(winListeners.has("popstate"));

    winListeners.get("unload")();
    assert.equal(messageHandler, null);
    assert.equal(docListeners.has("yt-navigate-start"), false);
    assert.equal(docListeners.has("yt-navigate-finish"), false);
    assert.equal(docListeners.has("yt-page-data-updated"), false);
    assert.equal(winListeners.has("popstate"), false);
  });
});
