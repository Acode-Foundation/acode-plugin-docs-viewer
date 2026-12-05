// Open a clean, short synthetic DOCX in the installed plugin first (1–2 pages).
// adb forward tcp:9227 localabstract:webview_devtools_remote_<Acode PID>
// node scripts/engine-gates/word-position.mjs <fixture.docx> [CDP port]
import assert from "node:assert/strict";

const fixture = process.argv[2];
assert(fixture?.endsWith(".docx"), "Supply the active synthetic DOCX filename");
const targets = await (
	await fetch(`http://127.0.0.1:${process.argv[3] || 9227}/json/list`)
).json();
const target = targets.find(
	(entry) => entry.url === "https://localhost/index.html",
);
assert(target, "Acode WebView is unavailable");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	socket.addEventListener("open", resolve, { once: true });
	socket.addEventListener("error", reject, { once: true });
});
let sequence = 0;
const pending = new Map();
socket.addEventListener("message", ({ data }) => {
	const message = JSON.parse(data),
		job = pending.get(message.id);
	if (!job) return;
	pending.delete(message.id);
	clearTimeout(job.timer);
	if (message.error) job.reject(Error(JSON.stringify(message.error)));
	else job.resolve(message.result);
});
function call(method, params = {}) {
	return new Promise((resolve, reject) => {
		const id = ++sequence;
		const timer = setTimeout(() => reject(Error(`${method} timed out`)), 10000);
		pending.set(id, { resolve, reject, timer });
		socket.send(JSON.stringify({ id, method, params }));
	});
}
async function evaluate(expression) {
	const result = await call("Runtime.evaluate", {
		expression: `(()=>{
			function find(root=document){for(const e of root.querySelectorAll('*')){
				if(!e.shadowRoot)continue;
				if(e.getBoundingClientRect().width&&e.shadowRoot.querySelector('.docs-root'))return e.shadowRoot;
				const child=find(e.shadowRoot);if(child)return child;
			}}
			const root=find(), frame=root?.querySelector('iframe'), doc=frame?.contentDocument;
			const page=doc?.querySelector('.presentation-editor__pages');
			const viewport=doc?.querySelector('.super-editor-container.contained');
			return eval(${JSON.stringify(expression)});
		})()`,
		returnByValue: true,
		awaitPromise: true,
	});
	assert(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
	return result.result.value;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const snapshot = () =>
	evaluate(`({
	name:editorManager.activeFile.filename, dirty:editorManager.activeFile.hasUnsavedChanges(),
	page:page.getBoundingClientRect().toJSON(), parent:page.parentElement.getBoundingClientRect().toJSON(),
	viewport:viewport.getBoundingClientRect().toJSON(), frame:frame.getBoundingClientRect().toJSON(),
	extent:[viewport.scrollWidth,viewport.scrollHeight],scroll:[viewport.scrollLeft,viewport.scrollTop],
	toolbar:root.querySelector('[role="toolbar"]').getBoundingClientRect().toJSON(),
	quicktools:document.querySelector('#quick-tools').getBoundingClientRect().toJSON(),
	outerScale:visualViewport.scale
})`);
function check(state) {
	assert.equal(state.name, fixture, "The active test tab changed");
	assert.equal(state.dirty, false, "Navigation changed document content");
	assert.equal(state.outerScale, 1, "Gesture scaled Acode itself");
	assert(
		state.toolbar.bottom <= state.frame.top + 1,
		"Tools must be above the document",
	);
	assert(
		state.quicktools.height > 0,
		"Enable quicktools in Acode settings for this gate",
	);
	assert(
		Math.abs(state.parent.height - state.page.height) < 2,
		"Unscaled page height leaked into the scroll container",
	);
	assert(
		Math.abs(
			state.extent[1] - Math.max(state.viewport.height, state.page.height),
		) < 2,
		"Blank vertical scroll area remains",
	);
	if (state.page.width < state.viewport.width) {
		assert(
			Math.abs(
				state.page.left + state.page.width / 2 - state.viewport.width / 2,
			) < 2,
			"Reduced page is not centered",
		);
		assert.equal(state.scroll[0], 0, "Reduced page has horizontal drift");
	}
}
async function gesture(factor, pan = 0) {
	const s = await snapshot();
	const x = s.frame.left + s.viewport.width / 2;
	const y = s.frame.top + Math.min(220, s.viewport.height / 2);
	const touch = (type, spread, delta) =>
		call("Input.dispatchTouchEvent", {
			type,
			touchPoints:
				type === "touchEnd"
					? []
					: [-1, 1].map((side, id) => ({
							x: x + side * spread + delta,
							y: y + delta,
							id,
							radiusX: 8,
							radiusY: 8,
							force: 1,
						})),
		});
	await touch("touchStart", 50, 0);
	for (let step = 1; step <= 20; step++) {
		await touch(
			"touchMove",
			50 * (1 + ((factor - 1) * step) / 20),
			(pan * step) / 20,
		);
		await pause(20);
	}
	await touch("touchEnd");
	await pause(300);
	const state = await snapshot();
	check(state);
	return state;
}
try {
	check(await snapshot());
	const small = await gesture(0.4);
	const smallPan = await gesture(1, -40);
	assert.deepEqual(
		smallPan.scroll,
		small.scroll,
		"A fitted page panned into blank space",
	);
	await gesture(2);
	const large = await gesture(2);
	const largePan = await gesture(1, -40);
	assert(
		largePan.scroll[0] > large.scroll[0] + 30,
		"Magnified page did not pan horizontally",
	);
	assert(
		largePan.scroll[1] > large.scroll[1] + 30,
		"Magnified page did not pan vertically",
	);
	const reduced = await gesture(0.4);
	await evaluate("acode.execCommand('docs-fit-width')");
	await pause(400);
	const fitted = await snapshot();
	check(fitted);
	assert(
		Math.abs(fitted.page.width - fitted.viewport.width) < 2,
		"Fit width retained stale gesture dimensions",
	);
	console.log(
		JSON.stringify({ small, smallPan, large, largePan, reduced, fitted }),
	);
} finally {
	for (const job of pending.values()) clearTimeout(job.timer);
	socket.close();
}
