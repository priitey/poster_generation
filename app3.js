const TARGET_W = 1200;
const TARGET_H = 1800;
const DEFAULT_CLUSTER_COUNT = 7;

document.addEventListener("DOMContentLoaded", () => {
	const ogImg = document.getElementById("ogImg");
	const outputCanvas = document.getElementById("ctx-o");
	const imgInput = document.getElementById("image-upload");
	const clusterCountInput = document.getElementById("cluster-count");
	const clusterCountOutput = document.getElementById("cluster-count-value");
	const generateButton = document.getElementById("generate-poster");
	const loadingWrap = document.getElementById("generation-loading");
	const loadingBar = document.getElementById("loading-bar");
	const loadingLabel = document.getElementById("loading-label");
	const loadingTrack = loadingWrap?.querySelector(".loading-track");
	const showGuidesToggle = document.getElementById("show-guides");
	const saveOutputButton = document.getElementById("save-output");

	if (
		!ogImg ||
		!outputCanvas ||
		!imgInput ||
		!clusterCountInput ||
		!clusterCountOutput ||
		!generateButton ||
		!loadingWrap ||
		!loadingBar ||
		!loadingLabel ||
		!loadingTrack ||
		!showGuidesToggle ||
		!saveOutputButton
	) {
		console.error("app3.js: missing required DOM elements");
		return;
	}

	const state = {
		ctx: outputCanvas.getContext("2d"),
		currentObjectUrl: "",
		sourceImage: null,
		isGenerating: false,
		showGuides: Boolean(showGuidesToggle.checked),
		clusterCount: Number(clusterCountInput.value) || DEFAULT_CLUSTER_COUNT,
		clusters: [],
		zOrder: [],
		activeClusterId: null,
		interaction: {
			pointerId: null,
			draggingClusterId: null,
			dragStartPointerX: 0,
			dragStartPointerY: 0,
			dragStartTx: 0,
			dragStartTy: 0,
		},
		renderQueued: false,
		cache: {
			image: null,
			clusterCount: 0,
			baseImageData: null,
			clusters: null,
		},
	};

	if (!state.ctx) {
		console.error("app3.js: could not get 2D context");
		return;
	}

	outputCanvas.width = TARGET_W;
	outputCanvas.height = TARGET_H;

	function setLoadingState({ active, progress = 0, label = "Generating poster..." }) {
		const safeProgress = Math.max(0, Math.min(100, Number(progress) || 0));
		loadingWrap.classList.toggle("is-active", active);
		loadingWrap.setAttribute("aria-hidden", String(!active));
		loadingBar.style.width = `${safeProgress}%`;
		loadingLabel.textContent = label;
		loadingTrack.setAttribute("aria-valuenow", String(Math.round(safeProgress)));
		generateButton.disabled = active;
	}

	function invalidateCache() {
		state.cache.image = null;
		state.cache.clusterCount = 0;
		state.cache.baseImageData = null;
		state.cache.clusters = null;
	}

	function syncClusterCount() {
		const parsed = Number(clusterCountInput.value);
		const min = Number(clusterCountInput.min || 2);
		const max = Number(clusterCountInput.max || 12);
		const clamped = Number.isFinite(parsed)
			? Math.max(min, Math.min(max, Math.round(parsed)))
			: DEFAULT_CLUSTER_COUNT;

		state.clusterCount = clamped;
		clusterCountInput.value = String(clamped);
		clusterCountOutput.value = String(clamped);
		clusterCountOutput.textContent = String(clamped);
	}

	function clearInteractionState() {
		state.interaction.pointerId = null;
		state.interaction.draggingClusterId = null;
		state.interaction.dragStartPointerX = 0;
		state.interaction.dragStartPointerY = 0;
		state.interaction.dragStartTx = 0;
		state.interaction.dragStartTy = 0;
	}

	function resetPosterState() {
		state.clusters = [];
		state.zOrder = [];
		state.activeClusterId = null;
		clearInteractionState();
		state.ctx.clearRect(0, 0, TARGET_W, TARGET_H);
	}

	function setSourceImage(img) {
		state.sourceImage = img;
		invalidateCache();
	}

	function queueRender() {
		if (state.renderQueued) {
			return;
		}

		state.renderQueued = true;
		requestAnimationFrame(() => {
			state.renderQueued = false;
			renderScene(state);
		});
	}

	function selectCluster(clusterId) {
		if (clusterId == null) {
			return;
		}

		state.activeClusterId = clusterId;
		bringClusterToFront(state, clusterId);
		queueRender();
	}

	function getPointerPosition(event) {
		const rect = outputCanvas.getBoundingClientRect();
		const scaleX = outputCanvas.width / rect.width;
		const scaleY = outputCanvas.height / rect.height;
		return {
			x: (event.clientX - rect.left) * scaleX,
			y: (event.clientY - rect.top) * scaleY,
		};
	}

	function onPointerDown(event) {
		if (state.isGenerating || !state.clusters.length || state.interaction.pointerId !== null) {
			return;
		}

		const { x, y } = getPointerPosition(event);
		const hitId = findTopClusterAtPoint(state, x, y);
		if (hitId == null) {
			return;
		}

		const cluster = state.clusters[hitId];
		selectCluster(hitId);

		state.interaction.pointerId = event.pointerId;
		state.interaction.draggingClusterId = hitId;
		state.interaction.dragStartPointerX = x;
		state.interaction.dragStartPointerY = y;
		state.interaction.dragStartTx = cluster.tx;
		state.interaction.dragStartTy = cluster.ty;

		stampClusterTraceAt(state, cluster, x, y);
		outputCanvas.setPointerCapture(event.pointerId);
		queueRender();
	}

	function onPointerMove(event) {
		if (state.interaction.pointerId !== event.pointerId) {
			return;
		}

		const clusterId = state.interaction.draggingClusterId;
		if (clusterId == null) {
			return;
		}

		const cluster = state.clusters[clusterId];
		if (!cluster) {
			return;
		}

		const { x, y } = getPointerPosition(event);
		cluster.tx = state.interaction.dragStartTx + (x - state.interaction.dragStartPointerX);
		cluster.ty = state.interaction.dragStartTy + (y - state.interaction.dragStartPointerY);

		stampClusterTraceAt(state, cluster, x, y);
		queueRender();
	}

	function endPointerInteraction(event) {
		if (state.interaction.pointerId !== event.pointerId) {
			return;
		}

		outputCanvas.releasePointerCapture(event.pointerId);
		state.interaction.pointerId = null;
		state.interaction.draggingClusterId = null;
	}

	outputCanvas.addEventListener("pointerdown", onPointerDown);
	outputCanvas.addEventListener("pointermove", onPointerMove);
	outputCanvas.addEventListener("pointerup", endPointerInteraction);
	outputCanvas.addEventListener("pointercancel", endPointerInteraction);

	showGuidesToggle.addEventListener("change", () => {
		state.showGuides = Boolean(showGuidesToggle.checked);
		queueRender();
	});

	clusterCountInput.addEventListener("input", () => {
		syncClusterCount();
		resetPosterState();
	});

	imgInput.addEventListener("change", () => {
		const file = imgInput.files?.[0];
		if (!file || !file.type.startsWith("image/")) {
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
			resetPosterState();
		};
		uploaded.onerror = () => {
			console.error("app3.js: failed to load uploaded image");
		};
		uploaded.src = objectUrl;
	});

	generateButton.addEventListener("click", () => {
		void regenerate();
	});

	saveOutputButton.addEventListener("click", () => {
		if (!state.clusters.length) {
			console.warn("app3.js: nothing to save yet");
			return;
		}

		const dataUrl = outputCanvas.toDataURL("image/png");
		const link = document.createElement("a");
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		link.href = dataUrl;
		link.download = `poster-${stamp}.png`;
		link.click();
	});

	ogImg.addEventListener("load", () => {
		if (!state.sourceImage) {
			setSourceImage(ogImg);
			resetPosterState();
		}
	});

	async function regenerate() {
		if (!state.sourceImage || state.isGenerating) {
			return;
		}

		state.isGenerating = true;
		setLoadingState({ active: true, progress: 0, label: "Preparing..." });

		try {
			const built = await buildInteractivePosterData({
				image: state.sourceImage,
				clusterCount: state.clusterCount,
				cache: state.cache,
				onProgress: (update) => {
					setLoadingState({ active: true, ...update });
				},
			});

			state.clusters = built.clusters;
			state.zOrder = built.clusters.map((cluster) => cluster.id);
			state.activeClusterId = state.zOrder.at(-1) ?? null;

			renderScene(state);
			setLoadingState({ active: true, progress: 100, label: "Poster ready" });
		} catch (error) {
			console.error("app3.js: poster generation failed", error);
			setLoadingState({ active: true, progress: 0, label: "Generation failed" });
		} finally {
			state.isGenerating = false;
			setTimeout(() => {
				setLoadingState({ active: false, progress: 0, label: "Generating poster..." });
			}, 250);
		}
	}

	syncClusterCount();

	if (ogImg.complete && ogImg.naturalWidth > 0) {
		setSourceImage(ogImg);
		resetPosterState();
	}
});

