import { serve } from "./bridge";
import type { PdfLine } from "./pdfCore";
import type { EditorSession } from "../types";

serve(async (input) => {
	const worker = new Worker(new URL("pdfWorker.js", import.meta.url), {
		type: "module",
	});
	let resolveWorker!: () => void, rejectWorker!: (error: Error) => void;
	const workerReady = new Promise<void>((resolve, reject) => {
		resolveWorker = resolve;
		rejectWorker = reject;
	});
	let sequence = 0,
		revision = 0;
	const pending = new Map<
		number,
		{ resolve(value: any): void; reject(error: Error): void }
	>();
	worker.onerror = (event) => {
		const error = Error(event.message || "The PDF worker could not start.");
		rejectWorker(error);
		for (const job of pending.values()) job.reject(error);
		pending.clear();
	};
	worker.onmessage = ({ data }) => {
		if (data.type === "ready") {
			resolveWorker();
			return;
		}
		const job = pending.get(data.id);
		pending.delete(data.id);
		data.error ? job?.reject(Error(data.error)) : job?.resolve(data.value);
	};
	const call = (method: string, extra = {}) =>
		new Promise<any>((resolve, reject) => {
			const id = ++sequence;
			pending.set(id, { resolve, reject });
			worker.postMessage({ id, method, bytes: input.bytes, ...extra });
		});
	await workerReady;
	const result: {
		readOnly: boolean;
		pages: {
			rect: number[];
			image: Uint8Array<ArrayBuffer>;
			lines: PdfLine[];
		}[];
	} = await call("open");
	const edits: Record<number, Record<number, string>> = {};
	const listeners = new Set<() => void>();
	const urls: string[] = [];
	const root = document.querySelector("#editor")!;
	result.pages.forEach((page, p) => {
		const surface = document.createElement("div");
		surface.className = "pdf-page";
		surface.style.width = page.rect[2] + "px";
		surface.style.height = page.rect[3] + "px";
		const image = document.createElement("img");
		image.src = URL.createObjectURL(
			new Blob([page.image], { type: "image/png" }),
		);
		urls.push(image.src);
		surface.append(image);
		page.lines.forEach((line, index) => {
			if (!line.editable || input.readOnly || result.readOnly) return;
			const field = document.createElement("div");
			field.contentEditable = "plaintext-only";
			field.textContent = line.text;
			field.className = "pdf-line";
			field.setAttribute("aria-label", "PDF text");
			Object.assign(field.style, {
				left: line.rect[0] + "px",
				top: line.rect[1] + "px",
				width: line.rect[2] - line.rect[0] + "px",
				height: line.rect[3] - line.rect[1] + "px",
				fontSize: line.size + "px",
				lineHeight: line.rect[3] - line.rect[1] + "px",
				fontFamily: line.font.startsWith("Times")
					? "serif"
					: line.font.startsWith("Courier")
						? "monospace"
						: "sans-serif",
			});
			field.addEventListener("input", () => {
				(edits[p] ||= {})[index] = field.textContent || "";
				revision++;
				for (const fn of listeners) fn();
			});
			surface.append(field);
		});
		root.append(surface);
	});
	(root as HTMLElement).style.zoom = String(
		Math.min(1, innerWidth / result.pages[0].rect[2]),
	);
	const session: EditorSession = {
		ready: Promise.resolve(),
		getState: () => ({
			revision,
			readOnly: result.readOnly || input.readOnly,
			busy: false,
			capabilities: {},
		}),
		subscribe(fn) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
		async captureSelection() {
			return { revision, value: null };
		},
		async restoreSelection() {},
		async execute() {},
		async serialize(name, expected) {
			if (!/\.pdf$/i.test(name) || expected !== revision)
				throw Error("Cannot save this revision.");
			const bytes = await call("serialize", { edits });
			if (expected !== revision) throw Error("The PDF changed during saving.");
			return { revision, bytes };
		},
		dispose() {
			worker.terminate();
			for (const job of pending.values()) job.reject(Error("Closed"));
			pending.clear();
			urls.forEach(URL.revokeObjectURL);
			listeners.clear();
			root.replaceChildren();
		},
	};
	return session;
});
