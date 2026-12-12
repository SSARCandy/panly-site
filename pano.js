// The demo: one view, three modes, as the app shows them.
// - Sphere: drawn in perspective with WebGL. Drag to look anywhere, pinch or ctrl+scroll to zoom,
//   arrow keys to turn. Until touched it turns slowly and tilts up and down, to show that it
//   reaches the sky and the ground.
// - Panorama: the flat photo, dragged left and right (it goes all the way round and wraps).
// - Fisheye: a still, round photo.
// Images load when their mode is first picked; nothing moves by itself with reduced motion.
// Without WebGL the sphere shows as a flat image.
const DEG = Math.PI / 180;

const VERTEX = `
attribute vec2 p;
varying vec2 q;
void main() { q = p; gl_Position = vec4(p, 0.0, 1.0); }`;

// Each pixel's ray, turned by pitch then yaw, looked up in the equirectangular image (centre =
// straight ahead).
const FRAGMENT = `
precision highp float;
varying vec2 q;
uniform sampler2D image;
uniform float yaw, pitch, tanHalf, aspect;
const float PI = 3.141592653589793;
void main() {
  vec3 d = normalize(vec3(q.x * tanHalf * aspect, q.y * tanHalf, -1.0));
  float cp = cos(pitch), sp = sin(pitch);
  d = vec3(d.x, d.y * cp - d.z * sp, d.y * sp + d.z * cp);
  float cy = cos(yaw), sy = sin(yaw);
  d = vec3(d.x * cy - d.z * sy, d.y, d.x * sy + d.z * cy);
  float u = atan(d.x, -d.z) / (2.0 * PI) + 0.5;
  float v = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI;
  gl_FragColor = texture2D(image, vec2(fract(u), v));
}`;