async function buildInteractivePosterData({ image, clusterCount, cache, onProgress }) {
	const canUseCache =
		cache.image === image &&
		cache.clusterCount === clusterCount &&
		cache.baseImageData &&
		cache.clusters;

	if (canUseCache) {
		onProgress?.({ progress: 10, label: "Using cached clusters..." });
		await nextFrame();
		return {
			baseImageData: cloneImageData(cache.baseImageData),
			clusters: cloneClusters(cache.clusters),
		};
	}

	onProgress?.({ progress: 10, label: "Sizing and cropping image..." });
	const workCanvas = document.createElement("canvas");
	workCanvas.width = TARGET_W;
	workCanvas.height = TARGET_H;
	const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
	if (!workCtx) {
		throw new Error("Could not create work context");
	}

	drawCoverCrop(workCtx, image, TARGET_W, TARGET_H);
	const baseImageData = workCtx.getImageData(0, 0, TARGET_W, TARGET_H);

	onProgress?.({ progress: 35, label: "Preparing color points..." });
	const points = extractRgbPoints(baseImageData);
	await nextFrame();

	onProgress?.({ progress: 60, label: "Running color clustering..." });
	const safeK = Math.max(2, Math.min(clusterCount, points.length));
	const clustering = skmeans(points, safeK, "kmpp", 100);
	await nextFrame();

	onProgress?.({ progress: 80, label: "Building cluster layers..." });
	const clusters = buildInteractiveClusters({
		imageData: baseImageData,
		clusterIndexes: clustering.idxs,
		centroids: clustering.centroids,
	});

	cache.image = image;
	cache.clusterCount = clusterCount;
	cache.baseImageData = cloneImageData(baseImageData);
	cache.clusters = cloneClusters(clusters);

	await nextFrame();
	onProgress?.({ progress: 95, label: "Finalizing..." });

	return {
		baseImageData,
		clusters,
	};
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

	ctx.clearRect(0, 0, targetW, targetH);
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

function buildInteractiveClusters({ imageData, clusterIndexes, centroids }) {
	const width = imageData.width;
	const height = imageData.height;
	const source = imageData.data;

	const clusters = centroids.map((centroid, id) => ({
		id,
		centroid,
		pixelIndexes: [],
		centerXSum: 0,
		centerYSum: 0,
		centerX: 0,
		centerY: 0,
		tx: 0,
		ty: 0,
		bounds: {
			minX: width,
			minY: height,
			maxX: 0,
			maxY: 0,
		},
		roiCanvas: null,
		roiAlpha: null,
		traceCanvas: null,
		guideCanvas: null,
		guideColor: "#000000",
	}));

	for (let p = 0; p < clusterIndexes.length; p += 1) {
		const clusterId = clusterIndexes[p];
		const cluster = clusters[clusterId];
		const x = p % width;
		const y = Math.floor(p / width);

		cluster.pixelIndexes.push(p);
		cluster.centerXSum += x;
		cluster.centerYSum += y;
		cluster.bounds.minX = Math.min(cluster.bounds.minX, x);
		cluster.bounds.minY = Math.min(cluster.bounds.minY, y);
		cluster.bounds.maxX = Math.max(cluster.bounds.maxX, x);
		cluster.bounds.maxY = Math.max(cluster.bounds.maxY, y);
	}

	for (const cluster of clusters) {
		const count = cluster.pixelIndexes.length || 1;
		cluster.centerX = cluster.centerXSum / count;
		cluster.centerY = cluster.centerYSum / count;

		const roiW = cluster.bounds.maxX - cluster.bounds.minX + 1;
		const roiH = cluster.bounds.maxY - cluster.bounds.minY + 1;
		const roiCanvas = document.createElement("canvas");
		roiCanvas.width = roiW;
		roiCanvas.height = roiH;
		const roiCtx = roiCanvas.getContext("2d");
		if (!roiCtx) {
			continue;
		}

		const roiImage = roiCtx.createImageData(roiW, roiH);
		const guideImage = roiCtx.createImageData(roiW, roiH);
		const roiAlpha = new Uint8Array(roiW * roiH);

		for (const pixelIndex of cluster.pixelIndexes) {
			const x = pixelIndex % width;
			const y = Math.floor(pixelIndex / width);
			const lx = x - cluster.bounds.minX;
			const ly = y - cluster.bounds.minY;
			const localPixel = ly * roiW + lx;

			const srcOffset = pixelIndex * 4;
			const dstOffset = localPixel * 4;
			roiImage.data[dstOffset] = source[srcOffset];
			roiImage.data[dstOffset + 1] = source[srcOffset + 1];
			roiImage.data[dstOffset + 2] = source[srcOffset + 2];
			roiImage.data[dstOffset + 3] = source[srcOffset + 3];

			roiAlpha[localPixel] = source[srcOffset + 3] > 0 ? 255 : 0;
		}

		cluster.guideColor = colorForCluster(cluster.id, clusters.length);
		populateGuideImage(guideImage.data, roiAlpha, roiW, roiH, cluster.guideColor);

		roiCtx.putImageData(roiImage, 0, 0);

		const guideCanvas = document.createElement("canvas");
		guideCanvas.width = roiW;
		guideCanvas.height = roiH;
		const guideCtx = guideCanvas.getContext("2d");
		if (guideCtx) {
			guideCtx.putImageData(guideImage, 0, 0);
		}

		const traceCanvas = document.createElement("canvas");
		traceCanvas.width = width;
		traceCanvas.height = height;

		cluster.roiCanvas = roiCanvas;
		cluster.roiAlpha = roiAlpha;
		cluster.guideCanvas = guideCanvas;
		cluster.traceCanvas = traceCanvas;
	}

	return clusters;
}

function colorForCluster(index, total) {
	const hue = Math.round((index / Math.max(total, 1)) * 360);
	return `hsl(${hue}, 0%, 92%)`;
}

function populateGuideImage(targetData, alphaData, width, height, color) {
	const rgb = cssColorToRgb(color);

	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const p = y * width + x;
			if (alphaData[p] === 0) {
				continue;
			}

			const isEdge =
				x === 0 ||
				y === 0 ||
				x === width - 1 ||
				y === height - 1 ||
				alphaData[p - 1] === 0 ||
				alphaData[p + 1] === 0 ||
				alphaData[p - width] === 0 ||
				alphaData[p + width] === 0;

			if (!isEdge) {
				continue;
			}

			const i = p * 4;
			targetData[i] = rgb.r;
			targetData[i + 1] = rgb.g;
			targetData[i + 2] = rgb.b;
			targetData[i + 3] = 230;
		}
	}
}

