import { hexToRgb } from "lib/color";
import type { PdfAnnotationColor } from "types/pdf";

export async function recolorSignatureImage(
	imageDataUrl: string,
	color: PdfAnnotationColor,
) {
	const image = await loadSignatureImage(imageDataUrl);
	const canvas = window.document.createElement("canvas");
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("Unable to prepare the signature image.");
	context.drawImage(image, 0, 0);
	const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
	recolorSignaturePixels(imageData.data, color);
	context.putImageData(imageData, 0, 0);
	return canvas.toDataURL("image/png");
}

export function recolorSignaturePixels(
	pixels: Uint8ClampedArray,
	color: PdfAnnotationColor,
) {
	const { red, green, blue } = hexToRgb(color);
	for (let index = 0; index < pixels.length; index += 4) {
		pixels[index] = red;
		pixels[index + 1] = green;
		pixels[index + 2] = blue;
	}
	return pixels;
}

export function recolorSignatureCanvas(
	canvas: HTMLCanvasElement,
	color: PdfAnnotationColor,
) {
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) return;
	const image = context.getImageData(0, 0, canvas.width, canvas.height);
	recolorSignaturePixels(image.data, color);
	context.putImageData(image, 0, 0);
}

function loadSignatureImage(imageDataUrl: string) {
	return new Promise<HTMLImageElement>((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () =>
			reject(new Error("Unable to read the signature image."));
		image.src = imageDataUrl;
	});
}
