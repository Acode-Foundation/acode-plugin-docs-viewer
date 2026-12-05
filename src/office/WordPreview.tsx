import { useHost } from "host/WorkspaceContext";
import { useActions } from "host/actions";
import { toolbar } from "host/toolbar";
import { useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import { openArchive, safePreviewBytes } from "./archive";
import { installPinchZoom } from "../viewport/pinch";
export default function WordPreview({
	bytes,
	active = true,
}: {
	bytes: ArrayBuffer;
	active?: boolean;
}) {
	const host = useHost();
	const iframe = useRef<HTMLIFrameElement>(null);
	const [rendered, setRendered] = useState<ArrayBuffer>();
	const ready = rendered === bytes;
	const visible = useRef(active);
	visible.current = active;
	const zoomRef = useRef("fit");
	// iOS paints a frame's own document scroll out of step with scrollTop, so
	// an inner element scrolls and the frame document never does.
	const scroller = () =>
		iframe.current?.contentDocument?.querySelector<HTMLElement>(
			".docs-scroller",
		);
	const fit = () => {
		const frame = iframe.current;
		const doc = frame?.contentDocument;
		const page = doc?.querySelector<HTMLElement>(".docx");
		if (!visible.current || !frame || !doc || !page || frame.clientWidth <= 24)
			return;
		const scale =
			zoomRef.current === "fit"
				? Math.min(1, (frame.clientWidth - 24) / (page.offsetWidth + 40))
				: Number(zoomRef.current) / 100;
		const root = doc.querySelector<HTMLElement>(".docs-content");
		if (!root) return;
		root.style.setProperty("zoom", String(scale));
		root.style.width = `${frame.clientWidth / scale}px`;
	};
	// In fit mode the current percentage is whatever fit() last applied.
	const currentZoom = () =>
		Number(zoomRef.current) ||
		Math.round(
			(Number(
				iframe.current?.contentDocument
					?.querySelector<HTMLElement>(".docs-content")
					?.style.getPropertyValue("zoom"),
			) || 1) * 100,
		);
	function setZoom(value: string) {
		zoomRef.current = value;
		fit();
	}
	useEffect(() => {
		fit();
	}, [active]);
	useEffect(() => {
		let active = true;
		let removePinch = () => {};
		const frame = iframe.current;
		if (!frame) return;
		const position = {
			x: scroller()?.scrollLeft || 0,
			y: scroller()?.scrollTop || 0,
		};
		const observer = new ResizeObserver(fit);
		observer.observe(frame);
		const render = async () => {
			try {
				const clean = await safePreviewBytes(await openArchive(bytes));
				if (!active) return;
				const doc = frame.contentDocument;
				if (!doc) return;
				doc.addEventListener("keydown", host.handleShortcut, true);
				const view = doc.createElement("div");
				view.className = "docs-scroller";
				// Focusable so keyboard scrolling reaches it (the frame root cannot scroll).
				view.tabIndex = -1;
				const origin = doc.createElement("span");
				origin.className = "docs-origin";
				const body = doc.createElement("div");
				body.className = "docs-content";
				view.append(origin, body);
				// docx-preview empties its style container, so it gets its own
				// rather than <head>, which holds the CSP and layout styles.
				const styles = doc.createElement("div");
				styles.hidden = true;
				doc.body.textContent = "";
				doc.body.append(styles, view);
				await renderAsync(clean, body, styles, {
					useBase64URL: true,
					renderAltChunks: false,
					renderComments: true,
					renderChanges: true,
					ignoreLastRenderedPageBreak: false,
				});
				if (active) {
					// Taps are already off; this keeps keyboard activation from
					// navigating the scriptable frame away from its CSP.
					for (const link of body.querySelectorAll("a[href]"))
						link.removeAttribute("href");
					fit();
					removePinch();
					removePinch = installPinchZoom({
						viewport: view,
						// WebKit reports a zoomed element's rect divided by its zoom.
						surface: () => origin,
						getScale: () => Number(body.style.getPropertyValue("zoom")) || 1,
						setScale: (scale) => {
							zoomRef.current = String(scale * 100);
							fit();
						},
					});
					view.scrollTo(position.x, position.y);
					setRendered(bytes);
				}
			} catch (e) {
				if (active) await host.dialogs.error(e);
			}
		};
		const html =
			"<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data: blob:; base-uri 'none'; form-action 'none'\"><style id=\"docs-layout\">html,body{margin:0;height:100%;overflow:hidden;background:#e8eaf0;color:#222}.docs-scroller{position:relative;height:100%;overflow:auto;overscroll-behavior:contain;outline:none;background:gray}.docs-origin{position:absolute;top:0;left:0}body{font:14px system-ui}img{max-width:100%}.docx-wrapper{padding:20px!important;align-items:flex-start!important}.docx{margin:0 auto 20px!important;flex-shrink:0}a{pointer-events:none}</style></head><body></body></html>";
		// iOS WebKit never fires "load" for this srcdoc frame under acode://, so
		// write into the same-origin document when it is reachable. Moving the
		// frame (e.g. into a split pane) gives it a fresh blank document.
		let shown: Document | undefined;
		const load = () => {
			const doc = frame.contentDocument;
			if (!doc || doc === shown) return;
			shown = doc;
			if (!doc.getElementById("docs-layout")) {
				doc.open();
				doc.write(html);
				doc.close();
			}
			void render();
		};
		frame.addEventListener("load", load);
		if (frame.contentDocument) load();
		else frame.srcdoc = html;
		return () => {
			active = false;
			observer.disconnect();
			removePinch();
			frame.removeEventListener("load", load);
			frame.contentDocument?.removeEventListener(
				"keydown",
				host.handleShortcut,
				true,
			);
		};
	}, [bytes, host]);
	useActions(
		{
			"zoom-in": () =>
				setZoom(String(Math.min(300, currentZoom() + 25))),
			"zoom-out": () =>
				setZoom(String(Math.max(25, currentZoom() - 25))),
			"fit-width": () => setZoom("fit"),
			previous: () =>
				scroller()?.scrollBy(0, -(iframe.current?.clientHeight || 600)),
			next: () =>
				scroller()?.scrollBy(0, iframe.current?.clientHeight || 600),
			"go-to": async () => {
				const pages =
					iframe.current?.contentDocument?.querySelectorAll<HTMLElement>(
						"section.docx",
					);
				if (!pages?.length) return;
				const value = await host.dialogs.prompt(
					`Page (1–${pages.length})`,
					"1",
					"number",
				);
				if (value === null) return;
				const page = pages[Number(value) - 1];
				if (!page) throw Error("Enter a valid page number.");
				page.scrollIntoView({ block: "start" });
			},
		},
		ready
			? toolbar({
					previous: {},
					next: {},
					"go-to": { label: "Go to page" },
					"zoom-in": {},
					"zoom-out": {},
				})
			: {},
		active && ready,
	);
	return (
		<>
			{active && !ready && (
				<div className="preview-progress" role="status">
					<span className="spinner" />
					Rendering preview…
				</div>
			)}
			<iframe
				ref={iframe}
				className="word-frame"
				// WebKit skips even the host's listeners in a script-less sandbox; the
				// frame CSP (default-src 'none') still blocks every script.
				sandbox="allow-same-origin allow-scripts"
				title="Word document preview"
				referrerPolicy="no-referrer"
			/>
		</>
	);
}
