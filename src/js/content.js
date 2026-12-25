(() => {
  if (window.top !== window) return;

  const root = globalThis.YTOverlay;
  if (!root) return;
  const { store, youtube, ui, theaterLayout, overlay } = root;
  if (!store || !youtube || !ui || !theaterLayout || !overlay) return;

  let videoPlayer;
  let overlayChatContainer;
  let chatIframeContainer;
  let toggleButton;
  let lockButton;
  let keyboardShortcutListener;
  let fullscreenChangeListener;
  let messageListener;
  let urlObserver;
  let urlObserverTargets = [];
  let visibilityChangeListener;
  let injectionInterval;
  let injectionTimeout;
  let lifecycleInterval;
  let attachRetryInterval;
  let playerFullscreenObserver;
  let watchModeObserver;
  let nativeTheaterLayoutController = null;
  let unsubscribeStore = null;
  let lastUrl = location.href;
  let currentVideoId = youtube.getVideoId();

  const extApi = globalThis.browser || globalThis.chrome || null;

  function removeDuplicateOverlays() {
    const overlays = Array.from(
      document.querySelectorAll("#overlay-chat-container"),
    );
    const toggles = Array.from(
      document.querySelectorAll("#toggle-chat-overlay"),
    );
    const locks = Array.from(document.querySelectorAll("#lock-chat-overlay"));

    const hasTrackedMismatch =
      overlays.length > 0 &&
      overlayChatContainer &&
      overlays[0] !== overlayChatContainer;
    if (hasTrackedMismatch) {
      overlay.cleanup();
      overlayChatContainer = null;
      chatIframeContainer = null;
      toggleButton = null;
      lockButton = null;
      return;
    }

    for (const extraOverlay of overlays.slice(1)) {
      extraOverlay.remove();
    }
    for (const extraToggle of toggles.slice(1)) {
      extraToggle.remove();
    }
    for (const extraLock of locks.slice(1)) {
      extraLock.remove();
    }

    overlayChatContainer = overlays[0] || null;
    toggleButton = toggles[0] || null;
    lockButton = locks[0] || null;
    chatIframeContainer =
      overlayChatContainer?.querySelector("#chat-iframe-container") || null;
  }

  function cleanupOverlayEventListeners() {
    clearInterval(attachRetryInterval);
    attachRetryInterval = null;

    if (keyboardShortcutListener) {
      document.removeEventListener("keydown", keyboardShortcutListener);
      keyboardShortcutListener = null;
    }
  }

  function removeOverlayDom() {
    document.documentElement.removeAttribute("data-yt-overlay-theater-active");
    cleanupOverlayEventListeners();
    overlay.cleanup();
    overlayChatContainer = null;
    chatIframeContainer = null;
    toggleButton = null;
    lockButton = null;
  }

  function ensureOverlayConnected() {
    if (
      overlayChatContainer?.isConnected &&
      !chatIframeContainer?.isConnected
    ) {
      let existingContainer = overlayChatContainer.querySelector(
        "#chat-iframe-container",
      );
      if (!existingContainer) {
        existingContainer = document.createElement("div");
        existingContainer.id = "chat-iframe-container";
        const resizeHandle =
          overlayChatContainer.querySelector("#resize-handle");
        overlayChatContainer.insertBefore(
          existingContainer,
          resizeHandle || null,
        );
        youtube.debugState("ensureOverlayConnected:rebuilt iframe container", {
          overlayConnected: overlayChatContainer.isConnected,
          childCount: overlayChatContainer.childElementCount,
        });
      }
      chatIframeContainer = existingContainer;
    }

    if (
      overlayChatContainer?.isConnected &&
      chatIframeContainer?.isConnected &&
      toggleButton?.isConnected
    ) {
      return true;
    }

    const currentPlayer = youtube.getVideoPlayer();
    if (!currentPlayer) return false;
    videoPlayer = currentPlayer;

    if (overlayChatContainer && !overlayChatContainer.isConnected) {
      currentPlayer.appendChild(overlayChatContainer);
    }
    if (toggleButton && !toggleButton.isConnected) {
      currentPlayer.appendChild(toggleButton);
    }
    if (lockButton && !lockButton.isConnected) {
      currentPlayer.appendChild(lockButton);
    }

    overlayChatContainer =
      document.getElementById("overlay-chat-container") || overlayChatContainer;
    if (overlayChatContainer && !chatIframeContainer?.isConnected) {
      chatIframeContainer =
        overlayChatContainer.querySelector("#chat-iframe-container") ||
        chatIframeContainer;
    }
    toggleButton =
      document.getElementById("toggle-chat-overlay") || toggleButton;
    lockButton = document.getElementById("lock-chat-overlay") || lockButton;

    const connected = Boolean(
      overlayChatContainer?.isConnected &&
        chatIframeContainer?.isConnected &&
        toggleButton?.isConnected,
    );
    youtube.debugState("ensureOverlayConnected", {
      connected,
      overlayConnected: Boolean(overlayChatContainer?.isConnected),
      iframeContainerConnected: Boolean(chatIframeContainer?.isConnected),
      toggleConnected: Boolean(toggleButton?.isConnected),
      playerConnected: Boolean(currentPlayer?.isConnected),
    });
    return connected;
  }

  function startAttachRetry() {
    if (
      attachRetryInterval ||
      !overlay.isVisible() ||
      !chatIframeContainer ||
      overlay.isActiveChatIframeLoaded()
    ) {
      return;
    }
    const startedAt = Date.now();
    youtube.debugState("startAttachRetry", () => ({
      videoId: youtube.getVideoId(),
      mode: youtube.detectChatMode(),
    }));
    attachRetryInterval = setInterval(() => {
      if (!overlay.isVisible() || !chatIframeContainer) {
        clearInterval(attachRetryInterval);
        attachRetryInterval = null;
        return;
      }
      if (!ensureOverlayConnected()) {
        youtube.debugState("attachRetry:overlay unavailable", {
          videoId: youtube.getVideoId(),
        });
        clearInterval(attachRetryInterval);
        attachRetryInterval = null;
        return;
      }
      overlay.attachChatSource(chatIframeContainer);
      overlay.ensureActiveChatTheme();
      youtube.debugState("attachRetry:tick", {
        loaded: overlay.isActiveChatIframeLoaded(),
        elapsed: Date.now() - startedAt,
        iframeCount: chatIframeContainer.childElementCount,
      });
      if (
        overlay.isActiveChatIframeLoaded() ||
        Date.now() - startedAt >= 120000
      ) {
        clearInterval(attachRetryInterval);
        attachRetryInterval = null;
      }
    }, 1000);
  }

  function handleFullscreenChange() {
    removeDuplicateOverlays();

    const theaterEnabled = store.get("theaterMode");
    const isTheaterActive = Boolean(
      youtube.isTheater() &&
        !youtube.isFullscreen() &&
        theaterEnabled &&
        youtube.hasChatSource(),
    );
    const prevTheaterActive = document.documentElement.hasAttribute(
      "data-yt-overlay-theater-active",
    );
    if (isTheaterActive) {
      document.documentElement.removeAttribute("data-yt-native-theater-normal");
    }
    document.documentElement.toggleAttribute(
      "data-yt-overlay-theater-active",
      isTheaterActive,
    );
    if (isTheaterActive !== prevTheaterActive) {
      try {
        window.dispatchEvent(new Event("resize"));
      } catch {}
    }

    if (nativeTheaterLayoutController) {
      nativeTheaterLayoutController.scheduleUpdate();
    }

    if (!youtube.isOverlayActiveView(theaterEnabled)) {
      removeOverlayDom();
      return;
    }

    if (!overlayChatContainer || !toggleButton) {
      injectLiveChatOverlay();
      return;
    }

    ensureOverlayConnected();
    if (!videoPlayer || !overlayChatContainer || !toggleButton) return;

    const canShowToggle = youtube.hasChatSource();
    youtube.debugState("handleFullscreenChange", () => ({
      fullscreen: youtube.isFullscreen(),
      theater: youtube.isTheater(),
      canShowToggle,
      mode: youtube.detectChatMode(),
      videoId: youtube.getVideoId(),
      savedVisible: store.get("visible"),
    }));
    toggleButton.style.display = canShowToggle ? "flex" : "none";
    toggleButton.classList.toggle("show", canShowToggle);

    if (!canShowToggle) {
      if (overlay.isVisible()) {
        overlay.setVisible(
          false,
          overlayChatContainer,
          chatIframeContainer,
          toggleButton,
          { persist: false },
        );
      }
      overlay.syncLockButton(lockButton);
      return;
    }

    if (store.get("visible") && !overlay.isVisible()) {
      overlay.setVisible(
        true,
        overlayChatContainer,
        chatIframeContainer,
        toggleButton,
        { persist: false },
      );
    }
    if (overlay.isVisible() && !overlay.isActiveChatIframeLoaded()) {
      startAttachRetry();
    }
    if (overlay.isVisible()) {
      overlay.ensureActiveChatTheme();
    }
    overlay.syncLockButton(lockButton);
  }

  function cleanupAllListeners() {
    clearInterval(injectionInterval);
    injectionInterval = null;
    clearTimeout(injectionTimeout);
    injectionTimeout = null;
    clearInterval(lifecycleInterval);
    lifecycleInterval = null;
    clearInterval(attachRetryInterval);
    attachRetryInterval = null;

    if (messageListener && extApi?.runtime?.onMessage) {
      extApi.runtime.onMessage.removeListener(messageListener);
      messageListener = null;
    }

    if (unsubscribeStore) {
      unsubscribeStore();
      unsubscribeStore = null;
    }

    document.removeEventListener("yt-navigate-start", onNavigateStart);
    document.removeEventListener("yt-navigate-finish", onNavigateFinish);
    document.removeEventListener("yt-page-data-updated", onPageDataUpdated);
    window.removeEventListener("popstate", onPopState);

    cleanupOverlayEventListeners();
    if (fullscreenChangeListener) {
      document.removeEventListener(
        "fullscreenchange",
        fullscreenChangeListener,
      );
      fullscreenChangeListener = null;
    }
    if (visibilityChangeListener) {
      document.removeEventListener(
        "visibilitychange",
        visibilityChangeListener,
      );
      visibilityChangeListener = null;
    }
    if (urlObserver) {
      urlObserver.disconnect();
      urlObserver = null;
      urlObserverTargets = [];
    }
    if (playerFullscreenObserver) {
      playerFullscreenObserver.disconnect();
      playerFullscreenObserver = null;
    }
    if (watchModeObserver) {
      watchModeObserver.disconnect();
      watchModeObserver = null;
    }
    if (nativeTheaterLayoutController) {
      nativeTheaterLayoutController.destroy();
      nativeTheaterLayoutController = null;
    }

    removeOverlayDom();
  }

  function injectLiveChatOverlay() {
    if (!youtube.isOverlayActiveView(store.get("theaterMode"))) return false;

    removeDuplicateOverlays();
    const existingOverlay = document.getElementById("overlay-chat-container");
    const existingToggle = document.getElementById("toggle-chat-overlay");
    if (existingOverlay && existingToggle) {
      overlayChatContainer = existingOverlay;
      chatIframeContainer =
        document.getElementById("chat-iframe-container") || chatIframeContainer;
      toggleButton = existingToggle;
      lockButton = document.getElementById("lock-chat-overlay") || lockButton;
      videoPlayer = youtube.getVideoPlayer() || videoPlayer;
      youtube.debugState("injectLiveChatOverlay:reuse existing", {
        overlayConnected: Boolean(overlayChatContainer?.isConnected),
        iframeContainerConnected: Boolean(chatIframeContainer?.isConnected),
        toggleConnected: Boolean(toggleButton?.isConnected),
      });
      handleFullscreenChange();
      return true;
    }

    removeOverlayDom();

    videoPlayer = youtube.getVideoPlayer();
    youtube.debugState("injectLiveChatOverlay:start", () => ({
      hasVideoPlayer: Boolean(videoPlayer),
      videoId: youtube.getVideoId(),
      mode: youtube.detectChatMode(),
      url: location.href,
    }));
    if (!videoPlayer || !youtube.getVideoId()) {
      return false;
    }

    try {
      const created = overlay.createOverlay(videoPlayer);
      overlayChatContainer = created.container;
      chatIframeContainer = created.iframeContainer;

      toggleButton = overlay.createToggleButton(videoPlayer, () => {
        overlay.toggle(overlayChatContainer, chatIframeContainer, toggleButton);
      });
      lockButton = overlay.createLockButton(videoPlayer, () => {
        store.set("clickThrough", !store.get("clickThrough"));
      });

      keyboardShortcutListener = (event) => {
        if (!event.altKey) return;
        const key = event.key.toLowerCase();
        if (
          key === "c" &&
          youtube.isOverlayActiveView(store.get("theaterMode")) &&
          youtube.hasChatSource()
        ) {
          overlay.toggle(
            overlayChatContainer,
            chatIframeContainer,
            toggleButton,
          );
        } else if (
          key === "l" &&
          youtube.isOverlayActiveView(store.get("theaterMode")) &&
          youtube.hasChatSource() &&
          overlay.isVisible()
        ) {
          event.preventDefault();
          store.set("clickThrough", !store.get("clickThrough"));
        }
      };
      document.addEventListener("keydown", keyboardShortcutListener);

      handleFullscreenChange();
      setupUrlObserver();
      youtube.debugState("injectLiveChatOverlay:done", {
        overlayConnected: overlayChatContainer.isConnected,
        iframeContainerConnected: chatIframeContainer.isConnected,
        toggleConnected: toggleButton.isConnected,
      });
      return true;
    } catch (error) {
      console.error("Full injection error:", error);
      return false;
    }
  }

  function attemptChatDetection() {
    if (!youtube.getVideoPlayer() || !youtube.getVideoId()) return false;
    const vid = youtube.getVideoId();
    if (currentVideoId && vid !== currentVideoId) {
      handleVideoChange(vid);
      return true;
    }
    const existingOverlay = document.getElementById("overlay-chat-container");
    if (existingOverlay) {
      ensureOverlayConnected();
      handleFullscreenChange();
      return true;
    }
    return injectLiveChatOverlay();
  }

  function startInjection() {
    if (!youtube.isOverlayActiveView(store.get("theaterMode"))) {
      removeOverlayDom();
      return;
    }

    if (injectLiveChatOverlay()) return;
    if (injectionInterval) return;

    injectionInterval = setInterval(() => {
      if (attemptChatDetection()) {
        clearInterval(injectionInterval);
        injectionInterval = null;
        clearTimeout(injectionTimeout);
        injectionTimeout = null;
      }
    }, 1000);

    clearTimeout(injectionTimeout);
    injectionTimeout = setTimeout(() => {
      injectionTimeout = null;
      if (injectionInterval) {
        clearInterval(injectionInterval);
        injectionInterval = null;
      }
    }, 120000);
  }

  function setupPlayerFullscreenObserver() {
    const player =
      videoPlayer && videoPlayer.isConnected
        ? videoPlayer
        : youtube.getVideoPlayer();
    if (!player || playerFullscreenObserver) return;

    videoPlayer = player;
    playerFullscreenObserver = new MutationObserver(handleFullscreenChange);
    playerFullscreenObserver.observe(player, {
      attributes: true,
      attributeFilter: ["class"],
    });
    handleFullscreenChange();
  }

  function setupWatchModeObserver() {
    const watch = document.querySelector("ytd-watch-flexy, ytd-watch-grid");
    if (!watch || watchModeObserver) return;

    watchModeObserver = new MutationObserver(handleFullscreenChange);
    watchModeObserver.observe(watch, {
      attributes: true,
      attributeFilter: ["theater", "fullscreen"],
    });
  }

  function handleVideoChange(newVid) {
    if (!newVid || newVid === currentVideoId) return false;
    const oldVid = currentVideoId;
    currentVideoId = newVid;
    lastUrl = location.href;

    youtube.invalidateSignalCache();
    if (oldVid) {
      youtube.markChatIframesStale(oldVid);
    }

    removeOverlayDom();

    if (playerFullscreenObserver) {
      playerFullscreenObserver.disconnect();
      playerFullscreenObserver = null;
    }
    setupPlayerFullscreenObserver();

    if (youtube.isOverlayActiveView(store.get("theaterMode"))) {
      startInjection();
    }
    if (nativeTheaterLayoutController) {
      nativeTheaterLayoutController.scheduleUpdate();
    }
    return true;
  }

  function getUrlObserverTargets() {
    const scoped = Array.from(
      document.querySelectorAll(
        "#secondary, #chat-container, #panels-full-bleed-container",
      ),
    );
    if (scoped.length > 0) return scoped;
    return document.body ? [document.body] : [];
  }

  function setupUrlObserver() {
    const nextTargets = getUrlObserverTargets();
    const isSameTargets =
      urlObserver &&
      nextTargets.length === urlObserverTargets.length &&
      nextTargets.every((el, idx) => el === urlObserverTargets[idx]);
    if (isSameTargets) return;

    if (urlObserver) urlObserver.disconnect();
    urlObserverTargets = nextTargets;
    if (nextTargets.length === 0) {
      urlObserver = null;
      return;
    }

    const callback = ui.debounce((mutations) => {
      const newVid = youtube.getVideoId();
      if (newVid && newVid !== currentVideoId) {
        handleVideoChange(newVid);
        return;
      }
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        if (newVid) handleVideoChange(newVid);
        return;
      }

      if (!youtube.isOverlayActiveView(store.get("theaterMode")) || !mutations)
        return;
      let hasRelevantChanges = false;
      for (const mutation of mutations) {
        const addedNodes = mutation.addedNodes;
        if (!addedNodes || addedNodes.length === 0) continue;
        for (const node of addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (
            node.id === "chat" ||
            node.id === "chatframe" ||
            node.matches?.(
              'iframe[src*="live_chat"], ytd-live-chat-frame, #chat-container, #secondary',
            ) ||
            node.querySelector?.(
              'iframe[src*="live_chat"], ytd-live-chat-frame, #chat-container, #secondary',
            )
          ) {
            hasRelevantChanges = true;
            break;
          }
        }
        if (hasRelevantChanges) break;
      }

      if (hasRelevantChanges) {
        attemptChatDetection();
      }
    }, 250);

    urlObserver = new MutationObserver(callback);
    for (const target of nextTargets) {
      urlObserver.observe(target, { childList: true, subtree: true });
    }
  }

  function initializeLifecycle() {
    if (!messageListener && extApi?.runtime?.onMessage) {
      messageListener = (message, _sender, sendResponse) => {
        if (message?.type === "TOGGLE_OVERLAY") {
          if (
            !overlayChatContainer ||
            !chatIframeContainer ||
            !toggleButton ||
            !youtube.isOverlayActiveView(store.get("theaterMode"))
          ) {
            sendResponse({ success: false, reason: "inactive_view" });
            return true;
          }
          overlay.toggle(
            overlayChatContainer,
            chatIframeContainer,
            toggleButton,
          );
          sendResponse({ success: true });
          return true;
        }
        sendResponse({ error: "unknown_type" });
        return true;
      };
      extApi.runtime.onMessage.addListener(messageListener);
    }

    if (!unsubscribeStore) {
      unsubscribeStore = store.subscribe((key) => {
        if (key === "theaterMode") {
          handleFullscreenChange();
        }
      });
    }

    if (!fullscreenChangeListener) {
      fullscreenChangeListener = handleFullscreenChange;
      document.addEventListener("fullscreenchange", fullscreenChangeListener, {
        passive: true,
      });
    }

    setupPlayerFullscreenObserver();
    setupWatchModeObserver();
    setupUrlObserver();

    if (!nativeTheaterLayoutController) {
      nativeTheaterLayoutController = theaterLayout.createController({
        target: "normal",
      });
      nativeTheaterLayoutController.init();
    }

    function lifecycleTick() {
      const newVid = youtube.getVideoId();
      if (newVid && newVid !== currentVideoId) {
        handleVideoChange(newVid);
        return;
      }
      setupPlayerFullscreenObserver();
      setupWatchModeObserver();
      setupUrlObserver();
      if (!youtube.isOverlayActiveView(store.get("theaterMode"))) {
        if (overlayChatContainer?.isConnected) {
          removeOverlayDom();
        }
        return;
      }

      if (
        !overlayChatContainer ||
        !overlayChatContainer.isConnected ||
        !toggleButton ||
        !toggleButton.isConnected
      ) {
        startInjection();
        return;
      }

      if (chatIframeContainer && overlay.shouldUpgradeToNativeChat()) {
        overlay.attachChatSource(chatIframeContainer);
      }
    }

    function startLifecycleInterval() {
      if (lifecycleInterval || document.hidden) return;
      lifecycleInterval = setInterval(lifecycleTick, 1000);
    }

    function stopLifecycleInterval() {
      clearInterval(lifecycleInterval);
      lifecycleInterval = null;
    }

    if (!visibilityChangeListener) {
      visibilityChangeListener = () => {
        if (document.hidden) {
          stopLifecycleInterval();
        } else {
          lifecycleTick();
          startLifecycleInterval();
        }
      };
      document.addEventListener("visibilitychange", visibilityChangeListener, {
        passive: true,
      });
    }

    startLifecycleInterval();
  }

  if (document.readyState === "complete") {
    initializeLifecycle();
  } else {
    window.addEventListener("load", initializeLifecycle, { once: true });
  }

  function onNavigateStart() {
    youtube.invalidateSignalCache();
    const oldVid = currentVideoId || youtube.getVideoId();
    if (oldVid) {
      youtube.markChatIframesStale(oldVid);
    }
    removeOverlayDom();
  }

  function onNavigateFinish() {
    handleVideoChange(youtube.getVideoId());
  }

  function onPageDataUpdated() {
    handleVideoChange(youtube.getVideoId());
  }

  function onPopState() {
    handleVideoChange(youtube.getVideoId());
  }

  document.addEventListener("yt-navigate-start", onNavigateStart);
  document.addEventListener("yt-navigate-finish", onNavigateFinish);
  document.addEventListener("yt-page-data-updated", onPageDataUpdated);
  window.addEventListener("popstate", onPopState);

  window.addEventListener("unload", cleanupAllListeners);
})();
