const TARGET_W = 1200;
const TARGET_H = 1800;
const DEFAULT_CLUSTER_COUNT = 7;
const MAX_PARAGRAPH_TREATMENTS = 1;
const DEFAULT_PIXELATE_MIN_BLOCKS = 2;
const DEFAULT_PIXELATE_MAX_BLOCKS = 36;

document.addEventListener("DOMContentLoaded", () => {
  const ogImg = document.getElementById("ogImg");
  const outputPane = document.getElementById("output");
  const outputCanvas = document.getElementById("ctx-o");
  const imgInput = document.getElementById("image-upload");
  const headerInput = document.getElementById("header-txt");
  const subheaderInput = document.getElementById("subheader-txt");
  const clusterCountInput = document.getElementById("cluster-count");
  const clusterCountOutput = document.getElementById("cluster-count-value");
  const pixelateMinBlocksInput = document.getElementById("pixelate-min-blocks");
  const pixelateMinBlocksOutput = document.getElementById("pixelate-min-blocks-value");
  const pixelateMaxBlocksInput = document.getElementById("pixelate-max-blocks");
  const pixelateMaxBlocksOutput = document.getElementById("pixelate-max-blocks-value");
  const generateButton = document.getElementById("generate-poster");
  const loadingWrap = document.getElementById("generation-loading");
  const loadingBar = document.getElementById("loading-bar");
  const loadingLabel = document.getElementById("loading-label");
  const loadingTrack = loadingWrap.querySelector(".loading-track");

  const overlayLayer = document.createElement("div");
  overlayLayer.className = "text-layer";
  outputPane.appendChild(overlayLayer);

  const state = {
    currentObjectUrl: "",
    srcImg: null,
    pixelator: createWebGLPixelator(),
    clusterCount: Number(clusterCountInput.value) || DEFAULT_CLUSTER_COUNT,
    pixelateMinBlocks: Number(pixelateMinBlocksInput.value) || DEFAULT_PIXELATE_MIN_BLOCKS,
    pixelateMaxBlocks: Number(pixelateMaxBlocksInput.value) || DEFAULT_PIXELATE_MAX_BLOCKS,
    sampledPixelCache: {},
    isGenerating: false,
  };

  function syncClusterCount() {
    const parsed = Number(clusterCountInput.value);
    const clamped = Number.isFinite(parsed)
      ? Math.max(Number(clusterCountInput.min), Math.min(Number(clusterCountInput.max), parsed))
      : DEFAULT_CLUSTER_COUNT;
    state.clusterCount = clamped;
    clusterCountOutput.value = String(clamped);
    clusterCountOutput.textContent = String(clamped);
  }

  function syncPixelateRange(changed) {
    const minBound = Number(pixelateMinBlocksInput.min);
    const maxBound = Number(pixelateMinBlocksInput.max);

    let minValue = Number(pixelateMinBlocksInput.value);
    let maxValue = Number(pixelateMaxBlocksInput.value);

    minValue = Number.isFinite(minValue)
      ? Math.max(minBound, Math.min(maxBound, minValue))
      : DEFAULT_PIXELATE_MIN_BLOCKS;
    maxValue = Number.isFinite(maxValue)
      ? Math.max(minBound, Math.min(maxBound, maxValue))
      : DEFAULT_PIXELATE_MAX_BLOCKS;

    if (minValue > maxValue) {
      if (changed === "min") {
        maxValue = minValue;
      } else {
        minValue = maxValue;
      }
    }

    pixelateMinBlocksInput.value = String(minValue);
    pixelateMaxBlocksInput.value = String(maxValue);

    pixelateMinBlocksOutput.value = String(minValue);
    pixelateMinBlocksOutput.textContent = String(minValue);
    pixelateMaxBlocksOutput.value = String(maxValue);
    pixelateMaxBlocksOutput.textContent = String(maxValue);

    state.pixelateMinBlocks = minValue;
    state.pixelateMaxBlocks = maxValue;
  }

  syncClusterCount();
  syncPixelateRange();

  function setLoadingState({ active, progress = 0, label = "Generating poster..." }) {
    loadingWrap.classList.toggle("is-active", active);
    loadingWrap.setAttribute("aria-hidden", String(!active));
    loadingBar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
    loadingLabel.textContent = label;
    loadingTrack.setAttribute("aria-valuenow", String(Math.round(progress)));
    outputPane.classList.toggle("is-generating", active);
    generateButton.disabled = active;
  }

  async function regenerate() {
    if (!state.srcImg || state.isGenerating) {
      return;
    }

    state.isGenerating = true;
    setLoadingState({ active: true, progress: 5, label: "Preparing image..." });
    await nextFrame();

    const headerText = headerInput.value.trim() || "CRAZY";
    const subheaderText = subheaderInput.value.trim() || "Never ever stop having a crazy time.";

    try {
      await genOutput({
        image: state.srcImg,
        canvas: outputCanvas,
        overlayLayer,
        pixelator: state.pixelator,
        sampledPixelCache: state.sampledPixelCache,
        headerText,
        subheaderText,
        clusterCount: state.clusterCount,
        pixelateMinBlocks: state.pixelateMinBlocks,
        pixelateMaxBlocks: state.pixelateMaxBlocks,
        onProgress: ({ percent, label }) => {
          setLoadingState({ active: true, progress: percent, label });
        },
      });
      setLoadingState({ active: false, progress: 100, label: "Done" });
    } finally {
      state.isGenerating = false;
    }
  }

  imgInput.addEventListener("change", () => {
    const file = imgInput.files[0];
    if (!file || !file.type.startsWith("image/")) {
      return;
    }

    if (state.currentObjectUrl) {
      URL.revokeObjectURL(state.currentObjectUrl);
    }

    state.currentObjectUrl = URL.createObjectURL(file);
    ogImg.setAttribute("src", state.currentObjectUrl);

    const loaded = new Image();
    loaded.onload = () => {
      state.srcImg = loaded;
      state.sampledPixelCache = {};
      void regenerate();
    };
    loaded.src = state.currentObjectUrl;
  });

  clusterCountInput.addEventListener("input", syncClusterCount);
  pixelateMinBlocksInput.addEventListener("input", () => {
    syncPixelateRange("min");
  });
  pixelateMaxBlocksInput.addEventListener("input", () => {
    syncPixelateRange("max");
  });
  generateButton.addEventListener("click", () => {
    void regenerate();
  });
  headerInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      void regenerate();
    }
  });
  subheaderInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      void regenerate();
    }
  });
});

