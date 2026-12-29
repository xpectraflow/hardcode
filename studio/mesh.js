const faceLimit = 30_000;

export function parseStl(buffer) {
  const data = new DataView(buffer);
  const count = data.byteLength >= 84 ? data.getUint32(80, true) : 0;
  let vertices;
  if (84 + count * 50 === data.byteLength) {
    if (!count || count > faceLimit)
      throw new Error("The STL triangle count is outside the preview limit.");
    vertices = Array.from({ length: count * 9 }, (_, index) => {
      const offset = 84 + Math.floor(index / 9) * 50 + 12 + (index % 9) * 4;
      return data.getFloat32(offset, true);
    });
  } else {
    const text = new TextDecoder().decode(buffer);
    const coordinate = "[+-]?(?:\\d*\\.\\d+|\\d+\\.?\\d*)(?:e[+-]?\\d+)?";
    const vertex = new RegExp(
      `^\\s*vertex\\s+(${coordinate})\\s+(${coordinate})\\s+(${coordinate})[ \\t]*\\r?$`,
      "gim",
    );
    if (!/^\s*solid\b/i.test(text) || !/^\s*endsolid\b/im.test(text))
      throw new Error("Unrecognized STL format.");
    vertices = [];
    for (const match of text.matchAll(vertex)) {
      vertices.push(Number(match[1]), Number(match[2]), Number(match[3]));
      if (vertices.length > faceLimit * 9)
        throw new Error("The STL exceeds the preview triangle limit.");
    }
  }
  if (
    !vertices.length ||
    vertices.length % 9 ||
    vertices.some((value) => !Number.isFinite(value))
  ) {
    throw new Error("The STL has invalid vertices.");
  }
  return vertices;
}

function meshGeometry(vertices) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i++) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis], vertices[i]);
    max[axis] = Math.max(max[axis], vertices[i]);
  }
  const center = min.map((value, axis) => value / 2 + max[axis] / 2);
  const extent = max.map((value, axis) => value - min[axis]);
  const radius = Math.hypot(...extent) / 2;
  if (!Number.isFinite(radius) || radius <= 0)
    throw new Error("The STL has no usable extents.");
  const faces = [];
  for (let i = 0; i < vertices.length; i += 9) {
    const face = [];
    for (let corner = 0; corner < 9; corner += 3) {
      face.push(
        center.map(
          (value, axis) => (vertices[i + corner + axis] - value) / radius,
        ),
      );
    }
    faces.push(face);
  }
  return { faces, extent };
}

export function mountMesh(canvas, vertices, onChange) {
  const { faces, extent } = meshGeometry(vertices);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable in this browser.");
  let yaw = -0.45;
  let pitch = 0.88;
  let zoom = 1;
  let wire = false;
  let drag;
  let frame;

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    context.strokeStyle = "#7194bc22";
    context.lineWidth = 1;
    context.beginPath();
    for (let x = (width / 2) % 24; x < width; x += 24) {
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    for (let y = (height / 2) % 24; y < height; y += 24) {
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.stroke();

    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    const cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const scale = Math.min(width * 0.43, height * 0.58) * zoom;
    function rotate([x, y, z]) {
      const v = x * sy + y * cy;
      return [x * cy - y * sy, v * cp - z * sp, v * sp + z * cp];
    }
    const projected = faces.map((face) => face.map(rotate));
    projected.sort((a, b) => depth(a) - depth(b));
    context.lineJoin = "round";
    context.lineWidth = 0.85;
    for (const [a, b, c] of projected) {
      const u = b.map((x, i) => x - a[i]),
        v = c.map((x, i) => x - a[i]);
      const normal = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      const light = Math.abs(
        (normal[0] * 0.21 - normal[1] * 0.39 + normal[2] * 0.89) /
          (Math.hypot(...normal) || 1),
      );
      context.beginPath();
      for (const [index, [x, y]] of [a, b, c].entries()) {
        const screenX = width / 2 + x * scale,
          screenY = height / 2 + y * scale;
        if (index) context.lineTo(screenX, screenY);
        else context.moveTo(screenX, screenY);
      }
      context.closePath();
      if (!wire) {
        context.fillStyle = `hsl(211 63% ${33 + light * 36}%)`;
        context.fill();
      }
      context.strokeStyle = wire ? "#8fbaffbd" : "#badbfa8a";
      context.stroke();
    }

    context.font = "11px Consolas, monospace";
    for (const [axis, point, color] of [
      ["X", [1, 0, 0], "#ffa3a3"],
      ["Y", [0, 1, 0], "#95e7c3"],
      ["Z", [0, 0, 1], "#a2c4ff"],
    ]) {
      const [x, y] = rotate(point);
      const left = 43,
        top = height - 40;
      context.strokeStyle = context.fillStyle = color;
      context.beginPath();
      context.moveTo(left, top);
      context.lineTo(left + x * 18, top + y * 18);
      context.stroke();
      context.fillText(axis, left + x * 26 - 3, top + y * 26 + 4);
    }
  }

  function depth(face) {
    return face[0][2] + face[1][2] + face[2][2];
  }
  function redraw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
    onChange({ zoom, wire, extent, triangles: faces.length });
  }
  function rotateBy(x, y) {
    yaw += x;
    pitch = Math.max(-Math.PI, Math.min(Math.PI, pitch + y));
    redraw();
  }
  function scaleBy(factor) {
    zoom = Math.max(0.45, Math.min(4, zoom * factor));
    redraw();
  }

  function reset() {
    yaw = -0.45;
    pitch = 0.88;
    zoom = 1;
    redraw();
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (drag || event.button !== 0) return;
    drag = [event.pointerId, event.clientX, event.clientY];
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.[0] !== event.pointerId) return;
    rotateBy(
      (event.clientX - drag[1]) * 0.011,
      (event.clientY - drag[2]) * 0.011,
    );
    drag = [event.pointerId, event.clientX, event.clientY];
  });
  canvas.addEventListener("lostpointercapture", () => {
    drag = undefined;
  });
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (document.activeElement !== canvas && !event.ctrlKey) return;
      event.preventDefault();
      scaleBy(event.deltaY < 0 ? 1.1 : 1 / 1.1);
    },
    { passive: false },
  );
  canvas.addEventListener("keydown", (event) => {
    const angles = {
      ArrowLeft: [-0.15, 0],
      ArrowRight: [0.15, 0],
      ArrowUp: [0, -0.15],
      ArrowDown: [0, 0.15],
    };
    if (Object.hasOwn(angles, event.key)) rotateBy(...angles[event.key]);
    else if (event.key === "+" || event.key === "=") scaleBy(1.17);
    else if (event.key === "-") scaleBy(1 / 1.17);
    else if (event.key === "0") reset();
    else return;
    event.preventDefault();
  });
  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  redraw();
  return {
    reset,
    zoomIn: () => scaleBy(1.17),
    zoomOut: () => scaleBy(1 / 1.17),
    toggleWire: () => {
      wire = !wire;
      redraw();
    },
    dispose: () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
