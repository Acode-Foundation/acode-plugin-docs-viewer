const objects =
	"img, svg, [data-image-metadata], [data-slide-object], [data-pdf-annotation], .pdf-annotations__controller, .document-thumbnails__item";

export default function installObjectInteractions(
	root: Document | ShadowRoot | HTMLElement,
	onHold?: (target: Element) => void,
) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const pointers = new Set<number>();
	let origin: { id: number; x: number; y: number } | undefined;
	const cancel = () => {
		clearTimeout(timer);
		origin = undefined;
	};
	const preventNativeSelection = (event: Event) => {
		const target = event.target;
		if (!(target instanceof Element) || !target.closest(objects)) return;
		if (
			target.closest('[contenteditable="true"], input, textarea') &&
			!target.closest("img, svg")
		)
			return;
		event.preventDefault();
	};
	const down = (event: Event) => {
		const pointer = event as PointerEvent;
		if (!onHold || pointer.pointerType !== "touch") return;
		pointers.add(pointer.pointerId);
		if (pointers.size !== 1) {
			cancel();
			return;
		}
		const target = pointer.target;
		if (!(target instanceof Element) || !target.closest(objects)) return;
		if (
			target.closest('[contenteditable="true"], input, textarea') &&
			!target.closest("img, svg")
		)
			return;
		origin = { id: pointer.pointerId, x: pointer.clientX, y: pointer.clientY };
		timer = setTimeout(() => {
			if (target.isConnected) onHold(target);
			cancel();
		}, 450);
	};
	const finish = (event: Event) => {
		pointers.delete((event as PointerEvent).pointerId);
		cancel();
	};
	const move = (event: Event) => {
		const pointer = event as PointerEvent;
		if (
			origin?.id === pointer.pointerId &&
			Math.hypot(pointer.clientX - origin.x, pointer.clientY - origin.y) > 8
		)
			cancel();
	};
	root.addEventListener("contextmenu", preventNativeSelection, true);
	root.addEventListener("selectstart", preventNativeSelection, true);
	root.addEventListener("pointerdown", down, true);
	root.addEventListener("pointermove", move, true);
	root.addEventListener("pointerup", finish, true);
	root.addEventListener("pointercancel", finish, true);
	root.addEventListener("scroll", cancel, true);
	return () => {
		cancel();
		root.removeEventListener("contextmenu", preventNativeSelection, true);
		root.removeEventListener("selectstart", preventNativeSelection, true);
		root.removeEventListener("pointerdown", down, true);
		root.removeEventListener("pointermove", move, true);
		root.removeEventListener("pointerup", finish, true);
		root.removeEventListener("pointercancel", finish, true);
		root.removeEventListener("scroll", cancel, true);
	};
}