async function genOutput({
  image,
  canvas,
  overlayLayer,
  pixelator,
  sampledPixelCache,
  headerText,
  subheaderText,
  clusterCount,
  pixelateMinBlocks,
  pixelateMaxBlocks,
  onProgress,
}) {
  onProgress?.({ percent: 10, label: "Sizing canvas..." });
  canvas.width = TARGET_W;
  canvas.height = TARGET_H;
  await nextFrame();

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return;
  }

  clearOverlays(overlayLayer);
  let originalImageData;
  let points;
  let pixelToPoint;

  const canUseSampleCache =
    sampledPixelCache &&
    sampledPixelCache.image === image &&
    sampledPixelCache.width === TARGET_W &&
    sampledPixelCache.height === TARGET_H;

  if (canUseSampleCache) {
    onProgress?.({ percent: 20, label: "Using cached samples..." });
    originalImageData = sampledPixelCache.originalImageData;
    points = sampledPixelCache.points;
    pixelToPoint = sampledPixelCache.pixelToPoint;
  } else {
    onProgress?.({ percent: 20, label: "Cropping source..." });
    drawCoverCrop(ctx, image, TARGET_W, TARGET_H);
    await nextFrame();

    onProgress?.({ percent: 35, label: "Sampling pixels..." });
    originalImageData = ctx.getImageData(0, 0, TARGET_W, TARGET_H);
    ({ points, pixelToPoint } = extractPointsFromImageData(originalImageData));

    if (sampledPixelCache) {
      sampledPixelCache.image = image;
      sampledPixelCache.width = TARGET_W;
      sampledPixelCache.height = TARGET_H;
      sampledPixelCache.originalImageData = originalImageData;
      sampledPixelCache.points = points;
      sampledPixelCache.pixelToPoint = pixelToPoint;
    }
  }

  if (!points.length) {
    return;
  }
  await nextFrame();

  onProgress?.({ percent: 55, label: "Clustering colors..." });
  const safeK = Math.max(2, Math.min(clusterCount, points.length));
  const clustering = skmeans(points, safeK, "kmpp", 100);
  const clusters = buildClusterSummaries(clustering, points, pixelToPoint, TARGET_W, TARGET_H);
  await nextFrame();

  onProgress?.({ percent: 75, label: "Applying treatments..." });
  const primaryCluster = selectPrimaryCluster(clusters);
  const orderedClusters = orderClustersByDistance(primaryCluster, clusters);
  const treatmentPlan = assignTreatments(orderedClusters);
  const composedData = composeTreatments({
    source: originalImageData,
    clusters,
    treatmentPlan,
    pixelator,
    pixelateMinBlocks,
    pixelateMaxBlocks,
  });
  await nextFrame();

  onProgress?.({ percent: 90, label: "Drawing poster..." });
  ctx.putImageData(composedData, 0, 0);
  placeTextOverlays({
    overlayLayer,
    clusters,
    treatmentPlan,
    headerText,
    subheaderText,
    width: TARGET_W,
    height: TARGET_H,
  });
  await nextFrame();
  onProgress?.({ percent: 100, label: "Poster ready" });
}