function cssColorToRgb(cssColor) {
	const tmp = document.createElement("canvas").getContext("2d");
	if (!tmp) {
		return { r: 255, g: 0, b: 0 };
	}

	tmp.fillStyle = cssColor;
	const parsed = tmp.fillStyle;

	if (!parsed.startsWith("rgb")) {
		return { r: 255, g: 0, b: 0 };
	}

	const nums = parsed
		.replace("rgb(", "")
		.replace("rgba(", "")
		.replace(")", "")
		.split(",")
		.map((v) => Number(v.trim()));

	return {
		r: nums[0] || 255,
		g: nums[1] || 0,
		b: nums[2] || 0,
	};
}

function renderScene(state) {
	const ctx = state.ctx;
	if (!ctx) {
		return;
	}

	ctx.clearRect(0, 0, TARGET_W, TARGET_H);

	for (const clusterId of state.zOrder) {
		const cluster = state.clusters[clusterId];
		if (!cluster || !cluster.roiCanvas || !cluster.traceCanvas) {
			continue;
		}

		const drawX = cluster.bounds.minX + cluster.tx;
		const drawY = cluster.bounds.minY + cluster.ty;

		ctx.drawImage(cluster.roiCanvas, drawX, drawY);
		ctx.drawImage(cluster.traceCanvas, 0, 0);

		if (state.showGuides && cluster.guideCanvas) {
			ctx.drawImage(cluster.guideCanvas, drawX, drawY);
		}

		if (state.activeClusterId === cluster.id && state.showGuides) {
			ctx.save();
			ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
			ctx.lineWidth = 2;
			ctx.strokeRect(drawX, drawY, cluster.roiCanvas.width, cluster.roiCanvas.height);
			ctx.restore();
		}
	}
}

