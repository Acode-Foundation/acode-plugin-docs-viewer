import { useEffect, useRef, useState } from "react";

export default function useDocumentPlayerViewport() {
	const player = useRef<HTMLElement>(null);
	const [fullscreen, setFullscreen] = useState(false);
	const [size, setSize] = useState({ width: 600, height: 400 });

	useEffect(() => {
		const element = player.current;
		if (!element) return;
		const owner = element.ownerDocument;
		const root = element.getRootNode() as Document | ShadowRoot;
		const changed = () => setFullscreen(root.fullscreenElement === element);
		const measure = () =>
			setSize({
				width: element.clientWidth || 600,
				height: element.clientHeight || 400,
			});
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		measure();
		owner.addEventListener("fullscreenchange", changed);
		void element.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
		element.focus({ preventScroll: true });
		return () => {
			observer.disconnect();
			owner.removeEventListener("fullscreenchange", changed);
			if (root.fullscreenElement === element)
				void owner.exitFullscreen?.().catch(() => {});
		};
	}, []);

	return { player, size, fullscreen, toggleFullscreen };

	function toggleFullscreen() {
		const element = player.current;
		if (!element) return;
		const request = fullscreen
			? element.ownerDocument.exitFullscreen?.()
			: element.requestFullscreen?.({ navigationUI: "hide" });
		void request?.catch(() => {});
	}
}