function drawCoverCrop(ctx, img, targetW, targetH) {
  const targetRatio = targetW / targetH;
  const imageRatio = img.naturalWidth / img.naturalHeight;

  let sx = 0;
  let sy = 0;
  let sWidth = img.naturalWidth;
  let sHeight = img.naturalHeight;

  if (imageRatio > targetRatio) {
    sWidth = Math.floor(img.naturalHeight * targetRatio);
    sx = Math.floor((img.naturalWidth - sWidth) / 2);
  } else {
    sHeight = Math.floor(img.naturalWidth / targetRatio);
    sy = Math.floor((img.naturalHeight - sHeight) / 2);
  }

  ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, targetW, targetH);
}

function extractPointsFromImageData(imageData) {
  const { data, width, height } = imageData;
  const points = [];
  const pixelToPoint = new Int32Array(width * height);

  for (let p = 0; p < width * height; p += 1) {
    const i = p * 4;
    if (data[i + 3] === 0) {
      pixelToPoint[p] = -1;
      continue;
    }

    const pointIndex = points.length;
    points.push([data[i], data[i + 1], data[i + 2]]);
    pixelToPoint[p] = pointIndex;
  }

  return { points, pixelToPoint };
}

function buildClusterSummaries(clustering, points, pixelToPoint, width, height) {
  const summaries = clustering.centroids.map((centroid, clusterIndex) => ({
    index: clusterIndex,
    centroid,
    pixelIndexes: [],
    count: 0,
    centerXSum: 0,
    centerYSum: 0,
    colorFreq: new Map(),
    centerX: 0,
    centerY: 0,
    dominantColor: [0, 0, 0],
  }));

  for (let p = 0; p < pixelToPoint.length; p += 1) {
    const pointIndex = pixelToPoint[p];
    if (pointIndex < 0) {
      continue;
    }

    const clusterIndex = clustering.idxs[pointIndex];
    const summary = summaries[clusterIndex];
    summary.pixelIndexes.push(p);
    summary.count += 1;

    const x = p % width;
    const y = Math.floor(p / width);
    summary.centerXSum += x;
    summary.centerYSum += y;

    const color = points[pointIndex];
    const key = color.join(",");
    summary.colorFreq.set(key, (summary.colorFreq.get(key) || 0) + 1);
  }

  for (const summary of summaries) {
    if (summary.count > 0) {
      summary.centerX = summary.centerXSum / summary.count;
      summary.centerY = summary.centerYSum / summary.count;
      summary.dominantColor = parseColorKey(mostFrequentColor(summary.colorFreq));
    }
  }

  return summaries;
}

