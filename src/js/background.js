(() => {
  const extApi = globalThis.browser || globalThis.chrome;
  if (!extApi?.action?.onClicked) return;

  extApi.action.onClicked.addListener((tab) => {
    if (
      tab?.id != null &&
      (tab.url?.includes("youtube.com/watch") ||
        tab.url?.includes("youtube.com/live/"))
    ) {
      const response = extApi.tabs.sendMessage(tab.id, {
        type: "TOGGLE_OVERLAY",
      });
      if (response?.catch) response.catch(() => {});
    }
  });
})();
