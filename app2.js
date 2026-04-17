const TARGET_W = 1200;
const TARGET_H = 1800;
const DEFAULT_CLUSTER_COUNT = 7;

const DEFAULT_SCALE_FACTOR = 2;
const DEFAULT_DUPLICATE_COUNT = 8;
const DEFAULT_STRETCH_PIXELS = 300;

document.addEventListener("DOMContentLoaded", () => {
  const ogImg = document.getElementById("ogImg");
  const outputPane = document.getElementById("output");
  const outputCanvas = document.getElementById("ctx-o");
  const imgInput = document.getElementById("image-upload");
  const clusterCountInput = document.getElementById("cluster-count");
  const clusterCountOutput = document.getElementById("cluster-count-value");
  const scaleFactorInput = document.getElementById("scale-factor");
  const scaleFactorOutput = document.getElementById("scale-factor-value");
  const duplicateCountInput = document.getElementById("duplicate-count");
  const duplicateCountOutput = document.getElementById("duplicate-count-value");
  const stretchPixelsInput = document.getElementById("stretch-pixels");
  const stretchPixelsOutput = document.getElementById("stretch-pixels-value");
  const generateButton = document.getElementById("generate-poster");
  const loadingWrap = document.getElementById("generation-loading");
  const loadingBar = document.getElementById("loading-bar");
  const loadingLabel = document.getElementById("loading-label");
  const loadingTrack = loadingWrap?.querySelector(".loading-track");

  if (
    !ogImg ||
    !outputPane ||
    !outputCanvas ||
    !imgInput ||
    !clusterCountInput ||
    !clusterCountOutput ||
    !scaleFactorInput ||
    !scaleFactorOutput ||
    !duplicateCountInput ||
    !duplicateCountOutput ||
    !stretchPixelsInput ||
    !stretchPixelsOutput ||
    !generateButton ||
    !loadingWrap ||
    !loadingBar ||
    !loadingLabel ||
    !loadingTrack
  ) {
    console.error("app2.js: missing required DOM elements");
    return;
  }

  const state = {
    currentObjectUrl: "",
    sourceImage: null,
    isGenerating: false,
    clusterCount: Number(clusterCountInput.value) || DEFAULT_CLUSTER_COUNT,
    scaleFactor: Number(scaleFactorInput.value) || DEFAULT_SCALE_FACTOR,
    duplicateCount: Number(duplicateCountInput.value) || DEFAULT_DUPLICATE_COUNT,
    stretchPixels: Number(stretchPixelsInput.value) || DEFAULT_STRETCH_PIXELS,
    sampleCache: {
      image: null,
      imageData: null,
      points: null,
    },
    pixelStretcher: createGpuPixelStretcher(),
  };

  function syncClusterCount() {
    const parsed = Number(clusterCountInput.value);
    const min = Number(clusterCountInput.min || 2);
    const max = Number(clusterCountInput.max || 12);
    const clamped = Number.isFinite(parsed)
      ? Math.max(min, Math.min(max, parsed))
      : DEFAULT_CLUSTER_COUNT;

    state.clusterCount = clamped;
    clusterCountInput.value = String(clamped);
    clusterCountOutput.value = String(clamped);
    clusterCountOutput.textContent = String(clamped);
  }

  function syncScaleFactor() {
    const parsed = Number(scaleFactorInput.value);
    const min = Number(scaleFactorInput.min || 1);
    const max = Number(scaleFactorInput.max || 5);
    const clamped = Number.isFinite(parsed)
      ? Math.max(min, Math.min(max, parsed))
      : DEFAULT_SCALE_FACTOR;

    state.scaleFactor = clamped;
    scaleFactorInput.value = String(clamped);
    scaleFactorOutput.value = clamped.toFixed(1);
    scaleFactorOutput.textContent = clamped.toFixed(1);
  }

  function syncDuplicateCount() {
    const parsed = Number(duplicateCountInput.value);
    const min = Number(duplicateCountInput.min || 1);
    const max = Number(duplicateCountInput.max || 20);
    const clamped = Number.isFinite(parsed)
      ? Math.round(Math.max(min, Math.min(max, parsed)))
      : DEFAULT_DUPLICATE_COUNT;

    state.duplicateCount = clamped;
    duplicateCountInput.value = String(clamped);
    duplicateCountOutput.value = String(clamped);
    duplicateCountOutput.textContent = String(clamped);
  }

  function syncStretchPixels() {
    const parsed = Number(stretchPixelsInput.value);
    const min = Number(stretchPixelsInput.min || 100);
    const max = Number(stretchPixelsInput.max || 10000);
    const clamped = Number.isFinite(parsed)
      ? Math.round(Math.max(min, Math.min(max, parsed)))
      : DEFAULT_STRETCH_PIXELS;

    state.stretchPixels = clamped;
    stretchPixelsInput.value = String(clamped);
    stretchPixelsOutput.value = String(clamped);
    stretchPixelsOutput.textContent = String(clamped);
  }

  function setLoadingState({ active, progress = 0, percent, label = "Generating poster..." }) {
    const rawProgress = Number.isFinite(progress) ? progress : percent;
    const safeProgress = Math.max(0, Math.min(100, Number(rawProgress) || 0));
    loadingWrap.classList.toggle("is-active", active);
    loadingWrap.setAttribute("aria-hidden", String(!active));
    loadingBar.style.width = `${safeProgress}%`;
    loadingLabel.textContent = label;
    loadingTrack.setAttribute("aria-valuenow", String(Math.round(safeProgress)));
    outputPane.classList.toggle("is-generating", active);
    generateButton.disabled = active;
  }

  async function regenerate() {
    if (!state.sourceImage || state.isGenerating) {
      return;
    }

    state.isGenerating = true;
    setLoadingState({ active: true, progress: 0, label: "Preparing..." });

    try {
      await generatePoster({
        image: state.sourceImage,
        canvas: outputCanvas,
        clusterCount: state.clusterCount,
        treatmentSettings: {
          scaleFactor: state.scaleFactor,
          duplicateCount: state.duplicateCount,
          stretchPixels: state.stretchPixels,
        },
        sampleCache: state.sampleCache,
        pixelStretcher: state.pixelStretcher,
        onProgress: (update) => setLoadingState({ active: true, ...update }),
      });
      setLoadingState({ active: true, progress: 100, label: "Poster ready" });
    } catch (error) {
      console.error("Poster generation failed", error);
      setLoadingState({ active: true, progress: 0, label: "Generation failed" });
    } finally {
      state.isGenerating = false;
      setTimeout(() => {
        setLoadingState({ active: false, progress: 0, label: "Generating poster..." });
      }, 250);
    }
  }

  function setSourceImage(img) {
    state.sourceImage = img;
    state.sampleCache.image = null;
    state.sampleCache.imageData = null;
    state.sampleCache.points = null;
  }

  imgInput.addEventListener("change", () => {
    const file = imgInput.files?.[0];
    if (!file) {
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    if (state.currentObjectUrl) {
      URL.revokeObjectURL(state.currentObjectUrl);
    }
    state.currentObjectUrl = objectUrl;

    const uploaded = new Image();
    uploaded.onload = () => {
      ogImg.src = objectUrl;
      setSourceImage(uploaded);
    };
    uploaded.onerror = () => {
      console.error("Failed to load uploaded image");
    };
    uploaded.src = objectUrl;
  });

  ogImg.addEventListener("load", () => {
    if (!state.sourceImage) {
      setSourceImage(ogImg);
    }
  });

  syncClusterCount();
  syncScaleFactor();
  syncDuplicateCount();
  syncStretchPixels();
  clusterCountInput.addEventListener("input", syncClusterCount);
  scaleFactorInput.addEventListener("input", syncScaleFactor);
  duplicateCountInput.addEventListener("input", syncDuplicateCount);
  stretchPixelsInput.addEventListener("input", syncStretchPixels);
  generateButton.addEventListener("click", regenerate);

  if (ogImg.complete && ogImg.naturalWidth > 0) {
    setSourceImage(ogImg);
  }
});

async function generatePoster({
  image,
  canvas,
  clusterCount,
  treatmentSettings,
  sampleCache,
  pixelStretcher,
  onProgress,
}) {
  onProgress?.({ progress: 10, label: "Sizing canvas..." });
  canvas.width = TARGET_W;
  canvas.height = TARGET_H;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Could not get 2D context");
  }

  let sourceImageData;
  let points;

  const cacheHit =
    sampleCache.image === image &&
    sampleCache.imageData &&
    sampleCache.points &&
    sampleCache.imageData.width === TARGET_W &&
    sampleCache.imageData.height === TARGET_H;

  if (cacheHit) {
    sourceImageData = sampleCache.imageData;
    points = sampleCache.points;
  } else {
    onProgress?.({ progress: 25, label: "Sampling image pixels..." });
    ctx.clearRect(0, 0, TARGET_W, TARGET_H);
    drawCoverCrop(ctx, image, TARGET_W, TARGET_H);
    sourceImageData = ctx.getImageData(0, 0, TARGET_W, TARGET_H);
    points = extractRgbPoints(sourceImageData);

    sampleCache.image = image;
    sampleCache.imageData = sourceImageData;
    sampleCache.points = points;
  }

  await nextFrame();

  onProgress?.({ progress: 50, label: "Clustering image..." });
  const k = Math.max(2, Math.min(clusterCount, points.length));
  const clustering = skmeans(points, k, "kmpp", 100);
  const clusters = buildClusterSummaries(clustering, sourceImageData.width, sourceImageData.height);
  const treatmentPlan = assignTreatmentPlan(clusters, treatmentSettings);

  await nextFrame();

  onProgress?.({ progress: 75, label: "Applying treatments..." });
  const output = composeTreatments({
    sourceImageData,
    clusters,
    clusteringIdxs: clustering.idxs,
    treatmentPlan,
    pixelStretcher,
  });

  await nextFrame();

  onProgress?.({ progress: 95, label: "Rendering poster..." });
  ctx.putImageData(output, 0, 0);
}

