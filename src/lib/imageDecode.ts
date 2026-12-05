export interface DecodedImage {
	close: () => void;
	height: number;
	image: CanvasImageSource;
	width: number;
}

export async function decodeImage(file: File): Promise<DecodedImage> {
	if (typeof createImageBitmap === "function") {
		try {
			const bitmap = await createImageBitmap(file, {
				imageOrientation: "from-image",
			});
			return {
				close: () => bitmap.close(),
				height: bitmap.height,
				image: bitmap,
				width: bitmap.width,
			};
		} catch (error) {
			console.error(
				"ImageBitmap decoding failed; using the compatible decoder",
				error,
			);
		}
	}

	const url = URL.createObjectURL(file);
	const image = await new Promise<HTMLImageElement>((resolve, reject) => {
		const element = new Image();
		element.onload = () => resolve(element);
		element.onerror = () =>
			reject(new Error("This image could not be decoded."));
		element.src = url;
	});
	return {
		close: () => URL.revokeObjectURL(url),
		height: image.naturalHeight,
		image,
		width: image.naturalWidth,
	};
}

export function encodeCanvas(
	canvas: HTMLCanvasElement,
	mimeType: string,
	quality: number,
) {
	return new Promise<Blob>((resolve, reject) => {
		canvas.toBlob(
			(blob) =>
				blob
					? resolve(blob)
					: reject(new Error("The image could not be encoded.")),
			mimeType,
			quality,
		);
	});
}
