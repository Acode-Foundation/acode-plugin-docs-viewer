interface SlideGeometry {
	left: number;
	top: number;
	width: number;
	height: number;
	rotate: number;
	kind: string;
}

export default function resizeSlideObject<Value extends SlideGeometry>(
	original: Value,
	localX: number,
	localY: number,
	signX: number,
	signY: number,
	lockAspect = false,
): Value {
	const angle = (original.rotate * Math.PI) / 180;
	const factor = Math.max(
		8 / Math.min(original.width, original.height),
		1 +
			(localX * original.width + localY * original.height) /
				(original.width ** 2 + original.height ** 2),
	);
	const proportional = original.kind === "image" || lockAspect;
	const width = proportional
		? original.width * factor
		: Math.max(8, original.width + localX);
	const height = proportional
		? original.height * factor
		: Math.max(8, original.height + localY);
	const shiftX = ((width - original.width) * signX) / 2;
	const shiftY = ((height - original.height) * signY) / 2;
	return {
		...original,
		width,
		height,
		left:
			original.left +
			shiftX * Math.cos(angle) -
			shiftY * Math.sin(angle) -
			(width - original.width) / 2,
		top:
			original.top +
			shiftX * Math.sin(angle) +
			shiftY * Math.cos(angle) -
			(height - original.height) / 2,
	};
}
