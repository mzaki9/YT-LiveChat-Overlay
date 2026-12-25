(() => {
  globalThis.YTOverlay = globalThis.YTOverlay || {};
  const root = globalThis.YTOverlay;
  const { store } = root;

  function createSvgElement(name, attrs = {}) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    return el;
  }

  function nowMs() {
    return typeof performance !== "undefined" &&
      typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  function debounce(func, wait) {
    let timeout;
    let lastCallTime = -Infinity;

    return function executedFunction(...args) {
      const now = nowMs();
      const timeSinceLastCall = now - lastCallTime;

      if (timeSinceLastCall >= wait) {
        lastCallTime = now;
        return func.apply(this, args);
      }

      const delay = Math.max(0, Math.min(wait, wait - timeSinceLastCall));
      const later = () => {
        lastCallTime = nowMs();
        timeout = null;
        func.apply(this, args);
      };

      clearTimeout(timeout);
      timeout = setTimeout(later, delay);
    };
  }

  function saveContainerPosition(element) {
    const parent = element.offsetParent;
    const parentWidth = parent ? parent.clientWidth : window.innerWidth;
    const parentHeight = parent ? parent.clientHeight : window.innerHeight;
    if (!parentWidth || !parentHeight) return;

    store.setBounds(
      {
        left: (element.offsetLeft / parentWidth) * 100,
        top: (element.offsetTop / parentHeight) * 100,
        width: (element.offsetWidth / parentWidth) * 100,
        height: (element.offsetHeight / parentHeight) * 100,
      },
      { notify: false },
    );
  }

  function restoreContainerPosition(container) {
    const parentWidth =
      container.offsetParent?.clientWidth || window.innerWidth;
    const parentHeight =
      container.offsetParent?.clientHeight || window.innerHeight;
    const bounds = store.getBounds() || {
      left: 70,
      top: 10,
      width: 25,
      height: 80,
    };

    const maxWidth = Math.max(0, parentWidth * 0.9);
    const maxHeight = Math.max(0, parentHeight * 0.9);
    const minWidth = Math.min(200, maxWidth);
    const minHeight = Math.min(150, maxHeight);
    const left = (bounds.left / 100) * parentWidth;
    const top = (bounds.top / 100) * parentHeight;
    const width = (bounds.width / 100) * parentWidth;
    const height = (bounds.height / 100) * parentHeight;
    const clampedWidth = Math.max(minWidth, Math.min(width, maxWidth));
    const clampedHeight = Math.max(minHeight, Math.min(height, maxHeight));
    const clampedLeft = Math.max(
      0,
      Math.min(left, Math.max(0, parentWidth - clampedWidth)),
    );
    const clampedTop = Math.max(
      0,
      Math.min(top, Math.max(0, parentHeight - clampedHeight)),
    );
    container.style.left = `${clampedLeft}px`;
    container.style.top = `${clampedTop}px`;
    container.style.right = "auto";
    container.style.bottom = "auto";
    container.style.width = `${clampedWidth}px`;
    container.style.height = `${clampedHeight}px`;
  }

  function disableIframePointerEvents(element, disable) {
    const iframes = element.querySelectorAll("iframe");
    for (const iframe of iframes) {
      iframe.style.pointerEvents = disable ? "none" : "auto";
    }
  }

  function makeDraggable(element, dragHandle) {
    const SNAP_THRESHOLD = 14;
    let isDragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let startLeft = 0;
    let startTop = 0;
    let pendingFrame = 0;
    let targetLeft = 0;
    let targetTop = 0;

    dragHandle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      dragHandle.setPointerCapture(e.pointerId);
      isDragging = true;
      startClientX = e.clientX;
      startClientY = e.clientY;
      startLeft = element.offsetLeft;
      startTop = element.offsetTop;
      targetLeft = startLeft;
      targetTop = startTop;
      element.style.right = "auto";
      element.style.bottom = "auto";
      element.style.transform = "none";
      element.classList.add("dragging");
      disableIframePointerEvents(element, true);
    });

    dragHandle.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      onDrag(e);
    });

    dragHandle.addEventListener("pointerup", stopDrag);
    dragHandle.addEventListener("pointercancel", stopDrag);
    dragHandle.addEventListener("lostpointercapture", stopDrag);

    function onDrag(e) {
      if (!isDragging) return;

      const parentWidth =
        element.offsetParent?.clientWidth || window.innerWidth;
      const parentHeight =
        element.offsetParent?.clientHeight || window.innerHeight;
      const elementWidth = element.offsetWidth;
      const elementHeight = element.offsetHeight;
      const maxLeft = Math.max(0, parentWidth - elementWidth);
      const maxTop = Math.max(0, parentHeight - elementHeight);

      targetLeft = Math.max(
        0,
        Math.min(startLeft + (e.clientX - startClientX), maxLeft),
      );
      targetTop = Math.max(
        0,
        Math.min(startTop + (e.clientY - startClientY), maxTop),
      );

      if (!e.shiftKey) {
        if (targetLeft <= SNAP_THRESHOLD) targetLeft = 0;
        else if (maxLeft - targetLeft <= SNAP_THRESHOLD) targetLeft = maxLeft;

        if (targetTop <= SNAP_THRESHOLD) targetTop = 0;
        else if (maxTop - targetTop <= SNAP_THRESHOLD) targetTop = maxTop;
      }

      if (pendingFrame) return;
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = 0;
        const dx = targetLeft - startLeft;
        const dy = targetTop - startTop;
        element.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      });
    }

    function stopDrag() {
      if (!isDragging) return;
      isDragging = false;
      if (pendingFrame) {
        cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
      }
      element.style.left = `${targetLeft}px`;
      element.style.top = `${targetTop}px`;
      element.style.transform = "";
      element.classList.remove("dragging");
      disableIframePointerEvents(element, false);
      saveContainerPosition(element);
    }
  }

  function makeResizable(element, resizer, direction = "se") {
    let isResizing = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;
    let startWidth = 0;
    let startHeight = 0;
    let nextLeft = 0;
    let nextTop = 0;
    let nextWidth = 0;
    let nextHeight = 0;
    let pendingFrame = 0;
    const MIN_WIDTH = 200;
    const MIN_HEIGHT = 150;
    const PADDING = 5;

    resizer.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      resizer.setPointerCapture(e.pointerId);
      isResizing = true;
      startX = e.clientX;
      startY = e.clientY;
      startLeft = element.offsetLeft;
      startTop = element.offsetTop;
      startWidth = element.offsetWidth;
      startHeight = element.offsetHeight;
      nextLeft = startLeft;
      nextTop = startTop;
      nextWidth = startWidth;
      nextHeight = startHeight;
      element.style.right = "auto";
      element.style.bottom = "auto";
      element.classList.add("resizing");
      disableIframePointerEvents(element, true);
    });

    resizer.addEventListener("pointermove", (e) => {
      if (!isResizing) return;
      onResize(e);
    });

    resizer.addEventListener("pointerup", stopResize);
    resizer.addEventListener("pointercancel", stopResize);
    resizer.addEventListener("lostpointercapture", stopResize);

    function applyBounds() {
      element.style.left = `${nextLeft}px`;
      element.style.top = `${nextTop}px`;
      element.style.width = `${nextWidth}px`;
      element.style.height = `${nextHeight}px`;
    }

    function onResize(e) {
      if (!isResizing) return;

      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;

      const parentWidth =
        element.offsetParent?.clientWidth || window.innerWidth;
      const parentHeight =
        element.offsetParent?.clientHeight || window.innerHeight;

      if (direction.includes("e")) {
        const maxW = Math.max(0, parentWidth - startLeft - PADDING);
        const minW = Math.min(MIN_WIDTH, maxW);
        nextWidth = Math.min(Math.max(minW, startWidth + deltaX), maxW);
        nextLeft = startLeft;
      } else if (direction.includes("w")) {
        const minDx = -Math.max(0, startLeft);
        const maxDx = Math.max(minDx, startWidth - MIN_WIDTH);
        const dx = Math.max(minDx, Math.min(deltaX, maxDx));
        nextLeft = startLeft + dx;
        nextWidth = startWidth - dx;
      }

      if (direction.includes("s")) {
        const maxH = Math.max(0, parentHeight - startTop - PADDING);
        const minH = Math.min(MIN_HEIGHT, maxH);
        nextHeight = Math.min(Math.max(minH, startHeight + deltaY), maxH);
        nextTop = startTop;
      } else if (direction.includes("n")) {
        const minDy = -Math.max(0, startTop);
        const maxDy = Math.max(minDy, startHeight - MIN_HEIGHT);
        const dy = Math.max(minDy, Math.min(deltaY, maxDy));
        nextTop = startTop + dy;
        nextHeight = startHeight - dy;
      }

      if (pendingFrame) return;
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = 0;
        applyBounds();
      });
    }

    function stopResize() {
      if (!isResizing) return;
      isResizing = false;
      if (pendingFrame) {
        cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
        applyBounds();
      }
      element.classList.remove("resizing");
      disableIframePointerEvents(element, false);
      saveContainerPosition(element);
    }
  }

  root.ui = {
    createSvgElement,
    debounce,
    saveContainerPosition,
    restoreContainerPosition,
    makeDraggable,
    makeResizable,
  };
})();
