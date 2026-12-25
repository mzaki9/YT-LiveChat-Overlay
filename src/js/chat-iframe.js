(() => {
  globalThis.YTOverlay = globalThis.YTOverlay || {};
  const root = globalThis.YTOverlay;
  const { ui } = root;

  const CHAT_THEME_ATTRS = [
    "data-yt-overlay-active",
    "data-yt-overlay-hide-ticker",
    "data-yt-overlay-hide-header",
    "data-yt-overlay-auto-hide-header",
    "data-yt-overlay-hide-input",
    "data-yt-overlay-text-shadow",
    "data-yt-overlay-compact",
    "data-yt-overlay-author-colors",
  ];

  const AUTHOR_PASTEL_PALETTE = [
    "#f8a5a5",
    "#f9c784",
    "#f2e28d",
    "#b9e7a2",
    "#8ee5c6",
    "#7dd8e8",
    "#8fc5f8",
    "#aab8ff",
    "#cfb0ff",
    "#f3a8e2",
    "#ffb3c6",
    "#b8e1ff",
  ];

  function hashAuthorName(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = (Math.imul(hash, 31) + name.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  function colorizeAuthorElements(scope) {
    if (!scope?.querySelectorAll) return;
    const authors = scope.querySelectorAll(
      "yt-live-chat-text-message-renderer #author-name",
    );
    for (const el of authors) {
      if (el.getAttribute("data-yt-overlay-author-hashed") === "true") continue;
      if (
        el.classList?.contains("owner") ||
        el.classList?.contains("moderator") ||
        el.classList?.contains("member")
      ) {
        continue;
      }
      const authorType =
        el.getAttribute("type") ||
        el
          .closest?.("yt-live-chat-text-message-renderer")
          ?.getAttribute("author-type");
      if (
        authorType === "owner" ||
        authorType === "moderator" ||
        authorType === "member"
      ) {
        continue;
      }
      const name = (el.textContent || "").trim();
      if (!name) continue;
      const color =
        AUTHOR_PASTEL_PALETTE[
          hashAuthorName(name) % AUTHOR_PASTEL_PALETTE.length
        ];
      el.setAttribute("data-yt-overlay-author-hashed", "true");
      el.style.setProperty("--yt-overlay-author-color", color);
    }
  }

  let themeWatcherTimer = null;

  function setupBannerInteractions(doc) {
    if (!doc || doc._ytOverlayBannerInteractionsInit) return;
    doc._ytOverlayBannerInteractionsInit = true;

    function closeAllTooltips() {
      try {
        const tooltips = doc.querySelectorAll(
          "tp-yt-paper-tooltip, yt-tooltip-renderer, #tooltip",
        );
        for (const t of tooltips) {
          t.style.setProperty("display", "none", "important");
          if (typeof t.hide === "function") t.hide();
        }
      } catch {}
    }

    function closeCustomBannerMenu() {
      const existing = doc.querySelector(".yt-overlay-banner-menu");
      if (existing) existing.remove();
    }

    function dismissActiveBanner() {
      const banners = doc.querySelectorAll(
        "yt-live-chat-banner-renderer, yt-live-chat-banner-manager, #live-chat-banner",
      );
      for (const b of banners) {
        b.classList.add("yt-overlay-dismissed");
        b.style.setProperty("display", "none", "important");
      }
      closeAllTooltips();
      closeCustomBannerMenu();
    }

    function dismissActivePoll() {
      const polls = doc.querySelectorAll(
        "yt-live-chat-poll-renderer, #action-panel, yt-live-chat-banner-poll-renderer",
      );
      for (const p of polls) {
        p.classList.add("yt-overlay-dismissed");
        p.style.setProperty("display", "none", "important");
      }
      closeAllTooltips();
      closeCustomBannerMenu();
    }

    function toggleBannerCollapse() {
      const banner = doc.querySelector("yt-live-chat-banner-renderer");
      if (banner) {
        if (typeof banner.toggleBanner === "function") {
          banner.toggleBanner();
        } else if (typeof banner.collapsed === "boolean") {
          banner.collapsed = !banner.collapsed;
        } else if (banner.hasAttribute("collapsed")) {
          banner.removeAttribute("collapsed");
        } else {
          banner.setAttribute("collapsed", "");
        }
      }
      closeAllTooltips();
      closeCustomBannerMenu();
    }

    function createMenuSvg(pathD) {
      const svg = ui.createSvgElement("svg", {
        viewBox: "0 0 24 24",
        width: "16",
        height: "16",
        fill: "currentColor",
      });
      svg.appendChild(ui.createSvgElement("path", { d: pathD }));
      return svg;
    }

    function showCustomBannerMenu(targetBtn) {
      const existing = doc.querySelector(".yt-overlay-banner-menu");
      if (existing) {
        existing.remove();
        return;
      }
      closeAllTooltips();

      const menu = doc.createElement("div");
      menu.className = "yt-overlay-banner-menu";

      const hasPoll = Boolean(
        doc.querySelector(
          "yt-live-chat-poll-renderer, #action-panel yt-live-chat-poll-renderer, [class*='poll']",
        ),
      );
      const items = [
        {
          createIcon: () =>
            createMenuSvg(
              "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
            ),
          label: "Close pinned chat",
          action: dismissActiveBanner,
        },
        ...(hasPoll
          ? [
              {
                createIcon: () =>
                  createMenuSvg(
                    "M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z",
                  ),
                label: "Close polling",
                action: dismissActivePoll,
              },
            ]
          : []),
        {
          createIcon: () =>
            createMenuSvg("M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z"),
          label: "Collapse / expand banner",
          action: toggleBannerCollapse,
        },
        {
          createIcon: () =>
            createMenuSvg(
              "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z",
            ),
          label: "Close all tooltips",
          action: closeAllTooltips,
        },
      ];

      for (const it of items) {
        const itemEl = doc.createElement("div");
        itemEl.className = "yt-overlay-banner-menu-item";
        const iconSpan = doc.createElement("span");
        iconSpan.style.cssText =
          "display:inline-flex;align-items:center;margin-right:8px;opacity:0.85;";
        iconSpan.appendChild(it.createIcon());
        const labelSpan = doc.createElement("span");
        labelSpan.textContent = it.label;
        itemEl.appendChild(iconSpan);
        itemEl.appendChild(labelSpan);
        itemEl.addEventListener("click", (ev) => {
          ev.stopPropagation();
          it.action();
          closeCustomBannerMenu();
        });
        menu.appendChild(itemEl);
      }

      const rect = targetBtn.getBoundingClientRect();
      const docWidth =
        doc.documentElement.clientWidth || doc.body.clientWidth || 300;
      menu.style.position = "absolute";
      menu.style.top = `${Math.max(4, rect.bottom + 4)}px`;
      menu.style.right = `${Math.max(8, docWidth - rect.right)}px`;

      doc.body.appendChild(menu);
    }

    const onDocClick = (e) => {
      closeAllTooltips();

      const clickedMenu = e.target.closest(".yt-overlay-banner-menu");
      if (!clickedMenu) {
        closeCustomBannerMenu();
      }

      const bannerBtn = e.target.closest(
        "yt-button-renderer.yt-live-chat-banner-header-renderer, yt-live-chat-banner-header-renderer button, yt-live-chat-banner-header-renderer yt-button-shape",
      );
      if (
        bannerBtn &&
        !bannerBtn.classList.contains("yt-overlay-banner-close-btn")
      ) {
        e.stopPropagation();
        showCustomBannerMenu(bannerBtn);
      }
    };
    doc.addEventListener("click", onDocClick, true);

    function ensureBannerControls() {
      const headers = doc.querySelectorAll(
        "yt-live-chat-banner-header-renderer",
      );
      for (const header of headers) {
        if (header.querySelector(".yt-overlay-banner-close-btn")) continue;
        const closeBtn = doc.createElement("button");
        closeBtn.className = "yt-overlay-banner-close-btn";
        closeBtn.setAttribute("type", "button");
        closeBtn.setAttribute("title", "Close banner");
        closeBtn.setAttribute("aria-label", "Close banner");
        const closeSvg = ui.createSvgElement("svg", {
          viewBox: "0 0 24 24",
          width: "14",
          height: "14",
          fill: "currentColor",
        });
        closeSvg.appendChild(
          ui.createSvgElement("path", {
            d: "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
          }),
        );
        closeBtn.appendChild(closeSvg);
        closeBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          dismissActiveBanner();
        });
        header.appendChild(closeBtn);
      }
    }

    ensureBannerControls();

    let bannerControlsRaf = 0;
    function scheduleEnsureBannerControls() {
      if (bannerControlsRaf) return;
      bannerControlsRaf = requestAnimationFrame(() => {
        bannerControlsRaf = 0;
        ensureBannerControls();
      });
    }

    const observer = new MutationObserver((mutations) => {
      let hasRelevantMutation = false;
      for (const m of mutations) {
        const target = m.target;
        if (target && target.nodeType === 1) {
          const tname = target.tagName.toLowerCase();
          if (
            tname.includes("banner") ||
            (target.id && target.id.includes("banner")) ||
            target.closest?.(
              "yt-live-chat-banner-manager-renderer, yt-live-chat-banner-header-renderer",
            )
          ) {
            hasRelevantMutation = true;
            break;
          }
        }
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList?.contains("yt-overlay-banner-close-btn")) continue;
          const nname = node.tagName.toLowerCase();
          if (
            nname === "yt-live-chat-text-message-renderer" &&
            doc.documentElement?.hasAttribute("data-yt-overlay-author-colors")
          ) {
            colorizeAuthorElements(node);
            continue;
          }
          if (
            nname.includes("message") ||
            nname.includes("item") ||
            nname.includes("ticker")
          ) {
            continue;
          }
          if (
            nname.includes("banner") ||
            (node.id && node.id.includes("banner")) ||
            node.querySelector?.("yt-live-chat-banner-header-renderer")
          ) {
            hasRelevantMutation = true;
            break;
          }
        }
        if (hasRelevantMutation) break;
      }
      if (hasRelevantMutation) {
        scheduleEnsureBannerControls();
      }
    });

    const observeTarget =
      doc.querySelector(
        "yt-live-chat-banner-manager-renderer, #banner-container",
      ) ||
      doc.body ||
      doc.documentElement;
    if (observeTarget) {
      observer.observe(observeTarget, {
        childList: true,
        subtree: true,
      });
    }

    doc._ytOverlayBannerInteractionsTeardown = () => {
      observer.disconnect();
      if (bannerControlsRaf) {
        cancelAnimationFrame(bannerControlsRaf);
        bannerControlsRaf = 0;
      }
      doc.removeEventListener("click", onDocClick, true);
      closeCustomBannerMenu();
      const closeButtons = doc.querySelectorAll(".yt-overlay-banner-close-btn");
      for (const btn of closeButtons) {
        btn.remove();
      }
      const dismissed = doc.querySelectorAll(".yt-overlay-dismissed");
      for (const el of dismissed) {
        el.classList.remove("yt-overlay-dismissed");
        el.style.removeProperty("display");
      }
      delete doc._ytOverlayBannerInteractionsInit;
      delete doc._ytOverlayBannerInteractionsTeardown;
    };
  }

  function applyTheme(iframe, themeState) {
    if (!iframe || !themeState) return false;
    try {
      const doc = iframe.contentDocument;
      const rootEl = doc?.documentElement;
      if (!doc || !rootEl) return false;

      rootEl.setAttribute("data-yt-overlay-active", "true");
      rootEl.toggleAttribute(
        "data-yt-overlay-hide-ticker",
        Boolean(themeState.hideTicker),
      );
      rootEl.toggleAttribute(
        "data-yt-overlay-hide-header",
        Boolean(themeState.hideHeader),
      );
      rootEl.toggleAttribute(
        "data-yt-overlay-auto-hide-header",
        !themeState.hideHeader && Boolean(themeState.autoHideHeader),
      );
      rootEl.toggleAttribute(
        "data-yt-overlay-hide-input",
        Boolean(themeState.hideInput),
      );
      rootEl.toggleAttribute(
        "data-yt-overlay-text-shadow",
        Boolean(themeState.textShadow),
      );
      rootEl.toggleAttribute(
        "data-yt-overlay-compact",
        Boolean(themeState.compactMode),
      );
      rootEl.toggleAttribute(
        "data-yt-overlay-author-colors",
        Boolean(themeState.authorColors),
      );
      rootEl.style.setProperty(
        "--yt-overlay-font-size",
        `${themeState.fontSize || 13}px`,
      );
      if (themeState.authorColors) {
        colorizeAuthorElements(doc);
      }
      setupBannerInteractions(doc);
      return true;
    } catch {
      return false;
    }
  }

  function clearTheme(iframe) {
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      const rootEl = doc?.documentElement;
      if (!rootEl) return;
      if (typeof doc._ytOverlayBannerInteractionsTeardown === "function") {
        doc._ytOverlayBannerInteractionsTeardown();
      }
      for (const attr of CHAT_THEME_ATTRS) {
        rootEl.removeAttribute(attr);
      }
      rootEl.style.removeProperty("--yt-overlay-font-size");
      const hashedAuthors = doc.querySelectorAll(
        "[data-yt-overlay-author-hashed]",
      );
      for (const el of hashedAuthors) {
        el.removeAttribute("data-yt-overlay-author-hashed");
        el.style.removeProperty("--yt-overlay-author-color");
      }
    } catch {}
  }

  function applyThemeToAll(themeState, activeIframe) {
    const iframes = new Set(
      document.querySelectorAll("iframe[data-yt-overlay-chat='true']"),
    );
    if (activeIframe) iframes.add(activeIframe);
    for (const iframe of iframes) {
      applyTheme(iframe, themeState);
    }
  }

  function stopThemeWatcher() {
    if (themeWatcherTimer) {
      clearInterval(themeWatcherTimer);
      themeWatcherTimer = null;
    }
  }

  function startThemeWatcher(iframe, getThemeState) {
    stopThemeWatcher();
    let ticks = 0;
    themeWatcherTimer = setInterval(() => {
      ticks++;
      const target =
        iframe ||
        document.querySelector(
          "#chat-iframe-container iframe, iframe[data-yt-overlay-chat='true']",
        );
      if (!target || !target.isConnected) {
        stopThemeWatcher();
        return;
      }
      applyTheme(target, getThemeState());
      if (ticks >= 30) {
        stopThemeWatcher();
      }
    }, 500);
  }

  root.chatIframe = {
    applyTheme,
    clearTheme,
    applyThemeToAll,
    startThemeWatcher,
    stopThemeWatcher,
  };
})();
