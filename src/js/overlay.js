/**
 * Native YouTube chat iframe overlay creation and lifecycle management.
 */
(() => {
  globalThis.YTOverlay = globalThis.YTOverlay || {};
  const root = globalThis.YTOverlay;
  const { store, youtube, ui, chatIframe, settings } = root;

  const RESIZE_DIRECTIONS = ["nw", "ne", "sw", "se"];

  let isOverlayVisible = false;
  let activeChatIframe = null;
  let activeChatSourceKind = null;
  let borrowedIframeRestoreTarget = null;
  const pendingNativeHostRestoreIframes = new Map();
  let pendingNativeHostRestoreObserver = null;
  let activeLockButton = null;
  let activeSettingsPanel = null;
  let cleanupSettings = null;
  let unsubscribeStore = null;

  function createToggleIcon(active) {
    const svg = ui.createSvgElement("svg", {
      xmlns: "http://www.w3.org/2000/svg",
      width: "16",
      height: "16",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });

    if (active) {
      svg.appendChild(
        ui.createSvgElement("line", {
          x1: "18",
          y1: "6",
          x2: "6",
          y2: "18",
        }),
      );
      svg.appendChild(
        ui.createSvgElement("line", {
          x1: "6",
          y1: "6",
          x2: "18",
          y2: "18",
        }),
      );
    } else {
      svg.appendChild(
        ui.createSvgElement("path", {
          d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
        }),
      );
    }
    return svg;
  }

  function updateToggleButtonIcon(button, active) {
    button.replaceChildren(createToggleIcon(active));
  }

  function createToggleButton(videoPlayer, toggleCallback) {
    const toggleButton = document.createElement("button");
    toggleButton.id = "toggle-chat-overlay";
    updateToggleButtonIcon(toggleButton, false);
    toggleButton.title = "Show chat overlay";
    toggleButton.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleCallback();
    });
    videoPlayer.appendChild(toggleButton);
    return toggleButton;
  }

  function createLockIcon(locked) {
    const svg = ui.createSvgElement("svg", {
      xmlns: "http://www.w3.org/2000/svg",
      width: "16",
      height: "16",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });

    svg.appendChild(
      ui.createSvgElement("rect", {
        x: "3",
        y: "11",
        width: "18",
        height: "11",
        rx: "2",
        ry: "2",
      }),
    );
    svg.appendChild(
      ui.createSvgElement("path", {
        d: locked ? "M7 11V7a5 5 0 0 1 10 0v4" : "M7 11V7a5 5 0 0 1 9.9-1",
      }),
    );
    return svg;
  }

  function syncLockButton(button = activeLockButton) {
    if (!button) return;
    activeLockButton = button;
    const locked = Boolean(store.get("clickThrough"));
    const shown = Boolean(isOverlayVisible);
    button.style.display = shown ? "flex" : "none";
    button.classList.toggle("show", shown);
    button.classList.toggle("locked", locked);
    button.title = locked
      ? "Unlock chat overlay (Alt+L)"
      : "Lock chat overlay (click-through, Alt+L)";
    button.replaceChildren(createLockIcon(locked));
  }

  function createLockButton(videoPlayer, onClick) {
    const lockButton = document.createElement("button");
    lockButton.id = "lock-chat-overlay";
    activeLockButton = lockButton;
    syncLockButton(lockButton);
    lockButton.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick();
    });
    videoPlayer.appendChild(lockButton);
    return lockButton;
  }

  function applyContainerAppearance(container, state) {
    const baseAlpha = state.opacity / 100;
    const hoverAlpha = Math.min(0.92, Math.max(baseAlpha + 0.3, 0.72));
    container.style.setProperty("--yt-overlay-bg-alpha", String(baseAlpha));
    container.style.setProperty(
      "--yt-overlay-hover-bg-alpha",
      String(hoverAlpha),
    );
    const blurValue = state.blur > 0 ? `blur(${state.blur}px)` : "none";
    container.style.backdropFilter = blurValue;
    container.style.webkitBackdropFilter = blurValue;
    container.classList.toggle("seamless", Boolean(state.seamless));
    container.classList.toggle("hover-opacity", Boolean(state.hoverOpacity));
    container.classList.toggle("click-through", Boolean(state.clickThrough));

    if (state.clickThrough) {
      activeSettingsPanel?.classList.remove("show");
      container.classList.remove("settings-open");
      container
        .querySelector("#settings-icon")
        ?.setAttribute("aria-expanded", "false");
    }
  }

  function createOverlay(videoPlayer) {
    if (unsubscribeStore) {
      unsubscribeStore();
      unsubscribeStore = null;
    }
    if (cleanupSettings) {
      cleanupSettings();
      cleanupSettings = null;
    }

    const overlayChatContainer = document.createElement("div");
    overlayChatContainer.id = "overlay-chat-container";

    const dragHandle = document.createElement("div");
    dragHandle.id = "drag-handle";
    overlayChatContainer.appendChild(dragHandle);

    const dragTitle = document.createElement("span");
    dragTitle.id = "drag-title";
    dragTitle.textContent = "YouTube Live Chat";
    dragHandle.appendChild(dragTitle);

    const settingsIcon = settings.createIcon();
    dragHandle.appendChild(settingsIcon);

    const settingsPanel = settings.createPanel();
    activeSettingsPanel = settingsPanel;
    overlayChatContainer.appendChild(settingsPanel);

    const iframeContainer = document.createElement("div");
    iframeContainer.id = "chat-iframe-container";
    overlayChatContainer.appendChild(iframeContainer);

    let seResizeHandle = null;
    for (const dir of RESIZE_DIRECTIONS) {
      const handle = document.createElement("div");
      handle.className = `resize-handle resize-handle-${dir}`;
      handle.setAttribute("data-resize-dir", dir);
      if (dir === "se") {
        handle.id = "resize-handle";
        seResizeHandle = handle;
      }
      overlayChatContainer.appendChild(handle);
      ui.makeResizable(overlayChatContainer, handle, dir);
    }

    videoPlayer.appendChild(overlayChatContainer);

    applyContainerAppearance(overlayChatContainer, store.getAll());
    ui.restoreContainerPosition(overlayChatContainer);
    ui.makeDraggable(overlayChatContainer, dragHandle);

    cleanupSettings = settings.mount(
      settingsIcon,
      settingsPanel,
      overlayChatContainer,
    );
    unsubscribeStore = store.subscribe((key, _value, state) => {
      if (
        key === "opacity" ||
        key === "blur" ||
        key === "seamless" ||
        key === "hoverOpacity" ||
        key === "clickThrough"
      ) {
        applyContainerAppearance(overlayChatContainer, state);
        if (key === "clickThrough") {
          syncLockButton();
        }
      } else if (
        key === "hideTicker" ||
        key === "hideHeader" ||
        key === "autoHideHeader" ||
        key === "hideInput" ||
        key === "fontSize" ||
        key === "textShadow" ||
        key === "compactMode" ||
        key === "authorColors"
      ) {
        chatIframe.applyThemeToAll(state, activeChatIframe);
      } else if (key === "bounds") {
        ui.restoreContainerPosition(overlayChatContainer);
      }
    });

    return {
      container: overlayChatContainer,
      iframeContainer,
      dragHandle,
      resizeHandle: seResizeHandle,
      settingsIcon,
      settingsPanel,
    };
  }

  function createManagedLiveIframe(source) {
    const iframe = document.createElement("iframe");
    iframe.className = "ytd-live-chat-frame";
    iframe.src = source.url;
    iframe.setAttribute("data-yt-overlay-chat", "true");
    iframe.setAttribute("data-yt-overlay-owned", "true");
    iframe.setAttribute("data-yt-overlay-source", "live_direct");
    iframe.setAttribute("allowtransparency", "true");

    const onManagedLoad = () => {
      if (
        !iframe.isConnected ||
        iframe !== activeChatIframe ||
        (iframe.getAttribute("src") || "") === "about:blank"
      ) {
        return;
      }
      chatIframe.applyTheme(iframe, store.getAll());
      youtube.debugState("managed live iframe load", {
        src: iframe.getAttribute("src") || iframe.src || "",
        href: youtube.getIframeHref(iframe),
        parent:
          iframe.parentElement?.id || iframe.parentElement?.tagName || "none",
      });
    };

    const onManagedError = () => {
      if (!iframe.isConnected || iframe !== activeChatIframe) return;
      youtube.debugState("managed live iframe error", {
        src: iframe.getAttribute("src") || iframe.src || "",
        href: youtube.getIframeHref(iframe),
      });
    };

    iframe._ytOverlayManagedLoad = onManagedLoad;
    iframe._ytOverlayManagedError = onManagedError;
    iframe.addEventListener("load", onManagedLoad);
    iframe.addEventListener("error", onManagedError);

    return iframe;
  }

  function isManagedLiveIframe(iframe) {
    return (
      iframe?.getAttribute("data-yt-overlay-owned") === "true" &&
      iframe?.getAttribute("data-yt-overlay-source") === "live_direct"
    );
  }

  function getReusableLiveIframe(source) {
    if (!isManagedLiveIframe(activeChatIframe)) return null;
    const href = youtube.getIframeHref(activeChatIframe);
    const src =
      activeChatIframe.getAttribute("src") || activeChatIframe.src || "";
    if (href === source.url || src === source.url) return activeChatIframe;
    return null;
  }

  function applyChatIframeStyle(iframe) {
    iframe.style.width = "100%";
    iframe.style.height = "100%";
    iframe.style.maxWidth = "100%";
    iframe.style.borderStyle = "none";
    iframe.style.borderWidth = "0";
    iframe.style.outline = "none";
    iframe.style.display = "block";
    iframe.style.position = "relative";
    iframe.style.zIndex = "1";
    iframe.style.backgroundColor = "transparent";
    iframe.setAttribute("allowtransparency", "true");
  }

  function rememberBorrowedIframe(iframe, container) {
    if (borrowedIframeRestoreTarget || iframe.parentNode === container) return;
    const placeholder = document.createComment(
      "yt-overlay-borrowed-chat-anchor",
    );
    iframe.parentNode.insertBefore(placeholder, iframe);
    borrowedIframeRestoreTarget = {
      parent: placeholder.parentNode,
      nextSibling: iframe.nextSibling,
      placeholder,
      style: {
        width: iframe.style.width,
        height: iframe.style.height,
        maxWidth: iframe.style.maxWidth,
        borderStyle: iframe.style.borderStyle,
        borderWidth: iframe.style.borderWidth,
        outline: iframe.style.outline,
        display: iframe.style.display,
        position: iframe.style.position,
        zIndex: iframe.style.zIndex,
        backgroundColor: iframe.style.backgroundColor,
        pointerEvents: iframe.style.pointerEvents,
      },
    };
  }

  function restoreBorrowedIframe(iframe) {
    if (!borrowedIframeRestoreTarget) return false;
    const target = borrowedIframeRestoreTarget;
    iframe.style.width = target.style.width;
    iframe.style.height = target.style.height;
    iframe.style.maxWidth = target.style.maxWidth;
    iframe.style.borderStyle = target.style.borderStyle;
    iframe.style.borderWidth = target.style.borderWidth;
    iframe.style.outline = target.style.outline;
    iframe.style.display = target.style.display;
    iframe.style.position = target.style.position;
    iframe.style.zIndex = target.style.zIndex;
    iframe.style.backgroundColor = target.style.backgroundColor;
    iframe.style.pointerEvents = target.style.pointerEvents;

    if (target.placeholder?.parentNode) {
      target.placeholder.parentNode.insertBefore(
        iframe,
        target.placeholder.nextSibling,
      );
      target.placeholder.remove();
      borrowedIframeRestoreTarget = null;
      return true;
    }
    if (target.parent?.isConnected) {
      if (target.nextSibling && target.parent.contains(target.nextSibling)) {
        target.parent.insertBefore(iframe, target.nextSibling);
      } else {
        target.parent.appendChild(iframe);
      }
      borrowedIframeRestoreTarget = null;
      return true;
    }
    borrowedIframeRestoreTarget = null;
    return false;
  }

  function cleanupNativeRestoreObserverIfIdle() {
    if (pendingNativeHostRestoreIframes.size > 0) return;
    pendingNativeHostRestoreObserver?.disconnect();
    pendingNativeHostRestoreObserver = null;
  }

  function tryRestorePendingNativeIframes() {
    if (pendingNativeHostRestoreIframes.size === 0) {
      cleanupNativeRestoreObserverIfIdle();
      return;
    }

    const currentVideoId = youtube.getVideoId();
    const host = document.querySelector("ytd-live-chat-frame");

    for (const [iframe, iframeVideoId] of Array.from(
      pendingNativeHostRestoreIframes.entries(),
    )) {
      if (iframeVideoId && currentVideoId && iframeVideoId !== currentVideoId) {
        pendingNativeHostRestoreIframes.delete(iframe);
        continue;
      }
      if (!host) continue;
      host.insertBefore(iframe, host.firstChild);
      pendingNativeHostRestoreIframes.delete(iframe);
    }
    cleanupNativeRestoreObserverIfIdle();
  }

  function queueRestoreToNativeHost(iframe, videoId) {
    pendingNativeHostRestoreIframes.set(iframe, videoId || null);
    iframe.remove();
    if (!pendingNativeHostRestoreObserver && document.body) {
      pendingNativeHostRestoreObserver = new MutationObserver(
        tryRestorePendingNativeIframes,
      );
      pendingNativeHostRestoreObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }
    tryRestorePendingNativeIframes();
  }

  function restoreIframeToNativeHost(iframe) {
    const host = document.querySelector("ytd-live-chat-frame");
    if (!host) return false;
    if (iframe.parentElement === host) return true;
    host.insertBefore(iframe, host.firstChild);
    return true;
  }

  function shouldUpgradeToNativeChat() {
    if (!isOverlayVisible) return false;
    if (activeChatSourceKind !== "live_direct") return false;
    return Boolean(youtube.findNativeLiveChatIframe(activeChatIframe));
  }

  function attachChatSource(iframeContainer) {
    if (!iframeContainer || !iframeContainer.isConnected) {
      youtube.debugState("attachChatSource:detached container", {
        hasContainer: Boolean(iframeContainer),
        containerConnected: Boolean(iframeContainer?.isConnected),
      });
      return false;
    }

    const currentVideoId = youtube.getVideoId();
    if (
      activeChatIframe &&
      !youtube.isIframeForCurrentVideo(activeChatIframe, currentVideoId)
    ) {
      youtube.debugState("attachChatSource:detaching stale iframe", {
        activeVideo: activeChatIframe.getAttribute("data-yt-overlay-video"),
        currentVideoId,
      });
      detachChatSource();
    }

    const duplicateIframes = iframeContainer.querySelectorAll(
      'iframe[data-yt-overlay-chat="true"]',
    );
    for (const iframe of duplicateIframes) {
      if (iframe !== activeChatIframe) iframe.remove();
    }

    const mode = youtube.detectChatMode(activeChatIframe);
    youtube.debugState("attachChatSource:start", () => ({
      mode,
      videoId: youtube.getVideoId(),
      activeHref: youtube.getIframeHref(activeChatIframe),
      nativeHref: youtube.getIframeHref(youtube.getLiveChatIframe()),
      containerConnected: iframeContainer?.isConnected,
    }));

    if (
      mode === "archive" &&
      !youtube.resolveArchiveChatSource(activeChatIframe)
    ) {
      youtube.debugState("attachChatSource:openArchiveNativeChatPanel", {});
      youtube.openArchiveNativeChatPanel();
    }

    const source =
      mode === "archive"
        ? youtube.resolveArchiveChatSource(activeChatIframe)
        : youtube.resolveLiveChatSource(activeChatIframe);

    if (!source) {
      if (
        activeChatIframe &&
        activeChatIframe.parentElement === iframeContainer &&
        youtube.isReplayChatIframe(activeChatIframe)
      ) {
        youtube.debugState("attachChatSource:pending replay reload", {
          href: youtube.getIframeHref(activeChatIframe),
        });
        return true;
      }
      youtube.debugState("attachChatSource:no source", {
        mode,
        videoId: youtube.getVideoId(),
        nativeHref: youtube.getIframeHref(youtube.getLiveChatIframe()),
      });
      return false;
    }

    youtube.debugState("attachChatSource:source", {
      kind: source.kind,
      url: source.url || youtube.getIframeHref(source.iframe),
    });

    const nextIframe = youtube.isBorrowedSourceKind(source.kind)
      ? source.iframe
      : getReusableLiveIframe(source) || createManagedLiveIframe(source);

    if (
      activeChatIframe === nextIframe &&
      nextIframe.parentElement === iframeContainer
    ) {
      youtube.debugState("attachChatSource:reuse", {
        href: youtube.getIframeHref(nextIframe),
      });
      chatIframe.applyTheme(activeChatIframe, store.getAll());
      return true;
    }

    detachChatSource();
    activeChatIframe = nextIframe;
    activeChatSourceKind = source.kind;
    activeChatIframe.setAttribute("data-yt-overlay-chat", "true");
    activeChatIframe.setAttribute(
      "data-yt-overlay-video",
      youtube.getVideoId() || "",
    );
    activeChatIframe.removeAttribute("data-yt-overlay-stale-src");

    if (youtube.isBorrowedSourceKind(source.kind)) {
      rememberBorrowedIframe(activeChatIframe, iframeContainer);
    }

    applyChatIframeStyle(activeChatIframe);
    iframeContainer.appendChild(activeChatIframe);

    const attachedIframe = activeChatIframe;
    chatIframe.applyTheme(attachedIframe, store.getAll());
    chatIframe.startThemeWatcher(attachedIframe, () => store.getAll());
    attachedIframe.addEventListener(
      "load",
      () => {
        if (
          activeChatIframe !== attachedIframe ||
          !attachedIframe.isConnected ||
          (attachedIframe.getAttribute("src") || "") === "about:blank"
        ) {
          return;
        }
        chatIframe.applyTheme(attachedIframe, store.getAll());
        chatIframe.startThemeWatcher(attachedIframe, () => store.getAll());
      },
      { once: true },
    );

    youtube.debugState("attachChatSource:appended", {
      kind: activeChatSourceKind,
      childCount: iframeContainer.childElementCount,
      src: activeChatIframe.getAttribute("src") || activeChatIframe.src || "",
      href: youtube.getIframeHref(activeChatIframe),
      connected: activeChatIframe.isConnected,
    });
    return true;
  }

  function isActiveChatIframeLoaded() {
    const href = youtube.getIframeHref(activeChatIframe);
    return Boolean(
      activeChatIframe?.isConnected &&
        href &&
        !href.includes("about:blank") &&
        youtube.isIframeForCurrentVideo(activeChatIframe, youtube.getVideoId()),
    );
  }

  function detachChatSource() {
    chatIframe.stopThemeWatcher();
    if (!activeChatIframe) return;

    activeChatIframe.removeAttribute("data-yt-overlay-chat");
    if (youtube.isBorrowedSourceKind(activeChatSourceKind)) {
      chatIframe.clearTheme(activeChatIframe);
      const currentSrc = youtube.getIframeHref(activeChatIframe);
      if (currentSrc && !currentSrc.includes("about:blank")) {
        activeChatIframe.setAttribute("data-yt-overlay-stale-src", currentSrc);
      }
      const currentVid =
        activeChatIframe.getAttribute("data-yt-overlay-video") ||
        youtube.getVideoId();
      if (currentVid) {
        activeChatIframe.setAttribute("data-yt-overlay-video", currentVid);
      }
      const restored =
        restoreBorrowedIframe(activeChatIframe) ||
        restoreIframeToNativeHost(activeChatIframe);
      if (!restored) queueRestoreToNativeHost(activeChatIframe, currentVid);
    } else {
      activeChatIframe.removeAttribute("data-yt-overlay-video");
      activeChatIframe.removeAttribute("data-yt-overlay-stale-src");
      if (activeChatIframe._ytOverlayManagedLoad) {
        activeChatIframe.removeEventListener(
          "load",
          activeChatIframe._ytOverlayManagedLoad,
        );
        delete activeChatIframe._ytOverlayManagedLoad;
      }
      if (activeChatIframe._ytOverlayManagedError) {
        activeChatIframe.removeEventListener(
          "error",
          activeChatIframe._ytOverlayManagedError,
        );
        delete activeChatIframe._ytOverlayManagedError;
      }
      try {
        activeChatIframe.src = "about:blank";
      } catch {}
      activeChatIframe.remove();
    }

    activeChatIframe = null;
    activeChatSourceKind = null;
  }

  function ensureActiveChatTheme() {
    const target =
      activeChatIframe ||
      document.querySelector(
        "#chat-iframe-container iframe, iframe[data-yt-overlay-chat='true']",
      );
    if (!target || !target.isConnected) return false;
    return chatIframe.applyTheme(target, store.getAll());
  }

  function setVisible(
    nextVisible,
    overlayChatContainer,
    iframeContainer,
    toggleButton,
    options = {},
  ) {
    const persist = options.persist !== false;
    isOverlayVisible = Boolean(nextVisible);
    youtube.debugState("setOverlayVisible", () => ({
      visible: isOverlayVisible,
      persist,
      videoId: youtube.getVideoId(),
      mode: youtube.detectChatMode(activeChatIframe),
    }));
    overlayChatContainer.style.display = isOverlayVisible ? "block" : "none";
    overlayChatContainer.classList.toggle("show", isOverlayVisible);
    toggleButton.title = isOverlayVisible
      ? "Hide chat overlay"
      : "Show chat overlay";
    updateToggleButtonIcon(toggleButton, isOverlayVisible);
    syncLockButton();

    if (isOverlayVisible) {
      attachChatSource(iframeContainer);
      ensureActiveChatTheme();
    } else {
      detachChatSource();
    }

    if (persist) {
      store.set("visible", isOverlayVisible);
    }
  }

  function toggle(overlayChatContainer, iframeContainer, toggleButton) {
    setVisible(
      !isOverlayVisible,
      overlayChatContainer,
      iframeContainer,
      toggleButton,
      { persist: true },
    );
  }

  function isVisible() {
    return isOverlayVisible;
  }

  function cleanup() {
    detachChatSource();

    if (unsubscribeStore) {
      unsubscribeStore();
      unsubscribeStore = null;
    }
    if (cleanupSettings) {
      cleanupSettings();
      cleanupSettings = null;
    }

    const existingOverlays = document.querySelectorAll(
      "#overlay-chat-container",
    );
    const existingToggleButtons = document.querySelectorAll(
      "#toggle-chat-overlay",
    );
    const existingLockButtons = document.querySelectorAll("#lock-chat-overlay");
    for (const overlayEl of existingOverlays) {
      overlayEl.remove();
    }
    for (const button of existingToggleButtons) {
      button.remove();
    }
    for (const button of existingLockButtons) {
      button.remove();
    }
    activeLockButton = null;
    activeSettingsPanel = null;
    isOverlayVisible = false;
  }

  root.overlay = {
    createOverlay,
    createToggleButton,
    createLockButton,
    syncLockButton,
    setVisible,
    toggle,
    attachChatSource,
    detachChatSource,
    isVisible,
    isActiveChatIframeLoaded,
    shouldUpgradeToNativeChat,
    ensureActiveChatTheme,
    cleanup,
  };
})();