function drawCoverCrop(ctx, img, targetW, targetH) {
  const targetRatio = targetW / targetH;
  const imageRatio = img.naturalWidth / img.naturalHeight;

  let sx = 0;
  let sy = 0;
  let sWidth = img.naturalWidth;
  let sHeight = img.naturalHeight;

  if (imageRatio > targetRatio) {
    sWidth = img.naturalHeight * targetRatio;
    sx = (img.naturalWidth - sWidth) * 0.5;
  } else {
    sHeight = img.naturalWidth / targetRatio;
    sy = (img.naturalHeight - sHeight) * 0.5;
  }

  ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, targetW, targetH);
}

function extractRgbPoints(imageData) {
  const { data, width, height } = imageData;
  const total = width * height;
  const points = new Array(total);

  for (let p = 0; p < total; p += 1) {
    const offset = p * 4;
    points[p] = [data[offset], data[offset + 1], data[offset + 2]];
  }

  return points;
}

function buildClusterSummaries(clustering, width, height) {
  const clusters = clustering.centroids.map((centroid, index) => ({
    index,
    centroid,
    pixelIndexes: [],
    centerXSum: 0,
    centerYSum: 0,
    centerX: 0,
    centerY: 0,
    bounds: { minX: width, minY: height, maxX: 0, maxY: 0 },
  }));

  for (let p = 0; p < clustering.idxs.length; p += 1) {
    const clusterIndex = clustering.idxs[p];
    const cluster = clusters[clusterIndex];

    const y = Math.floor(p / width);
    const x = p % width;

    cluster.pixelIndexes.push(p);
    cluster.centerXSum += x;
    cluster.centerYSum += y;
    cluster.bounds.minX = Math.min(cluster.bounds.minX, x);
    cluster.bounds.maxX = Math.max(cluster.bounds.maxX, x);
    cluster.bounds.minY = Math.min(cluster.bounds.minY, y);
    cluster.bounds.maxY = Math.max(cluster.bounds.maxY, y);
  }

  for (const cluster of clusters) {
    const count = cluster.pixelIndexes.length || 1;
    cluster.centerX = cluster.centerXSum / count;
    cluster.centerY = cluster.centerYSum / count;
  }

  return clusters;
}

