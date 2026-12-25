(() => {
  globalThis.YTOverlay = globalThis.YTOverlay || {};
  const root = globalThis.YTOverlay;

  // Never logs unless explicitly enabled, but callers still evaluate their
  // arguments. Anything expensive (detectChatMode() costs up to ~3 ms) must be
  // passed as a thunk so a disabled logger costs nothing.
  const debugLoggingEnabled = false;

  function debugState(message, data) {
    if (!debugLoggingEnabled) return;
    try {
      console.debug(
        "[yt-overlay]",
        message,
        typeof data === "function" ? data() : data,
      );
    } catch {}
  }

  // Page-signal verdicts (live vs replay) are derived from data that cannot
  // change without a navigation: inline <script> text (~1.6 MB on a watch page),
  // ytInitialPlayerResponse and metadata markup. Cache briefly, keyed by
  // video + URL so SPA navigations still force a refresh.
  const SIGNAL_CACHE_TTL_MS = 1000;
  let signalCache = null;
  let signalCacheKey = "";
  let signalCacheAt = 0;

  function invalidateSignalCache() {
    signalCache = null;
    signalCacheKey = "";
    signalCacheAt = 0;
  }

  function getCachedSignal(name, compute) {
    const key = `${getVideoId() || ""}@${window.location.href}`;
    const now = Date.now();
    if (
      !signalCache ||
      signalCacheKey !== key ||
      now - signalCacheAt > SIGNAL_CACHE_TTL_MS
    ) {
      signalCache = {};
      signalCacheKey = key;
      signalCacheAt = now;
    }
    if (name in signalCache) return signalCache[name];
    const value = compute();
    signalCache[name] = value;
    return value;
  }

  function getVideoPlayer() {
    return (
      document.querySelector(".html5-video-player") ||
      document.querySelector("#movie_player") ||
      document.querySelector("ytd-player") ||
      document.querySelector(".ytd-player")
    );
  }

  function isFullscreen() {
    const player = getVideoPlayer();
    const isPlayerFs = Boolean(
      player?.classList?.contains("ytp-fullscreen") ||
        document.querySelector(
          ".html5-video-player.ytp-fullscreen, #movie_player.ytp-fullscreen",
        ),
    );
    const fsEl =
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement;
    const isDocFs = Boolean(
      fsEl &&
        player &&
        (player === fsEl || player.contains(fsEl) || fsEl.contains(player)),
    );
    return isPlayerFs || isDocFs;
  }

  function isTheater() {
    const watch = document.querySelector("ytd-watch-flexy, ytd-watch-grid");
    return Boolean(watch && watch.hasAttribute("theater"));
  }

  function isOverlayActiveView(theaterModeEnabled = true) {
    if (isFullscreen()) return true;
    if (theaterModeEnabled && isTheater()) return true;
    return false;
  }

  function isDarkMode() {
    try {
      return (
        document.documentElement.hasAttribute("dark") ||
        document.documentElement.getAttribute("data-theme") === "dark" ||
        window.location.search.includes("dark_theme=true") ||
        Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches)
      );
    } catch {
      return false;
    }
  }

  function getLiveChatIframe() {
    return (
      document.querySelector("#chatframe") ||
      document.querySelector(
        "ytd-live-chat-frame iframe.ytd-live-chat-frame",
      ) ||
      document.querySelector("ytd-live-chat-frame iframe") ||
      document.querySelector('iframe[src*="live_chat"]')
    );
  }

  function getIframeHref(iframe) {
    if (!iframe) return "";
    try {
      const docHref = iframe.contentDocument?.location?.href || "";
      if (docHref && !docHref.includes("about:blank")) return docHref;
    } catch {}
    return iframe.getAttribute("src") || iframe.src || "";
  }

  function isReplayChatIframe(iframe) {
    return getIframeHref(iframe).includes("/live_chat_replay");
  }

  function isLiveChatIframe(iframe) {
    const href = getIframeHref(iframe);
    return href.includes("/live_chat") && !href.includes("/live_chat_replay");
  }

  function getIframeVideoId(iframe) {
    if (!iframe) return null;
    const href = getIframeHref(iframe);
    if (href) {
      try {
        const v = new URL(href, window.location.origin).searchParams.get("v");
        if (v) return v;
      } catch {}
    }
    try {
      const win = iframe.contentWindow;
      const winVideoId =
        win?.ytcfg?.get?.("VIDEO_ID") || win?.ytcfg?.data_?.VIDEO_ID;
      if (typeof winVideoId === "string" && winVideoId) return winVideoId;
    } catch {}
    const tagged = iframe.getAttribute("data-yt-overlay-video");
    if (tagged) return tagged;
    return null;
  }

  function markChatIframesStale(oldVideoId) {
    if (!oldVideoId) return;
    const iframes = document.querySelectorAll(
      'iframe#chatframe, ytd-live-chat-frame iframe, iframe[src*="live_chat"], iframe[data-yt-overlay-chat="true"]',
    );
    for (const iframe of iframes) {
      if (iframe.getAttribute("data-yt-overlay-owned") === "true") {
        try {
          iframe.src = "about:blank";
        } catch {}
        iframe.remove();
        continue;
      }
      iframe.setAttribute("data-yt-overlay-video", oldVideoId);
      const href = getIframeHref(iframe);
      if (href && !href.includes("about:blank")) {
        iframe.setAttribute("data-yt-overlay-stale-src", href);
      }
    }
  }

  function getPageContinuation() {
    try {
      const host = document.querySelector("ytd-live-chat-frame");
      const hostCont =
        host?.data?.liveChatRenderer?.continuations?.[0]?.reloadContinuationData
          ?.continuation;
      if (hostCont) return hostCont;
    } catch {}
    try {
      const flexy = document.querySelector("ytd-watch-flexy, ytd-watch-grid");
      const flexyCont =
        flexy?.data?.contents?.twoColumnWatchNextResults?.conversationBar
          ?.liveChatRenderer?.continuations?.[0]?.reloadContinuationData
          ?.continuation;
      if (flexyCont) return flexyCont;
    } catch {}
    try {
      const initCont =
        window.ytInitialData?.contents?.twoColumnWatchNextResults
          ?.conversationBar?.liveChatRenderer?.continuations?.[0]
          ?.reloadContinuationData?.continuation;
      if (initCont) return initCont;
    } catch {}
    return null;
  }

  function hasIframeReloadedForNewVideo(iframe, videoId) {
    if (!iframe || !videoId) return false;
    const currentHref = getIframeHref(iframe);
    if (!currentHref || currentHref.includes("about:blank")) return false;

    // Direct match by ?v= query parameter (live chat)
    try {
      const parsed = new URL(currentHref, window.location.origin);
      if (parsed.searchParams.get("v") === videoId) return true;
    } catch {}

    // Check if the current continuation matches page's continuation for new video
    const pageContinuation = getPageContinuation();
    if (pageContinuation && currentHref.includes(pageContinuation)) return true;

    // Check if URL has changed from the recorded stale URL
    const staleSrc = iframe.getAttribute("data-yt-overlay-stale-src");
    if (staleSrc && currentHref !== staleSrc) {
      try {
        const doc = iframe.contentDocument;
        if (doc?.body && doc.body.children.length > 0) {
          return true;
        }
      } catch {}
    }
    return false;
  }

  function checkAndRefreshNativeIframe(iframe, videoId) {
    if (!iframe || !videoId) return false;
    const taggedVideo = iframe.getAttribute("data-yt-overlay-video");
    if (taggedVideo === videoId) {
      return true;
    }
    if (hasIframeReloadedForNewVideo(iframe, videoId)) {
      iframe.setAttribute("data-yt-overlay-video", videoId);
      iframe.removeAttribute("data-yt-overlay-stale-src");
      return true;
    }
    return false;
  }

  function isIframeForCurrentVideo(iframe, videoId) {
    if (!iframe || !videoId) return true;
    if (checkAndRefreshNativeIframe(iframe, videoId)) return true;

    const taggedVideoId = iframe.getAttribute("data-yt-overlay-video");
    if (taggedVideoId) {
      return taggedVideoId === videoId;
    }

    const staleSrc = iframe.getAttribute("data-yt-overlay-stale-src");
    if (staleSrc) {
      const currentHref = getIframeHref(iframe);
      if (!currentHref || currentHref === staleSrc) return false;
    }

    const iframeVideoId = getIframeVideoId(iframe);
    if (iframeVideoId) {
      if (iframeVideoId === videoId) {
        iframe.setAttribute("data-yt-overlay-video", videoId);
        return true;
      }
      return false;
    }

    // Only on fresh initial page load (where it has never been stamped from a previous video)
    if (isReplayChatIframe(iframe) || isLiveChatIframe(iframe)) {
      if (isReplayChatIframe(iframe)) {
        const pageContinuation = getPageContinuation();
        const currentHref = getIframeHref(iframe);
        if (pageContinuation && !currentHref.includes(pageContinuation)) {
          return false;
        }
      }
      iframe.setAttribute("data-yt-overlay-video", videoId);
      return true;
    }

    return false;
  }

  function hasUnavailableChatDocument(iframe) {
    try {
      const doc = iframe?.contentDocument;
      if (!doc?.body) return false;
      if (doc.querySelector("yt-live-chat-unavailable-message-renderer"))
        return true;
      const text = doc.body.textContent?.toLowerCase() || "";
      return (
        text.includes("live chat replay is not available") ||
        text.includes("chat is disabled") ||
        text.includes("live chat is disabled")
      );
    } catch {
      return false;
    }
  }

  function isArchiveChatPlayable(iframe) {
    if (!iframe || !isReplayChatIframe(iframe)) return false;
    if (!isIframeForCurrentVideo(iframe, getVideoId())) return false;
    if (hasUnavailableChatDocument(iframe)) return false;
    try {
      const doc = iframe.contentDocument;
      if (!doc?.body || doc.location.href.includes("about:blank")) {
        return iframe.getAttribute("data-yt-overlay-chat") === "true";
      }
      return Boolean(
        doc.querySelector(
          "yt-live-chat-renderer, yt-live-chat-item-list-renderer, yt-live-chat-app",
        ),
      );
    } catch {
      return true;
    }
  }

  function getMoviePlayerLiveState() {
    const player = document.getElementById("movie_player");
    const data = player?.getVideoData?.();
    const currentVideoId = getVideoId();
    if (currentVideoId && data?.video_id && data.video_id !== currentVideoId) {
      return null;
    }
    if (typeof data?.isLive === "boolean") return data.isLive;
    return null;
  }

  function getInitialPlayerResponseLiveState() {
    try {
      // ytInitialPlayerResponse is written once by the initial page load and is
      // never reassigned on SPA navigation: after changing videos it still
      // describes the previous one. Ignore it then.
      const responseVideoId =
        window.ytInitialPlayerResponse?.videoDetails?.videoId;
      const videoId = getVideoId();
      if (responseVideoId && videoId && responseVideoId !== videoId)
        return null;

      const details =
        window.ytInitialPlayerResponse?.microformat?.playerMicroformatRenderer
          ?.liveBroadcastDetails;
      if (typeof details?.isLiveNow === "boolean") return details.isLiveNow;
      if (
        typeof window.ytInitialPlayerResponse?.videoDetails?.isLive ===
        "boolean"
      ) {
        return window.ytInitialPlayerResponse.videoDetails.isLive;
      }
    } catch {}
    return null;
  }

  function getInlinePlayerResponseLiveState() {
    return getCachedSignal("inlinePlayerResponseLive", () => {
      const videoId = getVideoId();
      const scripts = document.querySelectorAll("script");
      for (const script of scripts) {
        const text = script.textContent || "";
        if (!text.includes("ytInitialPlayerResponse")) continue;
        // Inline scripts belong to the document that was loaded first, so after
        // an SPA navigation they still carry the previous video's verdict.
        if (videoId && !text.includes(videoId)) continue;

        const isLiveNowMatch = text.match(/"isLiveNow":(true|false)/);
        if (isLiveNowMatch?.[1]) return isLiveNowMatch[1] === "true";

        const isLiveMatch = text.match(/"isLive":(true|false)/);
        if (isLiveMatch?.[1]) return isLiveMatch[1] === "true";
      }
      return null;
    });
  }

  function hasReplayContinuationSignal() {
    return getCachedSignal("replayContinuation", () => {
      try {
        const videoId = getVideoId();
        const scripts = document.querySelectorAll("script");
        for (const script of scripts) {
          const text = script.textContent || "";
          if (
            text.includes("liveChatReplayContinuation") ||
            text.includes("Show chat replay") ||
            text.includes("Live chat replay") ||
            text.includes("Top chat replay") ||
            text.includes("チャットのリプレイ")
          ) {
            if (videoId && text.includes("videoId") && !text.includes(videoId))
              continue;
            return true;
          }
        }
      } catch {}
      return false;
    });
  }

  function isLiveBroadcast() {
    const moviePlayerLive = getMoviePlayerLiveState();
    if (moviePlayerLive === true) return true;

    const watchFlexy = document.querySelector("ytd-watch-flexy");
    const watchGrid = document.querySelector("ytd-watch-grid");
    if (
      watchFlexy?.hasAttribute("is-live-now") ||
      watchGrid?.hasAttribute("is-live-now")
    ) {
      return true;
    }

    if (
      document.querySelector(
        ".ytp-time-display.ytp-live, .ytp-live-badge.ytp-live-badge-is-livehead",
      )
    ) {
      return true;
    }

    if (moviePlayerLive === false) return false;

    return getCachedSignal("liveBroadcastFallback", () => {
      const initialLive = getInitialPlayerResponseLiveState();
      if (initialLive !== null) return initialLive;

      const inlineLive = getInlinePlayerResponseLiveState();
      if (inlineLive !== null) return inlineLive;

      return false;
    });
  }

  function hasArchiveReplaySignal() {
    if (isLiveBroadcast()) return false;
    const iframe = getLiveChatIframe();
    if (
      iframe &&
      isIframeForCurrentVideo(iframe, getVideoId()) &&
      isReplayChatIframe(iframe)
    )
      return true;

    return getCachedSignal("archiveReplaySignal", computeArchiveReplaySignal);
  }

  function computeArchiveReplaySignal() {
    if (isLiveBroadcast()) return false;

    const carouselItems = document.querySelectorAll(
      "yt-video-metadata-carousel-view-model",
    );
    for (const item of carouselItems) {
      const text =
        `${item.getAttribute("aria-label") || ""} ${item.innerText || ""}`.toLowerCase();
      if (
        text.includes("chat replay") ||
        text.includes("リプレイ") ||
        text.includes("rekaman live chat") ||
        text.includes("rekaman chat")
      ) {
        return true;
      }
    }

    const replayButtons = document.querySelectorAll(
      'button[aria-label*="chat replay" i], ' +
        'button[aria-label*="Show chat replay" i], ' +
        'button[aria-label*="チャットのリプレイ" i], ' +
        'button[aria-label*="rekaman chat" i]',
    );
    for (const btn of replayButtons) {
      const label = [
        btn.getAttribute("aria-label"),
        btn.getAttribute("title"),
        btn.getAttribute("data-title-no-tooltip"),
        btn.getAttribute("data-tooltip-text"),
        btn.innerText,
      ]
        .join(" ")
        .toLowerCase();
      if (
        label.includes("replay") ||
        label.includes("リプレイ") ||
        label.includes("rekaman")
      ) {
        return true;
      }
    }

    const watchFlexy = document.querySelector("ytd-watch-flexy");
    if (watchFlexy?.hasAttribute("should-stamp-chat")) return true;

    return hasReplayContinuationSignal();
  }

  function isLiveNow() {
    if (isLiveBroadcast()) return true;
    if (hasArchiveReplaySignal()) return false;
    const watchFlexy = document.querySelector("ytd-watch-flexy");
    const watchGrid = document.querySelector("ytd-watch-grid");
    if (
      watchFlexy?.hasAttribute("is-live-now") ||
      watchGrid?.hasAttribute("is-live-now")
    )
      return true;

    const moviePlayerLive = getMoviePlayerLiveState();
    if (moviePlayerLive !== null) return moviePlayerLive;

    const initialPlayerResponseLive = getInitialPlayerResponseLiveState();
    if (initialPlayerResponseLive !== null) return initialPlayerResponseLive;

    const inlinePlayerResponseLive = getInlinePlayerResponseLiveState();
    if (inlinePlayerResponseLive !== null) return inlinePlayerResponseLive;

    return Boolean(
      document.querySelector(
        ".ytp-time-display.ytp-live, .ytp-live-badge.ytp-live-badge-is-livehead",
      ),
    );
  }

  const archiveSidebarOpenSelectors = [
    'yt-video-metadata-carousel-view-model [role="button"]',
    "yt-video-metadata-carousel-view-model button",
    'button[aria-label*="Show chat replay" i]',
    'button[aria-label*="chat replay" i]',
    'button[aria-label*="チャットのリプレイ" i]',
    "ytd-live-chat-frame #show-hide-button button",
    "#chat-container #show-hide-button button",
  ];

  function getButtonLabelText(element) {
    const carouselText =
      element.closest("yt-video-metadata-carousel-view-model")?.innerText || "";
    return `${element.getAttribute("aria-label") || ""} ${element.getAttribute("title") || ""} ${element.getAttribute("data-title-no-tooltip") || ""} ${element.getAttribute("data-tooltip-text") || ""} ${element.innerText || ""} ${carouselText}`.toLowerCase();
  }

  function isChatLabel(label) {
    return (
      label.includes("replay") ||
      label.includes("リプレイ") ||
      label.includes("chat") ||
      label.includes("チャット") ||
      label.includes("open panel") ||
      label.includes("buka panel") ||
      label.includes("rekaman")
    );
  }

  function isElementVisible(element) {
    if (!element || element.hasAttribute("hidden")) return false;
    if (element.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return element.getClientRects().length > 0;
  }

  function resolveClickable(target) {
    if (!target) return null;
    if (target.matches('button, yt-icon-button, [role="button"]'))
      return target;
    return target.querySelector('button, yt-icon-button, [role="button"]');
  }

  function findFirstMatchingControl(selectors, options = {}) {
    const requireVisible = options.requireVisible !== false;
    for (const selector of selectors) {
      const targets = Array.from(document.querySelectorAll(selector));
      for (const target of targets) {
        const clickable = resolveClickable(target);
        if (!clickable) continue;
        if (requireVisible && !isElementVisible(clickable)) continue;
        if (clickable instanceof HTMLButtonElement && clickable.disabled)
          continue;
        if (clickable.getAttribute("aria-disabled") === "true") continue;
        if (
          options.requireChatLabel &&
          !isChatLabel(getButtonLabelText(clickable))
        )
          continue;
        return clickable;
      }
    }
    return null;
  }

  function hasChatFrameShowHideHandler() {
    const host = document.querySelector("ytd-live-chat-frame");
    return typeof host?.onShowHideChat === "function";
  }

  function hasArchiveShowHideSlotContent() {
    const slots = document.querySelectorAll(
      "ytd-live-chat-frame #show-hide-button, #chat-container #show-hide-button",
    );
    for (const slot of slots) {
      if (slot.querySelector('button, yt-icon-button, [role="button"]'))
        return true;
      if ((slot.textContent || "").trim().length > 0) return true;
    }
    return false;
  }

  function hasArchiveNativeOpenControl() {
    if (
      findFirstMatchingControl(archiveSidebarOpenSelectors, {
        requireVisible: true,
      })
    )
      return true;
    if (
      findFirstMatchingControl(archiveSidebarOpenSelectors, {
        requireVisible: false,
      })
    )
      return true;
    return hasChatFrameShowHideHandler() && hasArchiveShowHideSlotContent();
  }

  function isNativeChatMarkedExpanded() {
    const watchFlexy = document.querySelector("ytd-watch-flexy");
    const watchGrid = document.querySelector("ytd-watch-grid");
    return Boolean(
      watchFlexy?.hasAttribute("live-chat-present-and-expanded") ||
        watchGrid?.hasAttribute("live-chat-present-and-expanded"),
    );
  }

  function isNativeChatHostVisible() {
    const host = document.querySelector("ytd-live-chat-frame");
    if (!host) return false;
    if (
      host.hasAttribute("hidden") ||
      host.getAttribute("aria-hidden") === "true"
    )
      return false;
    const style = window.getComputedStyle(host);
    return style.display !== "none" && style.visibility !== "hidden";
  }

  function isNativeChatIframeBlank() {
    const href = getIframeHref(getLiveChatIframe());
    return !href || href.includes("about:blank");
  }

  function tryInvokeChatFrameShowHide() {
    const host = document.querySelector("ytd-live-chat-frame");
    if (!host) return false;
    if (typeof host.onShowHideChat === "function") {
      host.onShowHideChat();
      return true;
    }
    if (host.collapsed === true) {
      host.collapsed = false;
      return true;
    }
    return false;
  }

  function clickFirstMatchingSelector(selectors, options = {}) {
    const target = findFirstMatchingControl(selectors, options);
    if (!target) return false;
    target.click();
    return true;
  }

  function openArchiveNativeChatPanel() {
    if (isLiveBroadcast() || isLiveNow()) return false;
    const host = document.querySelector("ytd-live-chat-frame");
    const isFrameCollapsed =
      host?.collapsed === true ||
      (host && window.getComputedStyle(host).display === "none");
    const currentIframe = getLiveChatIframe();
    const isFrameValidForCurrent =
      currentIframe && isIframeForCurrentVideo(currentIframe, getVideoId());
    if (
      !isFrameCollapsed &&
      isNativeChatMarkedExpanded() &&
      isFrameValidForCurrent &&
      !isNativeChatIframeBlank() &&
      isNativeChatHostVisible()
    ) {
      return false;
    }

    if (
      clickFirstMatchingSelector(archiveSidebarOpenSelectors, {
        requireChatLabel: true,
        requireVisible: true,
      })
    )
      return true;
    if (
      clickFirstMatchingSelector(archiveSidebarOpenSelectors, {
        requireChatLabel: true,
        requireVisible: false,
      })
    )
      return true;
    return tryInvokeChatFrameShowHide();
  }

  function isReusableLiveChatIframe(iframe, videoId) {
    if (!iframe) return false;
    if (iframe.getAttribute("data-yt-overlay-owned") === "true") return false;
    if (!isIframeForCurrentVideo(iframe, videoId)) return false;
    if (hasUnavailableChatDocument(iframe)) return false;
    if (!isLiveChatIframe(iframe)) return false;
    return Boolean(
      iframe.id === "chatframe" || iframe.closest("ytd-live-chat-frame"),
    );
  }

  function findNativeLiveChatIframe(currentIframe) {
    const candidates = document.querySelectorAll(
      'iframe#chatframe, ytd-live-chat-frame iframe, iframe[src*="live_chat"]',
    );
    const videoId = getVideoId();
    let fallback = null;
    for (const candidate of candidates) {
      if (!isReusableLiveChatIframe(candidate, videoId)) continue;
      if (candidate === currentIframe) return candidate;
      if (!fallback) fallback = candidate;
    }
    return fallback;
  }

  function isBorrowedSourceKind(kind) {
    return kind === "archive_borrow" || kind === "native_borrow";
  }

  function resolveLiveChatSource(currentIframe) {
    const videoId = getVideoId();
    if (!videoId) return null;
    if (!isLiveNow()) return null;

    const borrowable = findNativeLiveChatIframe(currentIframe);
    if (borrowable) {
      return { kind: "native_borrow", iframe: borrowable };
    }
    const url = new URL("https://www.youtube.com/live_chat");
    url.searchParams.set("v", videoId);
    if (isDarkMode()) {
      url.searchParams.set("dark_theme", "true");
    }
    return { kind: "live_direct", url: url.toString(), videoId };
  }

  function resolveArchiveChatSource(currentIframe) {
    const videoId = getVideoId();
    const nativeIframe = getLiveChatIframe() || currentIframe;
    if (!nativeIframe) return null;
    if (nativeIframe.getAttribute("data-yt-overlay-owned") === "true")
      return null;
    if (!isIframeForCurrentVideo(nativeIframe, videoId)) return null;
    if (
      nativeIframe === currentIframe &&
      currentIframe?.getAttribute("data-yt-overlay-chat") === "true"
    ) {
      if (isReplayChatIframe(currentIframe)) {
        return { kind: "archive_borrow", iframe: currentIframe };
      }
    }
    if (!isArchiveChatPlayable(nativeIframe)) return null;
    return { kind: "archive_borrow", iframe: nativeIframe };
  }

  function detectChatMode(currentIframe) {
    const videoId = getVideoId();
    if (!videoId) return "none";

    const liveNow = isLiveNow();
    const iframe = currentIframe || getLiveChatIframe();
    if (iframe && isIframeForCurrentVideo(iframe, videoId)) {
      if (isReplayChatIframe(iframe)) {
        if (!liveNow) return "archive";
      } else if (
        isLiveChatIframe(iframe) ||
        iframe.getAttribute("data-yt-overlay-owned") === "true"
      ) {
        if (getMoviePlayerLiveState() !== false) return "live";
      }
    }
    if (liveNow) return "live";
    if (resolveArchiveChatSource(currentIframe)) return "archive";
    if (hasArchiveReplaySignal()) return "archive";
    if (hasArchiveNativeOpenControl()) {
      const isLive = getMoviePlayerLiveState();
      if (isLive === false && hasArchiveReplaySignal()) return "archive";
      if (isLive === true) return "live";
    }
    if (resolveLiveChatSource(currentIframe)) return "live";
    return "none";
  }

  function hasChatSource(currentIframe) {
    const mode = detectChatMode(currentIframe);
    return mode === "live" || mode === "archive";
  }

  function getVideoId() {
    try {
      const url = new URL(window.location.href);
      const queryId = url.searchParams.get("v");
      if (queryId) return queryId;
      const liveMatch = url.pathname.match(/\/live\/([a-zA-Z0-9_-]+)/);
      if (liveMatch?.[1]) return liveMatch[1];
    } catch {}
    const watchFlexyId = document
      .querySelector("ytd-watch-flexy")
      ?.getAttribute("video-id");
    if (watchFlexyId) return watchFlexyId;

    const moviePlayer = document.getElementById("movie_player");
    const moviePlayerId = moviePlayer?.getAttribute("video-id");
    if (moviePlayerId) return moviePlayerId;
    const playerData = moviePlayer?.getVideoData?.();
    if (playerData?.video_id) return playerData.video_id;

    let isWatchOrLivePage = false;
    try {
      const parsed = new URL(window.location.href);
      isWatchOrLivePage =
        parsed.pathname === "/watch" || parsed.pathname.startsWith("/live/");
    } catch {}
    if (!isWatchOrLivePage) return null;

    try {
      if (window.ytInitialPlayerResponse?.videoDetails?.videoId) {
        return window.ytInitialPlayerResponse.videoDetails.videoId;
      }
    } catch {}
    const og = document.querySelector('meta[property="og:url"]');
    if (og) {
      const m = og.content.match(/[?&]v=([^&]+)/);
      if (m) return m[1];
    }
    return null;
  }

  root.youtube = {
    debugState,
    invalidateSignalCache,
    getVideoPlayer,
    getVideoId,
    isFullscreen,
    isTheater,
    isOverlayActiveView,
    isDarkMode,
    isLiveBroadcast,
    isLiveNow,
    hasArchiveReplaySignal,
    getLiveChatIframe,
    getIframeHref,
    isReplayChatIframe,
    isLiveChatIframe,
    isIframeForCurrentVideo,
    markChatIframesStale,
    openArchiveNativeChatPanel,
    findNativeLiveChatIframe,
    isBorrowedSourceKind,
    resolveLiveChatSource,
    resolveArchiveChatSource,
    detectChatMode,
    hasChatSource,
  };
})();
