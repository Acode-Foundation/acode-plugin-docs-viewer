// Evaluate in the debuggable Acode WebView. Only synthetic test files are used.
// Copy .cache/engine-gates to cordova.file.externalDataDirectory/direct-engine-gates first.
window.openDocsGate = async (
	engine = "word",
	fixture = "sample.docx",
	suppliedBytes,
) => {
	if (window.__directGate) {
		window.__directGate.port.postMessage({ method: "dispose" });
		window.__directGate.port.close();
		await window.__directGate.tab.remove(true);
	}
	const folder =
		"content://com.android.externalstorage.documents/tree/primary%3ADownload%2FAcodeDocsTest-20260913";
	const bytes =
		suppliedBytes ||
		(await acode
			.require("fsOperation")(acode.require("Url").join(folder, fixture))
			.readFile());
	const url = await acode
		.require("helpers")
		.toInternalUri(
			cordova.file.externalDataDirectory +
				"direct-engine-gates/" +
				engine +
				".html",
		);
	const outer = document.createElement("div");
	outer.style.cssText = "height:100%;width:100%";
	const root = outer.attachShadow({ mode: "open" });
	const frame = document.createElement("iframe");
	frame.style.cssText = "height:100%;width:100%;border:0";
	frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
	root.append(frame);
	const tab = new (acode.require("EditorFile"))(engine + " engine gate", {
		content: outer,
		type: "docs",
		render: true,
		hideQuickTools: true,
		persistInSession: false,
	});
	const channel = new MessageChannel();
	const gate = (window.__directGate = {
		tab,
		frame,
		original: bytes,
		state: null,
		seq: 1,
		pending: new Map(),
		events: [],
		port: channel.port1,
	});
	gate.call = (method, ...args) =>
		new Promise((resolve, reject) => {
			const id = ++gate.seq;
			const timer = setTimeout(() => {
				gate.pending.delete(id);
				reject(Error("Gate request timed out"));
			}, 20000);
			gate.pending.set(id, { resolve, reject, timer });
			gate.port.postMessage({ id, method, args });
		});
	gate.port.onmessage = ({ data }) => {
		if (data.type === "state") {
			gate.state = data.state;
			return;
		}
		gate.events.push(data);
		const job = gate.pending.get(data.id);
		if (job) {
			clearTimeout(job.timer);
			gate.pending.delete(data.id);
			data.error ? job.reject(Error(data.error)) : job.resolve(data.value);
		}
	};
	frame.onload = () =>
		frame.contentWindow.postMessage(
			{
				type: "acode-docs-init",
				id: 1,
				input: { name: fixture, bytes, readOnly: false },
			},
			location.origin,
			[channel.port2],
		);
	frame.src = url;
	return "Opening " + engine;
};