function assignTreatmentPlan(clusters, settings) {
  const plan = new Map();
  const treatmentTypes = ["scale", "vertical-duplicate", "pixel-stretch"];

  const scaleFactor = Number(settings?.scaleFactor) || DEFAULT_SCALE_FACTOR;
  const duplicateCount = Number(settings?.duplicateCount) || DEFAULT_DUPLICATE_COUNT;
  const stretchPixels = Number(settings?.stretchPixels) || DEFAULT_STRETCH_PIXELS;

  for (const cluster of clusters) {
    const type = treatmentTypes[Math.floor(Math.random() * treatmentTypes.length)];

    if (type === "scale") {
      plan.set(cluster.index, {
        type,
        scaleFactor,
      });
    } else if (type === "vertical-duplicate") {
      plan.set(cluster.index, {
        type,
        duplicateCount,
      });
    } else {
      plan.set(cluster.index, {
        type,
        stretchAmount: stretchPixels,
      });
    }
  }

  return plan;
}

function composeTreatments({
  sourceImageData,
  clusters,
  clusteringIdxs,
  treatmentPlan,
  pixelStretcher,
}) {
  const width = sourceImageData.width;
  const height = sourceImageData.height;
  const source = sourceImageData.data;
  const output = new ImageData(new Uint8ClampedArray(source), width, height);

  for (const cluster of clusters) {
    const treatment = treatmentPlan.get(cluster.index);
    if (!treatment) {
      continue;
    }

    if (treatment.type === "scale") {
      applyScaleTreatment({
        output,
        source,
        cluster,
        clusterIndexByPixel: clusteringIdxs,
        scaleFactor: treatment.scaleFactor,
      });
    } else if (treatment.type === "vertical-duplicate") {
      applyVerticalDuplicateTreatment({
        output,
        cluster,
        duplicateCount: treatment.duplicateCount,
      });
    } else {
      applyPixelStretchTreatment({
        output,
        cluster,
        stretchAmount: treatment.stretchAmount,
        pixelStretcher,
      });
    }
  }

  return output;
}