function makeRenderer(canvas) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false });
  if (!gl) return null;
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const u = (name) => gl.getUniformLocation(program, name);
  const uniforms = Object.fromEntries(
    ["yaw", "pitch", "tanHalf", "aspect"].map((n) => [n, u(n)]));
  const textures = new Map();
  return {
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    draw(image, view) {
      let texture = textures.get(image);
      if (!texture) {
        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        // Not a power of two (WebGL 1): no mipmaps, clamped; u wraps in the shader.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        textures.set(image, texture);
      }
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(uniforms.yaw, view.yaw);
      gl.uniform1f(uniforms.pitch, view.pitch);
      gl.uniform1f(uniforms.tanHalf, Math.tan(view.fov / 2));
      gl.uniform1f(uniforms.aspect, canvas.width / canvas.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}

for (const figure of document.querySelectorAll(".pano")) {
  const view = figure.querySelector(".pano-view");
  const canvas = document.createElement("canvas");
  view.append(canvas);
  const renderer = makeRenderer(canvas);
  const tabs = [...figure.querySelectorAll("[data-mode]")];
  const facts = figure.querySelector(".facts");
  const hint = figure.querySelector(".hint");
  const loaded = new Map();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let current = null;
  let kind = "";      // "sphere" (WebGL), "strip" (flat, scrolls sideways), "still" or "" (loading)
  let image = null;
  // Sphere: look direction and vertical field of view (radians).
  const look = { yaw: 0, pitch: 0, fov: 75 * DEG };
  // Strip: how far it has scrolled, and the width of one turn as drawn (px).
  let offset = 0;
  let turn = 0;
  let drift = !reduced;
  let phase = 0;
  let frame = 0;
  let last = 0;

  function load(src) {
    if (!loaded.has(src)) {
      const img = new Image();
      loaded.set(src, new Promise((resolve, reject) => {
        img.onload = () => resolve(img);
        img.onerror = reject;
      }));
      img.src = src;
    }
    return loaded.get(src);
  }

  function clampSphere() {
    look.fov = Math.min(Math.max(look.fov, 30 * DEG), 100 * DEG);
    const limit = 89 * DEG - look.fov / 2;
    look.pitch = Math.min(Math.max(look.pitch, -limit), limit);
  }

  function render() {
    frame = 0;
    if (kind === "sphere") {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(view.clientWidth * ratio), h = Math.round(view.clientHeight * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      clampSphere();
      renderer.draw(image, look);
    } else if (kind === "strip") {
      turn = (image.naturalWidth / image.naturalHeight) * view.clientHeight;
      offset = ((offset % turn) + turn) % turn;
      view.style.backgroundPositionX = `${-offset}px`;
    }
  }
  const redraw = () => { if (!frame) frame = requestAnimationFrame(render); };

  // Until touched: the sphere turns (~2.3° a second) and tilts up and down (±35°, every 16 s);
  // the strip scrolls (~12 px a second).
  function tick(now) {
    if (!drift) return;
    const dt = last ? now - last : 0;
    last = now;
    if (kind === "sphere") {
      look.yaw += dt * 0.00004;
      phase += (dt / 16000) * 2 * Math.PI;
      look.pitch = 35 * DEG * Math.sin(phase);
      render();
    } else if (kind === "strip") {
      offset += dt * 0.012;
      render();
    }
    requestAnimationFrame(tick);
  }

  async function show(tab) {
    for (const t of tabs) t.setAttribute("aria-selected", String(t === tab));
    current = tab;
    kind = "";
    image = null;
    const mode = tab.dataset;
    facts.replaceChildren(...mode.facts.split("|").map((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      return span;
    }));
    hint.textContent = mode.hint || "";
    view.setAttribute("aria-label", mode.label);
    view.className = "pano-view";
    view.style.backgroundImage = "";
    view.style.backgroundPositionX = "";
    const img = await load(mode.src);
    if (current !== tab) return;  // another mode was picked meanwhile
    image = img;
    const wanted = mode.view || "sphere";
    kind = wanted === "sphere" && (!renderer || Math.max(img.naturalWidth, img.naturalHeight) > renderer.maxSize)
      ? "flat" : wanted;
    view.classList.add(kind);
    view.tabIndex = kind === "sphere" || kind === "strip" ? 0 : -1;
    if (kind !== "sphere") view.style.backgroundImage = `url("${mode.src}")`;
    look.yaw = 0;
    look.pitch = 0;
    look.fov = 75 * DEG;
    phase = 0;
    offset = 0;
    render();
  }

  const movable = () => kind === "sphere" || kind === "strip";

  // Drag to turn (the scene follows the finger); on the sphere, two fingers pinch to zoom.
  const pointers = new Map();
  let pinch = 0;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  view.addEventListener("pointerdown", (event) => {
    if (!movable()) return;
    drift = false;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    view.setPointerCapture(event.pointerId);
    view.classList.add("dragging");
    if (pointers.size === 2) pinch = spread();
  });
  view.addEventListener("pointermove", (event) => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    const dx = event.clientX - p.x, dy = event.clientY - p.y;
    p.x = event.clientX;
    p.y = event.clientY;
    if (kind === "strip") {
      offset -= dx;
    } else if (pointers.size === 1) {
      const perPixel = look.fov / view.clientHeight;
      look.yaw -= dx * perPixel;
      look.pitch += dy * perPixel;
    } else if (pointers.size === 2) {
      const now = spread();
      if (pinch > 0 && now > 0) look.fov *= pinch / now;
      pinch = now;
    }
    redraw();
  });
  const release = (event) => {
    pointers.delete(event.pointerId);
    pinch = 0;
    if (pointers.size === 0) view.classList.remove("dragging");
  };
  view.addEventListener("pointerup", release);
  view.addEventListener("pointercancel", release);
  // Ctrl + scroll (and a trackpad pinch, which arrives as one) zooms the sphere; plain scrolling
  // scrolls the page.
  view.addEventListener("wheel", (event) => {
    if (kind !== "sphere" || !event.ctrlKey) return;
    event.preventDefault();
    drift = false;
    look.fov *= Math.exp(event.deltaY * 0.01);
    redraw();
  }, { passive: false });
  view.addEventListener("keydown", (event) => {
    if (!movable()) return;
    const sideways = kind === "strip" ? view.clientWidth * 0.15 : look.fov * 0.15;
    const moves = kind === "strip"
      ? { ArrowLeft: () => (offset -= sideways), ArrowRight: () => (offset += sideways) }
      : {
        ArrowLeft: () => (look.yaw -= sideways), ArrowRight: () => (look.yaw += sideways),
        ArrowUp: () => (look.pitch += sideways), ArrowDown: () => (look.pitch -= sideways),
        "+": () => (look.fov /= 1.15), "=": () => (look.fov /= 1.15), "-": () => (look.fov *= 1.15),
      };
    if (!moves[event.key]) return;
    event.preventDefault();
    drift = false;
    moves[event.key]();
    redraw();
  });
  new ResizeObserver(redraw).observe(view);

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
  if (drift) requestAnimationFrame(tick);
}
