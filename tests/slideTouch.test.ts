// @vitest-environment jsdom
import { installSlideTouch } from "../src/engines/runtime/slideTouch";

function pointer(
	target: EventTarget,
	type: string,
	x = 0,
	id = 1,
	pointerType = "touch",
) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	Object.assign(event, { clientX: x, clientY: 0, pointerId: id, pointerType });
	target.dispatchEvent(event);
	return event;
}
it("keeps focus and selection on slides and notes during scrolling; only a completed outside tap deselects", () => {
	const stage = document.createElement("div"),
		text = document.createElement("div");
	stage.append(text);
	document.body.append(stage);
	Object.defineProperty(stage, "clientWidth", { value: 400 });
	const apply = vi.fn();
	let generation = 0;
	const dispose = installSlideTouch(stage, {
		generation: () => generation,
		intent: (target) => (target === text ? undefined : apply),
	});
	expect(pointer(stage, "pointerdown").defaultPrevented).toBe(true);
	expect(apply).not.toHaveBeenCalled();
	pointer(window, "pointermove", 30);
	pointer(window, "pointerup", 30);
	expect(apply).not.toHaveBeenCalled();
	pointer(stage, "pointerdown");
	stage.dispatchEvent(new Event("scroll"));
	pointer(window, "pointerup");
	expect(apply).not.toHaveBeenCalled();
	pointer(stage, "pointerdown");
	pointer(window, "pointerup");
	expect(apply).toHaveBeenCalledOnce();
	expect(pointer(text, "pointerdown").defaultPrevented).toBe(false);
	pointer(window, "pointerup");
	expect(apply).toHaveBeenCalledOnce();
	pointer(stage, "pointerdown");
	generation++;
	pointer(window, "pointerup");
	expect(apply).toHaveBeenCalledOnce();
	pointer(stage, "pointerdown");
	pointer(window, "pointercancel");
	pointer(window, "pointerup");
	expect(apply).toHaveBeenCalledOnce();
	pointer(stage, "pointerdown");
	pointer(stage, "pointerdown", 0, 2);
	pointer(window, "pointerup");
	expect(apply).toHaveBeenCalledOnce();
	pointer(stage, "pointerdown");
	dispose();
	pointer(window, "pointerup");
	expect(apply).toHaveBeenCalledOnce();
	stage.remove();
});