function applyScaleTreatment({ output, source, cluster, clusterIndexByPixel, scaleFactor }) {
  const width = output.width;
  const height = output.height;
  const { centerX, centerY } = cluster;
  const bounds = cluster.bounds;

  const halfW = (bounds.maxX - bounds.minX + 1) * scaleFactor * 0.5;
  const halfH = (bounds.maxY - bounds.minY + 1) * scaleFactor * 0.5;

  const minX = Math.max(0, Math.floor(centerX - halfW));
  const maxX = Math.min(width - 1, Math.ceil(centerX + halfW));
  const minY = Math.max(0, Math.floor(centerY - halfH));
  const maxY = Math.min(height - 1, Math.ceil(centerY + halfH));

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const srcX = Math.round(centerX + (x - centerX) / scaleFactor);
      const srcY = Math.round(centerY + (y - centerY) / scaleFactor);

      if (srcX < 0 || srcX >= width || srcY < 0 || srcY >= height) {
        continue;
      }

      const srcPixel = srcY * width + srcX;
      if (clusterIndexByPixel[srcPixel] !== cluster.index) {
        continue;
      }

      const dstPixel = y * width + x;
      const srcOffset = srcPixel * 4;
      const dstOffset = dstPixel * 4;

      output.data[dstOffset] = source[srcOffset];
      output.data[dstOffset + 1] = source[srcOffset + 1];
      output.data[dstOffset + 2] = source[srcOffset + 2];
      output.data[dstOffset + 3] = source[srcOffset + 3];
    }
  }
}

