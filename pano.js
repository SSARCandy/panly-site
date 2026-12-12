// The demo: one view, three modes. Sphere and panorama are drawn in perspective with WebGL: drag
// to look around (the sphere up and down too), pinch or ctrl+scroll to zoom, arrow keys to turn; a
// slow turn until touched (none with reduced motion). The panorama covers only part of the sphere:
// it turns only left and right, level at the middle of what was shot. The fisheye is a still, round photo. Images load when their mode is first
// picked. Without WebGL, sphere and panorama show as a flat image.
const DEG = Math.PI / 180;

const VERTEX = `
attribute vec2 p;
varying vec2 q;
void main() { q = p; gl_Position = vec4(p, 0.0, 1.0); }`;

// Each pixel's ray, turned by pitch then yaw, looked up in the equirectangular image (centre =
// straight ahead). vTop, vHeight: the part of the full sphere's height the image covers.
const FRAGMENT = `
precision highp float;
varying vec2 q;
uniform sampler2D image;
uniform float yaw, pitch, tanHalf, aspect, vTop, vHeight;
const float PI = 3.141592653589793;
void main() {
  vec3 d = normalize(vec3(q.x * tanHalf * aspect, q.y * tanHalf, -1.0));
  float cp = cos(pitch), sp = sin(pitch);
  d = vec3(d.x, d.y * cp - d.z * sp, d.y * sp + d.z * cp);
  float cy = cos(yaw), sy = sin(yaw);
  d = vec3(d.x * cy - d.z * sy, d.y, d.x * sy + d.z * cy);
  float u = atan(d.x, -d.z) / (2.0 * PI) + 0.5;
  float v = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI;
  float t = (v - vTop) / vHeight;
  if (t < 0.0 || t > 1.0) { gl_FragColor = vec4(0.067, 0.078, 0.11, 1.0); return; }
  gl_FragColor = texture2D(image, vec2(fract(u), t));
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
    ["yaw", "pitch", "tanHalf", "aspect", "vTop", "vHeight"].map((n) => [n, u(n)]));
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
      gl.uniform1f(uniforms.vTop, view.vTop);
      gl.uniform1f(uniforms.vHeight, view.vHeight);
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
  let current = null;
  let image = null;
  // Look direction and vertical field of view (radians); the image's place on the sphere.
  // level: the panorama only turns left and right, at the middle of what was shot.
  const look = { yaw: 0, pitch: 0, fov: 75 * DEG, vTop: 0, vHeight: 1, level: false };
  let drift = !matchMedia("(prefers-reduced-motion: reduce)").matches;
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

  const interactive = () => renderer && current && !("still" in current.dataset);

  // The latitudes the image covers (radians), and the zoom and pitch that keep the view on it.
  function limits() {
    const top = (0.5 - look.vTop) * Math.PI;
    const bottom = (0.5 - look.vTop - look.vHeight) * Math.PI;
    const maxFov = Math.min(100 * DEG, top - bottom - 2 * DEG);
    look.fov = Math.min(Math.max(look.fov, 30 * DEG), maxFov);
    if (look.level) {
      look.pitch = (top + bottom) / 2;
      return;
    }
    const half = look.fov / 2;
    const hi = Math.min(top - half, 89 * DEG), lo = Math.max(bottom + half, -89 * DEG);
    look.pitch = Math.min(Math.max(look.pitch, lo), hi);
  }

  function render() {
    frame = 0;
    if (!interactive() || !image) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(view.clientWidth * ratio), h = Math.round(view.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    limits();
    renderer.draw(image, look);
  }
  const redraw = () => { if (!frame) frame = requestAnimationFrame(render); };

  function tick(now) {
    if (!drift) return;
    if (last && interactive() && image) {
      look.yaw += (now - last) * 0.00004;  // ~2.3° a second
      render();
    }
    last = now;
    requestAnimationFrame(tick);
  }

  async function show(tab) {
    for (const t of tabs) t.setAttribute("aria-selected", String(t === tab));
    current = tab;
    image = null;
    const mode = tab.dataset;
    facts.replaceChildren(...mode.facts.split("|").map((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      return span;
    }));
    hint.textContent = mode.hint || "";
    view.setAttribute("aria-label", mode.label);
    const still = "still" in mode;
    view.classList.toggle("still", still);
    view.classList.toggle("gl", !still && !!renderer);
    view.tabIndex = still ? -1 : 0;
    view.style.backgroundImage = "";
    const img = await load(mode.src);
    if (current !== tab) return;  // another mode was picked meanwhile
    if (still || !renderer || Math.max(img.naturalWidth, img.naturalHeight) > renderer.maxSize) {
      view.classList.remove("gl");
      view.style.backgroundImage = `url("${mode.src}")`;
      return;
    }
    image = img;
    look.yaw = 0;
    look.pitch = 0;
    look.fov = Number(mode.fov || 75) * DEG;
    look.vTop = Number(mode.vtop || 0);
    look.vHeight = Number(mode.vheight || 1);
    look.level = "level" in mode;
    render();
  }

  // Drag to turn (the scene follows the finger); two fingers pinch to zoom.
  const pointers = new Map();
  let pinch = 0;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  view.addEventListener("pointerdown", (event) => {
    if (!interactive()) return;
    drift = false;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    view.setPointerCapture(event.pointerId);
    view.classList.add("dragging");
    if (pointers.size === 2) pinch = spread();
  });
  view.addEventListener("pointermove", (event) => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    if (pointers.size === 1) {
      const perPixel = look.fov / view.clientHeight;
      look.yaw -= (event.clientX - p.x) * perPixel;
      look.pitch += (event.clientY - p.y) * perPixel;
    }
    p.x = event.clientX;
    p.y = event.clientY;
    if (pointers.size === 2) {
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
  // Ctrl + scroll (and a trackpad pinch, which arrives as one) zooms; plain scrolling scrolls the
  // page.
  view.addEventListener("wheel", (event) => {
    if (!interactive() || !event.ctrlKey) return;
    event.preventDefault();
    drift = false;
    look.fov *= Math.exp(event.deltaY * 0.01);
    redraw();
  }, { passive: false });
  view.addEventListener("keydown", (event) => {
    if (!interactive()) return;
    const step = look.fov * 0.15;
    const moves = {
      ArrowLeft: () => (look.yaw -= step), ArrowRight: () => (look.yaw += step),
      ArrowUp: () => (look.pitch += look.level ? 0 : step),
      ArrowDown: () => (look.pitch -= look.level ? 0 : step),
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
  requestAnimationFrame(tick);
}
