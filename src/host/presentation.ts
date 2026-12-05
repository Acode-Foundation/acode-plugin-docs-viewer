import type { EditorManager, EditorTab, PluginPage } from "./types";

/** Existing per-file run events own the title-bar button. No global command replacement. */
export function registerPresentation(
	tab: EditorTab,
	manager: EditorManager,
	run: () => void | Promise<void>,
	onError: (error: unknown) => void,
) {
	let disposed = false;
	let starting = false;
	const canrun = (event: Event) => {
		event.preventDefault();
		void tab.writeCanRun?.(() => !disposed);
	};
	const play = (event: Event) => {
		event.preventDefault();
		if (!disposed && !starting && manager.activeFile === tab) {
			starting = true;
			void Promise.resolve()
				.then(() => {
					if (!disposed && manager.activeFile === tab) return run();
				})
				.catch(onError)
				.finally(() => {
					starting = false;
				});
		}
	};
	tab.on("canrun", canrun);
	tab.on("run", play);
	manager.emit?.("file-loaded", tab);
	return () => {
		if (disposed) return;
		disposed = true;
		tab.off("canrun", canrun);
		tab.off("run", play);
		manager.emit?.("file-loaded", tab);
	};
}
export function createDocumentPage(
	page: PluginPage,
	title: string,
	stylesUrl: string,
	mount: (root: ShadowRoot, close: () => void) => () => void,
	options?: { fullBleed?: boolean },
) {
	if (page.isConnected) return () => {};
	page.settitle(title);
	const header = page.querySelector<HTMLElement>(":scope > header");
	const headerDisplay = header?.style.display || "";
	const bodyStyle = page.body.style.cssText;
	if (options?.fullBleed) {
		if (header) header.style.display = "none";
		page.body.style.height = "100%";
		page.body.style.minHeight = "0";
	}
	const surface = document.createElement("div");
	surface.style.cssText = "height:100%;width:100%;display:flex;min-height:0";
	page.body.append(surface);
	const root = surface.attachShadow({ mode: "open" });
	const style = document.createElement("link");
	style.rel = "stylesheet";
	style.href = stylesUrl;
	root.append(style);
	let closed = false;
	let cleanup: (() => void) | undefined;
	const onhide = page.onhide;
	const close = () => {
		if (!closed) page.hide();
	};
	page.onhide = () => {
		if (closed) return;
		closed = true;
		try {
			cleanup?.();
		} finally {
			surface.remove();
			if (options?.fullBleed) {
				if (header) header.style.display = headerDisplay;
				page.body.style.cssText = bodyStyle;
			}
			page.onhide = onhide;
			onhide?.call(page);
		}
	};
	try {
		cleanup = mount(root, close);
		page.show();
	} catch (error) {
		page.hide();
		throw error;
	}
	return close;
}
