/** Delay outside-touch focus changes until a tap, leaving native panning and text selection alone. */
export function installSlideTouch(
	stage: HTMLElement,
	options: {
		generation(): unknown;
		intent(
			target: Element,
			point: { x: number; y: number },
		): (() => void) | undefined;
	},
) {
	const win = stage.ownerDocument.defaultView!;
	let pending:
		| { id: number; x: number; y: number; generation: unknown; apply(): void }
		| undefined;
	let suppressClick = false;
	const cancel = () => {
		pending = undefined;
	};
	const down = (event: PointerEvent) => {
		if (event.pointerType !== "touch") return;
		if (pending) {
			cancel();
			return;
		}
		const apply = options.intent(event.target as Element, {
			x: event.clientX,
			y: event.clientY,
		});
		if (!apply) return;
		pending = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			generation: options.generation(),
			apply,
		};
		suppressClick = true;
		// Cancels compatibility mouse focus, NOT native touch scrolling (touch-action controls that).
		event.preventDefault();
		event.stopPropagation();
	};
	const move = (event: PointerEvent) => {
		if (
			pending &&
			pending.id === event.pointerId &&
			Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10
		)
			cancel();
	};
	const up = (event: PointerEvent) => {
		if (!pending || pending.id !== event.pointerId) return;
		const tap = pending;
		cancel();
		if (
			tap.generation === options.generation() &&
			stage.isConnected &&
			stage.clientWidth > 0
		)
			tap.apply();
	};
	const multi = (event: TouchEvent) => {
		if (event.touches.length > 1) cancel();
	};
	const click = (event: MouseEvent) => {
		if (!suppressClick || event.detail === 0) return;
		suppressClick = false;
		event.preventDefault();
		event.stopPropagation();
	};
	const mouse = (event: PointerEvent) => {
		if (event.pointerType !== "touch") suppressClick = false;
	};
	stage.addEventListener("pointerdown", down, true);
	stage.addEventListener("click", click, true);
	stage.addEventListener("scroll", cancel, true);
	win.addEventListener("pointerdown", mouse, true);
	win.addEventListener("pointermove", move);
	win.addEventListener("pointerup", up);
	win.addEventListener("pointercancel", cancel);
	win.addEventListener("touchstart", multi, true);
	win.addEventListener("blur", cancel);
	return () => {
		cancel();
		stage.removeEventListener("pointerdown", down, true);
		stage.removeEventListener("click", click, true);
		stage.removeEventListener("scroll", cancel, true);
		win.removeEventListener("pointerdown", mouse, true);
		win.removeEventListener("pointermove", move);
		win.removeEventListener("pointerup", up);
		win.removeEventListener("pointercancel", cancel);
		win.removeEventListener("touchstart", multi, true);
		win.removeEventListener("blur", cancel);
	};
}
