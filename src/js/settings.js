(() => {
  globalThis.YTOverlay = globalThis.YTOverlay || {};
  const root = globalThis.YTOverlay;
  const { store, ui } = root;

  const SETTINGS_SCHEMA = [
    {
      id: "opacity-slider",
      key: "opacity",
      type: "range",
      label: "Chat opacity",
      min: 0,
      max: 100,
      unit: "%",
    },
    {
      id: "blur-slider",
      key: "blur",
      type: "range",
      label: "Background blur",
      min: 0,
      max: 20,
      unit: "px",
    },
    {
      id: "font-size-slider",
      key: "fontSize",
      type: "range",
      label: "Font size",
      min: 11,
      max: 20,
      unit: "px",
    },
    {
      id: "click-through-toggle",
      key: "clickThrough",
      type: "checkbox",
      label: "Click-through",
      description: "Pass clicks through chat (Alt+L).",
    },
    {
      id: "hover-opacity-toggle",
      key: "hoverOpacity",
      type: "checkbox",
      label: "Brighten on hover",
      description: "Darken background when hovering chat.",
    },
    {
      id: "text-shadow-toggle",
      key: "textShadow",
      type: "checkbox",
      label: "Text shadow",
      description: "Outline text for low-opacity readability.",
    },
    {
      id: "compact-mode-toggle",
      key: "compactMode",
      type: "checkbox",
      label: "Compact chat",
      description: "Hide avatars and timestamps.",
    },
    {
      id: "author-colors-toggle",
      key: "authorColors",
      type: "checkbox",
      label: "Colored usernames",
      description: "Assign consistent pastel colors to viewers.",
    },
    {
      id: "seamless-mode-toggle",
      key: "seamless",
      type: "checkbox",
      label: "Seamless mode",
    },
    {
      id: "auto-hide-header-toggle",
      key: "autoHideHeader",
      type: "checkbox",
      label: "Show header on hover",
    },
    {
      id: "hide-ticker-toggle",
      key: "hideTicker",
      type: "checkbox",
      label: "Hide Super Chat ticker",
    },
    {
      id: "hide-header-toggle",
      key: "hideHeader",
      type: "checkbox",
      label: "Hide chat header",
    },
    {
      id: "hide-input-toggle",
      key: "hideInput",
      type: "checkbox",
      label: "Hide chat controls",
      description: "Message box, reactions, and Super Chat buttons.",
    },
    {
      id: "theater-mode-toggle",
      key: "theaterMode",
      type: "checkbox",
      label: "Enable in theater mode",
      description: "Replace native chat panel with overlay in theater mode.",
    },
  ];

  const POSITION_PRESETS = [
    {
      id: "left",
      label: "Left",
      bounds: { left: 2, top: 10, width: 25, height: 80 },
    },
    {
      id: "right",
      label: "Right",
      bounds: { left: 73, top: 10, width: 25, height: 80 },
    },
    {
      id: "corner",
      label: "Corner",
      bounds: { left: 70, top: 52, width: 28, height: 42 },
    },
    {
      id: "reset",
      label: "Reset",
      bounds: { left: 70, top: 10, width: 25, height: 80 },
    },
  ];

  function createRangeSettingRow(def) {
    const row = document.createElement("div");
    row.className = "opacity-control";

    const label = document.createElement("label");
    label.textContent = def.label;
    label.htmlFor = def.id;

    const initialValue = String(store.get(def.key));
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(def.min);
    input.max = String(def.max);
    input.value = initialValue;
    input.id = def.id;

    const valueBadge = document.createElement("span");
    valueBadge.className = "slider-value";
    valueBadge.textContent = `${initialValue}${def.unit || ""}`;

    row.appendChild(label);
    row.appendChild(input);
    row.appendChild(valueBadge);
    return row;
  }

  function createCheckboxSettingRow(def) {
    const row = document.createElement("div");
    row.className = "toggle-control";

    const label = document.createElement("label");
    label.htmlFor = def.id;

    if (def.description) {
      label.className = "toggle-control-label";
      const labelText = document.createElement("span");
      labelText.textContent = def.label;
      const description = document.createElement("span");
      description.className = "toggle-control-description";
      description.textContent = def.description;
      label.appendChild(labelText);
      label.appendChild(description);
    } else {
      label.textContent = def.label;
    }

    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = def.id;
    input.checked = Boolean(store.get(def.key));

    row.appendChild(label);
    row.appendChild(input);
    return row;
  }

  function createPresetControlsRow() {
    const row = document.createElement("div");
    row.className = "preset-controls";

    for (const preset of POSITION_PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn";
      btn.textContent = preset.label;
      btn.setAttribute("data-preset", preset.id);
      row.appendChild(btn);
    }

    return row;
  }

  function createIcon() {
    const settingsIcon = document.createElement("button");
    settingsIcon.type = "button";
    settingsIcon.id = "settings-icon";
    settingsIcon.setAttribute("aria-label", "Overlay settings");
    settingsIcon.setAttribute("aria-expanded", "false");
    settingsIcon.title = "Overlay settings";

    const svg = ui.createSvgElement("svg", {
      viewBox: "0 0 24 24",
      width: "16",
      height: "16",
    });
    svg.appendChild(
      ui.createSvgElement("path", {
        fill: "currentColor",
        d: "M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94c0-0.32-0.02-0.64-0.07-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61 l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l-2.39,0.96c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41 h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.74,8.87 C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12s0.02,0.64,0.07,0.94l-2.03,1.58 c-0.18,0.14-0.23,0.41-0.12,0.61l1.92,3.32c0.12,0.22,0.37,0.29,0.59,0.22l2.39-0.96c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54 c0.05,0.24,0.24,0.41,0.48,0.41h3.84c0.24,0,0.44-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94l2.39,0.96 c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32c0.12-0.22,0.07-0.47-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6 s1.62-3.6,3.6-3.6s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z",
      }),
    );
    settingsIcon.appendChild(svg);

    settingsIcon.addEventListener("pointerdown", (e) => e.stopPropagation());
    settingsIcon.addEventListener("mousedown", (e) => e.stopPropagation());
    return settingsIcon;
  }

  function createPanel() {
    const panel = document.createElement("div");
    panel.id = "settings-panel";

    for (const def of SETTINGS_SCHEMA) {
      const row =
        def.type === "range"
          ? createRangeSettingRow(def)
          : createCheckboxSettingRow(def);
      panel.appendChild(row);
    }

    panel.appendChild(createPresetControlsRow());
    return panel;
  }

  function mount(settingsIcon, settingsPanel, container) {
    const onIconClick = (event) => {
      event.stopPropagation();
      const isShown = settingsPanel.classList.toggle("show");
      container.classList.toggle("settings-open", isShown);
      settingsIcon.setAttribute("aria-expanded", String(isShown));
    };
    settingsIcon.addEventListener("click", onIconClick);

    const onDocumentClick = (event) => {
      if (
        !settingsPanel.contains(event.target) &&
        event.target !== settingsIcon &&
        !settingsIcon.contains(event.target)
      ) {
        settingsPanel.classList.remove("show");
        container.classList.remove("settings-open");
        settingsIcon.setAttribute("aria-expanded", "false");
      }
    };
    document.addEventListener("click", onDocumentClick);

    const controlCleanups = [];
    const controlsByKey = new Map();

    for (const def of SETTINGS_SCHEMA) {
      const input = settingsPanel.querySelector(`#${def.id}`);
      if (!input) continue;

      if (def.type === "range") {
        const valueEl =
          input.parentElement?.querySelector(".slider-value") || null;
        const syncRange = (val) => {
          const textVal = String(val);
          input.value = textVal;
          if (valueEl) {
            valueEl.textContent = `${textVal}${def.unit || ""}`;
          }
        };
        syncRange(store.get(def.key));
        controlsByKey.set(def.key, { sync: syncRange });

        const onInput = (event) => {
          event.stopPropagation();
          const next = store.set(def.key, event.target.value);
          syncRange(next);
        };
        input.addEventListener("input", onInput);
        controlCleanups.push(() => input.removeEventListener("input", onInput));
      } else {
        const syncCheckbox = (val) => {
          input.checked = Boolean(val);
        };
        syncCheckbox(store.get(def.key));
        controlsByKey.set(def.key, { sync: syncCheckbox });

        const onChange = (event) => {
          event.stopPropagation();
          store.set(def.key, event.target.checked);
        };
        input.addEventListener("change", onChange);
        controlCleanups.push(() =>
          input.removeEventListener("change", onChange),
        );
      }
    }

    const presetButtons = settingsPanel.querySelectorAll(".preset-btn");
    for (const btn of presetButtons) {
      const presetId = btn.getAttribute("data-preset");
      const preset = POSITION_PRESETS.find((item) => item.id === presetId);
      if (!preset) continue;
      const onPresetClick = (event) => {
        event.stopPropagation();
        store.setBounds(preset.bounds);
      };
      btn.addEventListener("click", onPresetClick);
      controlCleanups.push(() =>
        btn.removeEventListener("click", onPresetClick),
      );
    }

    const unsubscribeStore = store.subscribe((key, value) => {
      const entry = controlsByKey.get(key);
      if (entry) {
        entry.sync(value);
      }
    });

    const stopPropagation = (event) => event.stopPropagation();
    settingsPanel.addEventListener("mousedown", stopPropagation);
    settingsPanel.addEventListener("click", stopPropagation);
    settingsPanel.addEventListener("keydown", stopPropagation);

    return () => {
      unsubscribeStore();
      document.removeEventListener("click", onDocumentClick);
      settingsIcon.removeEventListener("click", onIconClick);
      settingsPanel.removeEventListener("mousedown", stopPropagation);
      settingsPanel.removeEventListener("click", stopPropagation);
      settingsPanel.removeEventListener("keydown", stopPropagation);
      for (const removeControlListener of controlCleanups) {
        removeControlListener();
      }
    };
  }

  root.settings = {
    createIcon,
    createPanel,
    mount,
  };
})();
