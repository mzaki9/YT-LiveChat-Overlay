/**
 * Normalizes YouTube video layout in Theater Mode for standard on-demand videos,
 * restoring the spatial proportions when native chat is absent or hidden.
 */
(() => {
  globalThis.YTOverlay = globalThis.YTOverlay || {};
  const root = globalThis.YTOverlay;
  const { youtube } = root;

  function createController(userConfig) {
    const config = {
      target: "normal",
      chatPosition: "overlay",
      makeItNativeLike: true,
      ...userConfig,
    };

    const ATTR_NORMAL_THEATER = "data-yt-native-theater-normal";
    const WATCH_CONTAINERS = "ytd-watch-flexy, ytd-watch-grid";

    let isRunning = false;
    let layoutObserver = null;
    let observingWatch = false;
    let pendingRaf = null;
    let boundListeners = null;

    function isShortsPage() {
      return window.location.pathname.startsWith("/shorts/");
    }

    function isTheaterActive() {
      if (youtube.isFullscreen()) return false;
      return youtube.isTheater();
    }

    function isTargetVideo() {
      if (isShortsPage()) return false;

      if (config.target === "normal") {
        if (youtube.isLiveNow() || youtube.isLiveBroadcast()) return false;
        if (youtube.hasArchiveReplaySignal()) return false;
        const mode = youtube.detectChatMode();
        if (mode === "live" || mode === "archive") return false;
      }

      return true;
    }

    function shouldApplyLayout() {
      return isRunning && isTheaterActive() && isTargetVideo();
    }

    function ensureWatchObserved() {
      if (observingWatch || !layoutObserver) return;
      const watch = document.querySelector(WATCH_CONTAINERS);
      if (!watch) return;
      layoutObserver.observe(watch, {
        attributes: true,
        attributeFilter: ["theater", "fullscreen", "class", "style"],
        childList: true,
      });
      observingWatch = true;
    }

    function applyLayout() {
      ensureWatchObserved();
      if (
        document.documentElement.hasAttribute("data-yt-overlay-theater-active")
      ) {
        cleanLayout();
        return;
      }
      if (!shouldApplyLayout()) {
        cleanLayout();
        return;
      }

      if (!document.documentElement.hasAttribute(ATTR_NORMAL_THEATER)) {
        document.documentElement.setAttribute(ATTR_NORMAL_THEATER, "true");
        try {
          window.dispatchEvent(new Event("resize"));
        } catch {}
      }
    }

    function cleanLayout() {
      if (document.documentElement.hasAttribute(ATTR_NORMAL_THEATER)) {
        document.documentElement.removeAttribute(ATTR_NORMAL_THEATER);
        try {
          window.dispatchEvent(new Event("resize"));
        } catch {}
      }
    }

    function scheduleUpdate() {
      if (pendingRaf) return;
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = null;
        applyLayout();
      });
    }

    function setupObserver() {
      if (layoutObserver) return;

      layoutObserver = new MutationObserver((mutations) => {
        let shouldCheck = false;
        for (const mutation of mutations) {
          if (mutation.type === "attributes") {
            const attr = mutation.attributeName;
            if (
              attr === "theater" ||
              attr === "fullscreen" ||
              attr === "class"
            ) {
              shouldCheck = true;
              break;
            }
          } else if (mutation.type === "childList") {
            shouldCheck = true;
            break;
          }
        }

        if (shouldCheck) {
          scheduleUpdate();
        }
      });

      observingWatch = false;
      ensureWatchObserved();

      layoutObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["fullscreen", "data-yt-overlay-theater-active"],
      });
    }

    function setupEventListeners() {
      if (boundListeners) return;

      const onNav = () => scheduleUpdate();
      const onResize = () => scheduleUpdate();

      window.addEventListener("yt-navigate-finish", onNav, { passive: true });
      window.addEventListener("yt-page-data-updated", onNav, { passive: true });
      window.addEventListener("popstate", onNav, { passive: true });
      window.addEventListener("resize", onResize, { passive: true });

      boundListeners = { onNav, onResize };
    }

    function removeEventListeners() {
      if (!boundListeners) return;

      window.removeEventListener("yt-navigate-finish", boundListeners.onNav);
      window.removeEventListener("yt-page-data-updated", boundListeners.onNav);
      window.removeEventListener("popstate", boundListeners.onNav);
      window.removeEventListener("resize", boundListeners.onResize);

      boundListeners = null;
    }

    function init() {
      if (isRunning) return;
      isRunning = true;

      setupEventListeners();
      setupObserver();
      scheduleUpdate();
    }

    function destroy() {
      if (!isRunning) return;
      isRunning = false;

      if (pendingRaf) {
        cancelAnimationFrame(pendingRaf);
        pendingRaf = null;
      }

      if (layoutObserver) {
        layoutObserver.disconnect();
        layoutObserver = null;
      }
      observingWatch = false;

      removeEventListeners();
      cleanLayout();
    }

    return {
      init,
      destroy,
      applyLayout,
      cleanLayout,
      scheduleUpdate,
      shouldApplyLayout,
      isTargetVideo,
      isTheaterActive,
    };
  }

  root.theaterLayout = { createController };
})();
