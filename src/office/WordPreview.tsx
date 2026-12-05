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
		doc.body.style.setProperty("zoom", String(scale));
		doc.body.style.width = `${frame.clientWidth / scale}px`;
	};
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
			x: frame.contentWindow?.scrollX || 0,
			y: frame.contentWindow?.scrollY || 0,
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
				const body = doc.createElement("div");
				doc.body.textContent = "";
				doc.body.appendChild(body);
				await renderAsync(clean, body, doc.head, {
					useBase64URL: true,
					renderAltChunks: false,
					renderComments: true,
					renderChanges: true,
					ignoreLastRenderedPageBreak: false,
				});
				if (active) {
					fit();
					removePinch();
					removePinch = installPinchZoom({
						viewport: doc.documentElement,
						surface: () => doc.body,
						getScale: () =>
							Number(doc.body.style.getPropertyValue("zoom")) || 1,
						setScale: (scale) => {
							zoomRef.current = String(scale * 100);
							fit();
						},
					});
					frame.contentWindow?.scrollTo(position.x, position.y);
					setRendered(bytes);
				}
			} catch (e) {
				if (active) await host.dialogs.error(e);
			}
		};
		frame.addEventListener("load", render);
		frame.srcdoc =
			"<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data: blob:; base-uri 'none'; form-action 'none'\"><style>html,body{margin:0;background:#e8eaf0;color:#222}body{font:14px system-ui}img{max-width:100%}.docx-wrapper{padding:20px!important;align-items:flex-start!important}.docx{margin:0 auto 20px!important;flex-shrink:0}a{pointer-events:none}</style></head><body></body></html>";
		return () => {
			active = false;
			observer.disconnect();
			removePinch();
			frame.removeEventListener("load", render);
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
				setZoom(String(Math.min(300, (Number(zoomRef.current) || 100) + 25))),
			"zoom-out": () =>
				setZoom(String(Math.max(25, (Number(zoomRef.current) || 100) - 25))),
			"fit-width": () => setZoom("fit"),
			previous: () =>
				iframe.current?.contentWindow?.scrollBy(
					0,
					-(iframe.current?.clientHeight || 600),
				),
			next: () =>
				iframe.current?.contentWindow?.scrollBy(
					0,
					iframe.current?.clientHeight || 600,
				),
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
				sandbox="allow-same-origin"
				title="Word document preview"
				referrerPolicy="no-referrer"
			/>
		</>
	);
}