function selectPrimaryCluster(clusters) {
  let best = clusters[0];
  for (const cluster of clusters) {
    if (cluster.count > best.count) {
      best = cluster;
    }
  }
  return best;
}

function orderClustersByDistance(primary, clusters) {
  const others = clusters
    .filter((cluster) => cluster.index !== primary.index)
    .map((cluster) => ({
      ...cluster,
      distanceToPrimary: colorDistance(cluster.centroid, primary.centroid),
    }))
    .sort((a, b) => a.distanceToPrimary - b.distanceToPrimary);

  return [primary, ...others];
}

function assignTreatments(orderedClusters) {
  const primary = orderedClusters[0];
  const plan = new Map();
  plan.set(primary.index, { type: "solid-h1", order: 0, distNorm: 0 });

  if (orderedClusters.length === 1) {
    return plan;
  }

  const secondary = orderedClusters.slice(1);
  const terminal = secondary[secondary.length - 1];
  const maxDist = Math.max(...secondary.map((cluster) => cluster.distanceToPrimary), 1);

  let pCount = 0;
  for (let i = 0; i < secondary.length; i += 1) {
    const cluster = secondary[i];
    const order = i + 1;

    if (cluster.index === terminal.index) {
      plan.set(cluster.index, {
        type: "original-terminal",
        order,
        distNorm: cluster.distanceToPrimary / maxDist,
      });
      continue;
    }

    const oddOrder = order % 2 === 1;
    const distNorm = cluster.distanceToPrimary / maxDist;

    if (oddOrder) {
      plan.set(cluster.index, { type: "pixelate", order, distNorm });
      continue;
    }

    const shouldUseParagraph = pCount < MAX_PARAGRAPH_TREATMENTS && Math.random() < 0.5;
    if (shouldUseParagraph) {
      pCount += 1;
      plan.set(cluster.index, { type: "solid-p", order, distNorm });
    } else {
      plan.set(cluster.index, { type: "pixelate", order, distNorm });
    }
  }

  return plan;
}

function composeTreatments({
  source,
  clusters,
  treatmentPlan,
  pixelator,
  pixelateMinBlocks,
  pixelateMaxBlocks,
}) {
  const output = new ImageData(new Uint8ClampedArray(source.data), source.width, source.height);
  const pixelatedCache = new Map();
  const clusterByIndex = new Map(clusters.map((cluster) => [cluster.index, cluster]));

  for (const [clusterIndex, treatment] of treatmentPlan.entries()) {
    const cluster = clusterByIndex.get(clusterIndex);
    if (!cluster || cluster.pixelIndexes.length === 0) {
      continue;
    }

    if (treatment.type === "solid-h1" || treatment.type === "solid-p") {
      paintClusterWithSolid(output.data, cluster.pixelIndexes, cluster.dominantColor);
      continue;
    }

    if (treatment.type === "pixelate") {
      const blocks = Math.round(
        pixelateMinBlocks + (pixelateMaxBlocks - pixelateMinBlocks) * treatment.distNorm,
      );
      const cacheKey = `b${blocks}`;

      if (!pixelatedCache.has(cacheKey)) {
        pixelatedCache.set(cacheKey, pixelator.render(source, blocks));
      }

      const filtered = pixelatedCache.get(cacheKey);
      copyClusterFromImageData(output.data, filtered.data, cluster.pixelIndexes);
    }
  }

  return output;
}

function paintClusterWithSolid(targetData, pixelIndexes, color) {
  for (const p of pixelIndexes) {
    const i = p * 4;
    targetData[i] = color[0];
    targetData[i + 1] = color[1];
    targetData[i + 2] = color[2];
  }
}

function copyClusterFromImageData(targetData, sourceData, pixelIndexes) {
  for (const p of pixelIndexes) {
    const i = p * 4;
    targetData[i] = sourceData[i];
    targetData[i + 1] = sourceData[i + 1];
    targetData[i + 2] = sourceData[i + 2];
    targetData[i + 3] = sourceData[i + 3];
  }
}

