// The demo: one view, three modes. Sphere and panorama drag round 360° (they wrap), or use the
// arrow keys, with a slow drift until touched (none with reduced motion); the fisheye is a still,
// round photo. Images load when their mode is first picked.
for (const figure of document.querySelectorAll(".pano")) {
  const view = figure.querySelector(".pano-view");
  const tabs = [...figure.querySelectorAll("[data-mode]")];
  const facts = figure.querySelector(".facts");
  const hint = figure.querySelector(".hint");
  const loaded = new Map();
  let current = null;
  let offset = 0;
  let width = 0;
  let drift = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let ticking = false;
  let last = 0;

  function load(src) {
    if (!loaded.has(src)) {
      const image = new Image();
      loaded.set(src, new Promise((resolve, reject) => {
        image.onload = () => resolve(image);
        image.onerror = reject;
      }));
      image.src = src;
    }
    return loaded.get(src);
  }

  async function show(tab) {
    for (const t of tabs) t.setAttribute("aria-selected", String(t === tab));
    current = tab;
    const mode = tab.dataset;
    facts.replaceChildren(...mode.facts.split("|").map((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      return span;
    }));
    hint.textContent = mode.hint || "";
    view.setAttribute("aria-label", mode.label);
    view.classList.toggle("still", "still" in mode);
    view.tabIndex = "still" in mode ? -1 : 0;
    const image = await load(mode.src);
    if (current !== tab) return;  // another mode was picked meanwhile
    view.style.backgroundImage = `url("${mode.src}")`;
    view.style.backgroundSize = "still" in mode ? "contain" : `auto ${Number(mode.zoom) * 100}%`;
    view.style.backgroundPositionY = "still" in mode ? "center" : "40%";
    offset = 0;
    measure(image);
    place();
    if (!ticking && drift && !("still" in mode)) {
      ticking = true;
      last = 0;
      requestAnimationFrame(tick);
    }
  }

  // Width of one turn as drawn: the image scaled to `zoom` times the view's height.
  function measure(image) {
    if (!current || "still" in current.dataset) return (width = 0);
    width = (image.naturalWidth / image.naturalHeight) * view.clientHeight * Number(current.dataset.zoom);
  }
  function place() {
    if (!width) {
      view.style.backgroundPositionX = "center";
      return;
    }
    offset = ((offset % width) + width) % width;
    view.style.backgroundPositionX = `${-offset}px`;
  }
  function tick(now) {
    const moving = drift && width;
    if (moving && last) offset += (now - last) * 0.012;  // ~12 px a second
    last = now;
    place();
    if (drift) requestAnimationFrame(tick);
    else ticking = false;
  }

  let startX = 0;
  let startOffset = 0;
  view.addEventListener("pointerdown", (event) => {
    if (!width) return;
    drift = false;
    startX = event.clientX;
    startOffset = offset;
    view.setPointerCapture(event.pointerId);
    view.classList.add("dragging");
  });
  view.addEventListener("pointermove", (event) => {
    if (!view.hasPointerCapture(event.pointerId)) return;
    offset = startOffset - (event.clientX - startX);
    place();
  });
  const release = () => view.classList.remove("dragging");
  view.addEventListener("pointerup", release);
  view.addEventListener("pointercancel", release);
  view.addEventListener("keydown", (event) => {
    if (!width || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    drift = false;
    offset += (event.key === "ArrowRight" ? 1 : -1) * view.clientWidth * 0.15;
    place();
  });
  addEventListener("resize", () => {
    if (current) load(current.dataset.src).then((image) => { measure(image); place(); });
  });

  for (const tab of tabs) tab.addEventListener("click", () => show(tab));
  // Arrow keys move between the mode buttons (a tab list).
  figure.querySelector("[role=tablist]").addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = tabs[(i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    show(next);
  });
  show(tabs.find((t) => t.getAttribute("aria-selected") === "true") || tabs[0]);
}