function applyVerticalDuplicateTreatment({ output, cluster, duplicateCount }) {
  const width = output.width;
  const height = output.height;
  const clusterHeight = cluster.bounds.maxY - cluster.bounds.minY + 1;

  for (let copy = 1; copy < duplicateCount; copy += 1) {
    const yShift = clusterHeight * copy;

    for (const srcPixel of cluster.pixelIndexes) {
      const srcY = Math.floor(srcPixel / width);
      const srcX = srcPixel % width;
      const dstY = srcY + yShift;

      if (dstY >= height) {
        continue;
      }

      const dstPixel = dstY * width + srcX;
      const srcOffset = srcPixel * 4;
      const dstOffset = dstPixel * 4;

      output.data[dstOffset] = output.data[srcOffset];
      output.data[dstOffset + 1] = output.data[srcOffset + 1];
      output.data[dstOffset + 2] = output.data[srcOffset + 2];
      output.data[dstOffset + 3] = output.data[srcOffset + 3];
    }
  }
}

function applyPixelStretchTreatment({
  output,
  cluster,
  stretchAmount,
  pixelStretcher,
}) {
  if (!pixelStretcher) {
    return;
  }

  const width = output.width;
  const height = output.height;

  const mask = new Uint8Array(width * height);
  for (const pixel of cluster.pixelIndexes) {
    mask[pixel] = 255;
  }

  const expandedBounds = {
    minX: Math.max(0, Math.floor(cluster.bounds.minX - stretchAmount)),
    minY: Math.max(0, Math.floor(cluster.bounds.minY - stretchAmount)),
    maxX: Math.min(width - 1, Math.ceil(cluster.bounds.maxX + stretchAmount)),
    maxY: Math.min(height - 1, Math.ceil(cluster.bounds.maxY + stretchAmount)),
  };

  const stretchedRoi = pixelStretcher.stretchRoi({
    imageData: output,
    mask,
    bounds: cluster.bounds,
    expandedBounds,
    centerX: cluster.centerX,
    centerY: cluster.centerY,
    stretchAmount,
  });

  if (!stretchedRoi) {
    return;
  }

  blitRoiToImageData(output, stretchedRoi, expandedBounds);
}

