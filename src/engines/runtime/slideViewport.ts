/** Fit against unobscured geometry; height-only IME changes are not a zoom request. */
export function slideFit(width: number, height: number) {
	let lastWidth = 0,
		lastHeight = 0,
		fit = 1;
	return (
		availableWidth: number,
		availableHeight: number,
		keyboard: boolean,
		automatic = true,
		force = false,
	) => {
		if (availableWidth <= 32 || availableHeight <= 32) return fit;
		const widthChanged = Math.abs(lastWidth - availableWidth) > 1;
		if (!lastWidth || (automatic && (widthChanged || force))) {
			const usableHeight =
				keyboard && lastHeight ? lastHeight : availableHeight;
			fit = Math.min(
				(availableWidth - 32) / width,
				(usableHeight - 32) / height,
			);
			lastWidth = availableWidth;
			lastHeight = usableHeight;
		}
		return fit;
	};
}

export function revealSlideCaret(
	stage: HTMLElement,
	caret: { left: number; right: number; top: number; bottom: number },
) {
	const bounds = stage.getBoundingClientRect(),
		margin = 12;
	if (caret.bottom > bounds.bottom - margin)
		stage.scrollTop += caret.bottom - bounds.bottom + margin;
	else if (caret.top < bounds.top + margin)
		stage.scrollTop += caret.top - bounds.top - margin;
	if (caret.right > bounds.right - margin)
		stage.scrollLeft += caret.right - bounds.right + margin;
	else if (caret.left < bounds.left + margin)
		stage.scrollLeft += caret.left - bounds.left - margin;
}
