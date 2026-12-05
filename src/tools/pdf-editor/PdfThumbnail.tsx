import type {
	PDFDocumentProxy,
	RenderTask,
} from "pdfjs-dist/types/src/display/api";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";
import type { PdfPageState } from "types/pdf";

interface PdfThumbnailProps {
	document?: PDFDocumentProxy;
	maxWidth?: number;
	page: PdfPageState;
}

export default function PdfThumbnail({
	document,
	maxWidth = 88,
	page,
}: PdfThumbnailProps) {
	const container = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const [visible, setVisible] = useState(false);

	useEffect(() => {
		const element = container.current;
		if (!element) return;
		const observer = new IntersectionObserver(
			([entry]) => setVisible(entry.isIntersecting),
			{ rootMargin: "160px" },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		const target = canvas.current;
		if (!document || !visible || !target) return;
		let cancelled = false;
		let renderTask: RenderTask | undefined;
		document
			.getPage(page.sourceIndex + 1)
			.then((sourcePage) => {
				if (cancelled) return;
				const rotation = (sourcePage.rotate + page.rotation) % 360;
				const base = sourcePage.getViewport({ scale: 1, rotation });
				const scale = maxWidth / base.width;
				const viewport = sourcePage.getViewport({ scale, rotation });
				const ratio = Math.min(2, window.devicePixelRatio || 1);
				target.width = Math.ceil(viewport.width * ratio);
				target.height = Math.ceil(viewport.height * ratio);
				target.style.width = `${viewport.width}px`;
				target.style.height = `${viewport.height}px`;
				const context = target.getContext("2d");
				if (!context) return;
				renderTask = sourcePage.render({
					canvas: target,
					canvasContext: context,
					transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
					viewport,
				});
				return renderTask.promise;
			})
			.catch((error) => {
				if (!cancelled && error?.name !== "RenderingCancelledException")
					console.error(error);
			});
		return () => {
			cancelled = true;
			renderTask?.cancel();
			target.width = 0;
			target.height = 0;
		};
	}, [document, maxWidth, page.rotation, page.sourceIndex, visible]);

	return (
		<div
			className="pdf-thumbnail"
			ref={container}
			style={
				{
					"--pdf-thumbnail-width": `${maxWidth}px`,
				} as CSSProperties
			}
		>
			<canvas ref={canvas} />
		</div>
	);
}