function placeTextOverlays({
  overlayLayer,
  clusters,
  treatmentPlan,
  headerText,
  subheaderText,
  width,
  height,
}) {
  const clusterByIndex = new Map(clusters.map((cluster) => [cluster.index, cluster]));

  for (const [clusterIndex, treatment] of treatmentPlan.entries()) {
    const cluster = clusterByIndex.get(clusterIndex);
    if (!cluster) {
      continue;
    }

    if (treatment.type === "solid-h1") {
      const el = document.createElement("h1");
      el.className = "cluster-h1";
      el.textContent = headerText;
      positionOverlay(el, cluster.centerX, cluster.centerY, width, height);
      overlayLayer.appendChild(el);
    }

    if (treatment.type === "solid-p") {
      const el = document.createElement("p");
      el.className = "cluster-p";
      el.textContent = subheaderText;
      positionOverlay(el, cluster.centerX, cluster.centerY, width, height);
      overlayLayer.appendChild(el);
    }
  }
}

function positionOverlay(el, x, y, width, height) {
  const leftPct = (x / width) * 100;
  const topPct = (y / height) * 100;
  el.style.left = `${leftPct}%`;
  el.style.top = `${topPct}%`;
}

function clearOverlays(overlayLayer) {
  while (overlayLayer.firstChild) {
    overlayLayer.removeChild(overlayLayer.firstChild);
  }
}

function createWebGLPixelator() {
  const glCanvas = document.createElement("canvas");
  const gl = glCanvas.getContext("webgl", { premultipliedAlpha: false });

  if (!gl) {
    return {
      render(sourceImageData) {
        return sourceImageData;
      },
    };
  }

  const vertexSrc = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = (a_pos + 1.0) * 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fragmentSrc = `
    precision mediump float;
    uniform sampler2D u_tex;
    uniform vec2 u_size;
    uniform vec2 u_blocks;
    varying vec2 v_uv;

    void main() {
      vec2 pixel = v_uv * u_size;
      vec2 blockSize = u_size / u_blocks;
      vec2 block = floor(pixel / blockSize);
      vec2 samplePixel = (block + 0.5) * blockSize;
      vec2 sampleUV = samplePixel / u_size;

      vec4 col = texture2D(u_tex, sampleUV);
      col.rgb = floor(col.rgb * 4.0) / 4.0;
      gl_FragColor = col;
    }
  `;

  const program = createProgram(gl, vertexSrc, fragmentSrc);
  gl.useProgram(program);

  const posLoc = gl.getAttribLocation(program, "a_pos");
  const uSize = gl.getUniformLocation(program, "u_size");
  const uBlocks = gl.getUniformLocation(program, "u_blocks");

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  return {
    render(sourceImageData, blocks) {
      const width = sourceImageData.width;
      const height = sourceImageData.height;
      glCanvas.width = width;
      glCanvas.height = height;
      gl.viewport(0, 0, width, height);

      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        sourceImageData.data,
      );

      gl.uniform2f(uSize, width, height);
      gl.uniform2f(uBlocks, blocks, (blocks * height) / width);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      const out = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);

      flipImageDataY(out, width, height);
      return new ImageData(new Uint8ClampedArray(out), width, height);
    },
  };
}

function createProgram(gl, vertexSrc, fragmentSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "Program link failed");
  }

  return program;
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "Shader compile failed");
  }

  return shader;
}

function flipImageDataY(data, width, height) {
  const rowSize = width * 4;
  const temp = new Uint8Array(rowSize);
  for (let y = 0; y < Math.floor(height / 2); y += 1) {
    const top = y * rowSize;
    const bottom = (height - y - 1) * rowSize;
    temp.set(data.subarray(top, top + rowSize));
    data.copyWithin(top, bottom, bottom + rowSize);
    data.set(temp, bottom);
  }
}

function colorDistance(a, b) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function mostFrequentColor(freqMap) {
  let bestColor = "0,0,0";
  let bestCount = -1;

  for (const [color, count] of freqMap.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestColor = color;
    }
  }

  return bestColor;
}

function parseColorKey(key) {
  return key.split(",").map((v) => Number(v));
}

function nextFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}