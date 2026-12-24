import { TFile, type App } from "obsidian";
import type { PdfJpegImage } from "../types";
import { bytesToBase64 } from "../utils/base64";

export interface LoadedVaultLogo {
	dataUrl: string;
	jpeg: PdfJpegImage | null;
}

const MIME_BY_EXT: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp",
	svg: "image/svg+xml",
	gif: "image/gif",
};

/**
 * Pure TypeScript JPEG SOF marker parser returning pixel dimensions (zero dependencies).
 */
export function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
	if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
		return null;
	}
	let offset = 2;
	while (offset + 4 < bytes.length) {
		if (bytes[offset] !== 0xff) {
			offset += 1;
			continue;
		}
		while (offset < bytes.length && bytes[offset] === 0xff) {
			offset += 1;
		}
		if (offset >= bytes.length) {
			break;
		}
		const marker = bytes[offset] ?? 0;
		offset += 1;

		// Standalone markers without length
		if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
			continue;
		}
		if (offset + 2 > bytes.length) {
			break;
		}
		const segLen = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
		if (segLen < 2 || offset + segLen > bytes.length) {
			break;
		}

		// SOF0 / SOF1 / SOF2 markers carry image height/width
		const isSof = marker === 0xc0 || marker === 0xc1 || marker === 0xc2;
		if (isSof && segLen >= 7) {
			const height = ((bytes[offset + 3] ?? 0) << 8) | (bytes[offset + 4] ?? 0);
			const width = ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0);
			if (width > 0 && height > 0) {
				return { width, height };
			}
			return null;
		}
		offset += segLen;
	}
	return null;
}

async function rasterizeDataUrlToJpeg(dataUrl: string, maxW = 240, maxH = 80): Promise<PdfJpegImage | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => {
			try {
				const natW = img.naturalWidth || maxW;
				const natH = img.naturalHeight || maxH;
				const ratio = Math.min(1, maxW / natW, maxH / natH);
				const targetW = Math.max(1, Math.round(natW * ratio));
				const targetH = Math.max(1, Math.round(natH * ratio));
				const canvas = activeDocument.createElement("canvas");
				canvas.width = targetW;
				canvas.height = targetH;
				const ctx = canvas.getContext("2d");
				if (!ctx) {
					resolve(null);
					return;
				}
				ctx.fillStyle = "#ffffff";
				ctx.fillRect(0, 0, targetW, targetH);
				ctx.drawImage(img, 0, 0, targetW, targetH);
				canvas.toBlob(
					(blob) => {
						if (!blob) {
							resolve(null);
							return;
						}
						void blob.arrayBuffer().then((buf) => {
							resolve({
								bytes: new Uint8Array(buf),
								width: targetW,
								height: targetH,
							});
						});
					},
					"image/jpeg",
					0.92,
				);
			} catch {
				resolve(null);
			}
		};
		img.onerror = () => resolve(null);
		img.src = dataUrl;
	});
}

/**
 * Loads a vault image offline as a base64 data URL (for HTML) and JPEG bytes (for PDF 1.4).
 */
export async function loadVaultLogo(app: App, rawPath: string): Promise<LoadedVaultLogo | null> {
	const cleaned = rawPath.trim();
	if (!cleaned) {
		return null;
	}
	const file = app.vault.getFileByPath(cleaned);
	if (!(file instanceof TFile)) {
		return null;
	}
	const ext = file.extension.toLowerCase();
	const mime = MIME_BY_EXT[ext];
	if (!mime) {
		return null;
	}
	const buf = await app.vault.readBinary(file);
	const bytes = new Uint8Array(buf);
	const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;

	let jpeg: PdfJpegImage | null = null;
	if (ext === "jpg" || ext === "jpeg") {
		const dims = parseJpegDimensions(bytes);
		if (dims) {
			jpeg = { bytes, width: dims.width, height: dims.height };
		}
	} else {
		jpeg = await rasterizeDataUrlToJpeg(dataUrl);
	}

	return { dataUrl, jpeg };
}

/**
 * Renders a standalone SVG string into a crisp high-DPI PNG byte array (100% offline).
 * Clamps maximum side to 4096px for mobile memory safety.
 */
export async function renderSvgToPngBytes(svgString: string, scale = 2): Promise<Uint8Array> {
	const utf8Bytes = new TextEncoder().encode(svgString);
	const svgDataUrl = `data:image/svg+xml;base64,${bytesToBase64(utf8Bytes)}`;

	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => {
			try {
				const rawW = img.naturalWidth || 1000;
				const rawH = img.naturalHeight || 400;
				const maxDim = 4096;
				const effectiveScale = Math.min(scale, maxDim / Math.max(1, rawW), maxDim / Math.max(1, rawH));
				const targetW = Math.max(1, Math.round(rawW * effectiveScale));
				const targetH = Math.max(1, Math.round(rawH * effectiveScale));

				const canvas = activeDocument.createElement("canvas");
				canvas.width = targetW;
				canvas.height = targetH;
				const ctx = canvas.getContext("2d");
				if (!ctx) {
					reject(new Error("Canvas 2D context unavailable."));
					return;
				}
				ctx.fillStyle = "#ffffff";
				ctx.fillRect(0, 0, targetW, targetH);
				ctx.drawImage(img, 0, 0, targetW, targetH);
				canvas.toBlob((blob) => {
					if (!blob) {
						reject(new Error("Could not encode PNG image."));
						return;
					}
					void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
				}, "image/png");
			} catch (err) {
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		};
		img.onerror = () => reject(new Error("Failed to rasterize SVG chart to PNG."));
		img.src = svgDataUrl;
	});
}