function createGpuPixelStretcher() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", {
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });

  if (!gl) {
    console.warn("WebGL unavailable; pixel stretch treatment disabled");
    return null;
  }

  const vertexSrc = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = vec2((a_pos.x + 1.0) * 0.5, 1.0 - (a_pos.y + 1.0) * 0.5);
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fragmentSrc = `
    precision highp float;

    uniform sampler2D u_image;
    uniform sampler2D u_mask;
    uniform vec2 u_size;
    uniform vec4 u_expandedBounds;
    uniform vec2 u_center;
    uniform float u_stretch;

    varying vec2 v_uv;

    vec4 sampleImage(vec2 pixel) {
      vec2 uv = pixel / u_size;
      return texture2D(u_image, uv);
    }

    float sampleMask(vec2 pixel) {
      vec2 uv = pixel / u_size;
      return texture2D(u_mask, uv).r;
    }

    void main() {
      vec2 pixel = v_uv * u_size;
      vec4 baseColor = texture2D(u_image, v_uv);

      if (
        pixel.x < u_expandedBounds.x || pixel.x > u_expandedBounds.z ||
        pixel.y < u_expandedBounds.y || pixel.y > u_expandedBounds.w
      ) {
        gl_FragColor = baseColor;
        return;
      }

      float insideMask = sampleMask(pixel);
      if (insideMask > 0.5) {
        gl_FragColor = baseColor;
        return;
      }

      vec2 dir = normalize(u_center - pixel);
      float maxSteps = 96.0;
      float found = 0.0;
      vec4 foundColor = baseColor;

      for (int i = 1; i <= 96; i++) {
        float t = float(i) / maxSteps;
        vec2 probe = pixel + dir * (u_stretch * t);

        if (
          probe.x < u_expandedBounds.x || probe.x > u_expandedBounds.z ||
          probe.y < u_expandedBounds.y || probe.y > u_expandedBounds.w
        ) {
          continue;
        }

        float m = sampleMask(probe);
        if (m > 0.5 && found < 0.5) {
          found = 1.0;
          foundColor = sampleImage(probe);
        }
      }

      if (found > 0.5) {
        gl_FragColor = foundColor;
      } else {
        gl_FragColor = baseColor;
      }
    }
  `;

  const program = createProgram(gl, vertexSrc, fragmentSrc);
  gl.useProgram(program);

  const posLoc = gl.getAttribLocation(program, "a_pos");
  const uImage = gl.getUniformLocation(program, "u_image");
  const uMask = gl.getUniformLocation(program, "u_mask");
  const uSize = gl.getUniformLocation(program, "u_size");
  const uExpandedBounds = gl.getUniformLocation(program, "u_expandedBounds");
  const uCenter = gl.getUniformLocation(program, "u_center");
  const uStretch = gl.getUniformLocation(program, "u_stretch");

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const imageTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, imageTexture);
  configureTexture(gl);

  const maskTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, maskTexture);
  configureTexture(gl);

  return {
    stretchRoi({ imageData, mask, bounds, expandedBounds, centerX, centerY, stretchAmount }) {
      const width = imageData.width;
      const height = imageData.height;

      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, imageTexture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        imageData.data,
      );

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskTexture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.LUMINANCE,
        width,
        height,
        0,
        gl.LUMINANCE,
        gl.UNSIGNED_BYTE,
        mask,
      );

      gl.uniform1i(uImage, 0);
      gl.uniform1i(uMask, 1);
      gl.uniform2f(uSize, width, height);
      gl.uniform4f(
        uExpandedBounds,
        expandedBounds.minX,
        expandedBounds.minY,
        expandedBounds.maxX,
        expandedBounds.maxY,
      );
      gl.uniform2f(uCenter, centerX, centerY);
      gl.uniform1f(uStretch, stretchAmount);

      gl.drawArrays(gl.TRIANGLES, 0, 6);

      const roiWidth = expandedBounds.maxX - expandedBounds.minX + 1;
      const roiHeight = expandedBounds.maxY - expandedBounds.minY + 1;
      const raw = new Uint8Array(roiWidth * roiHeight * 4);

      // WebGL readPixels uses bottom-left origin, so flip rows after reading.
      gl.readPixels(
        expandedBounds.minX,
        height - (expandedBounds.maxY + 1),
        roiWidth,
        roiHeight,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        raw,
      );

      flipRows(raw, roiWidth, roiHeight);
      return raw;
    },
  };
}

function blitRoiToImageData(imageData, roi, bounds) {
  const width = imageData.width;
  const roiWidth = bounds.maxX - bounds.minX + 1;
  const roiHeight = bounds.maxY - bounds.minY + 1;

  let i = 0;
  for (let y = 0; y < roiHeight; y += 1) {
    const dstY = bounds.minY + y;
    for (let x = 0; x < roiWidth; x += 1) {
      const dstX = bounds.minX + x;
      const dstOffset = (dstY * width + dstX) * 4;

      imageData.data[dstOffset] = roi[i];
      imageData.data[dstOffset + 1] = roi[i + 1];
      imageData.data[dstOffset + 2] = roi[i + 2];
      imageData.data[dstOffset + 3] = roi[i + 3];

      i += 4;
    }
  }
}

function configureTexture(gl) {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
}

function createProgram(gl, vertexSrc, fragmentSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || "unknown";
    throw new Error(`WebGL link error: ${info}`);
  }

  return program;
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || "unknown";
    throw new Error(`WebGL shader compile error: ${info}`);
  }

  return shader;
}

function flipRows(data, width, height) {
  const rowStride = width * 4;
  const tmp = new Uint8Array(rowStride);
  const half = Math.floor(height / 2);

  for (let y = 0; y < half; y += 1) {
    const top = y * rowStride;
    const bottom = (height - 1 - y) * rowStride;

    tmp.set(data.subarray(top, top + rowStride));
    data.copyWithin(top, bottom, bottom + rowStride);
    data.set(tmp, bottom);
  }
}

function nextFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(resolve);
  });
}