function bringClusterToFront(state, clusterId) {
	const idx = state.zOrder.indexOf(clusterId);
	if (idx === -1) {
		return;
	}

	state.zOrder.splice(idx, 1);
	state.zOrder.push(clusterId);
}

function findTopClusterAtPoint(state, x, y) {
	for (let i = state.zOrder.length - 1; i >= 0; i -= 1) {
		const clusterId = state.zOrder[i];
		const cluster = state.clusters[clusterId];
		if (!cluster || !cluster.roiCanvas || !cluster.roiAlpha) {
			continue;
		}

		const localX = Math.floor(x - (cluster.bounds.minX + cluster.tx));
		const localY = Math.floor(y - (cluster.bounds.minY + cluster.ty));
		if (
			localX < 0 ||
			localY < 0 ||
			localX >= cluster.roiCanvas.width ||
			localY >= cluster.roiCanvas.height
		) {
			continue;
		}

		const localPixel = localY * cluster.roiCanvas.width + localX;
		if (cluster.roiAlpha[localPixel] > 0) {
			return clusterId;
		}
	}

	return null;
}

function stampClusterTraceAt(state, cluster, x, y) {
	if (!cluster.traceCanvas || !cluster.roiCanvas) {
		return;
	}

	const traceCtx = cluster.traceCanvas.getContext("2d");
	if (!traceCtx) {
		return;
	}

	const centerOffsetX = cluster.centerX - cluster.bounds.minX;
	const centerOffsetY = cluster.centerY - cluster.bounds.minY;
	const drawX = Math.round(x - centerOffsetX);
	const drawY = Math.round(y - centerOffsetY);

	traceCtx.globalAlpha = 0.9;
	traceCtx.drawImage(cluster.roiCanvas, drawX, drawY);
	traceCtx.globalAlpha = 1;
}

