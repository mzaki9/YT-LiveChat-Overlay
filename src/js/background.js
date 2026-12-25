(() => {
  const extApi = globalThis.browser || globalThis.chrome;
  if (!extApi?.action?.onClicked) return;

  function isYouTubeWatchOrLiveUrl(rawUrl) {
    if (!rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      const isYouTubeHost =
        url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com");
      if (!isYouTubeHost) return false;
      return url.pathname === "/watch" || url.pathname.startsWith("/live/");
    } catch {
      return false;
    }
  }

  extApi.action.onClicked.addListener((tab) => {
    if (tab?.id != null && isYouTubeWatchOrLiveUrl(tab.url)) {
      const response = extApi.tabs.sendMessage(tab.id, {
        type: "TOGGLE_OVERLAY",
      });
      if (response?.catch) response.catch(() => {});
    }
  });
})();