function cloneImageData(imageData) {
	return new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
}

function cloneClusters(clusters) {
	return clusters.map((cluster) => {
		const clonedRoi = document.createElement("canvas");
		clonedRoi.width = cluster.roiCanvas?.width || 1;
		clonedRoi.height = cluster.roiCanvas?.height || 1;
		const clonedRoiCtx = clonedRoi.getContext("2d");
		if (clonedRoiCtx && cluster.roiCanvas) {
			clonedRoiCtx.drawImage(cluster.roiCanvas, 0, 0);
		}

		const clonedGuide = document.createElement("canvas");
		clonedGuide.width = cluster.guideCanvas?.width || 1;
		clonedGuide.height = cluster.guideCanvas?.height || 1;
		const clonedGuideCtx = clonedGuide.getContext("2d");
		if (clonedGuideCtx && cluster.guideCanvas) {
			clonedGuideCtx.drawImage(cluster.guideCanvas, 0, 0);
		}

		const clonedTrace = document.createElement("canvas");
		clonedTrace.width = TARGET_W;
		clonedTrace.height = TARGET_H;

		return {
			id: cluster.id,
			centroid: Array.isArray(cluster.centroid) ? [...cluster.centroid] : cluster.centroid,
			pixelIndexes: [...cluster.pixelIndexes],
			centerXSum: cluster.centerXSum,
			centerYSum: cluster.centerYSum,
			centerX: cluster.centerX,
			centerY: cluster.centerY,
			tx: 0,
			ty: 0,
			bounds: { ...cluster.bounds },
			roiCanvas: clonedRoi,
			roiAlpha: cluster.roiAlpha ? new Uint8Array(cluster.roiAlpha) : null,
			traceCanvas: clonedTrace,
			guideCanvas: clonedGuide,
			guideColor: cluster.guideColor,
		};
	});
}

function nextFrame() {
	return new Promise((resolve) => {
		requestAnimationFrame(resolve);
	});
}
