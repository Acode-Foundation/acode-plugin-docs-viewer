import equal from "fast-deep-equal";
/** Persistent document snapshots share unchanged slides and media. Selection never enters history. */
export function slideHistory<T>(
	initial: T,
	same: (a: T, b: T) => boolean = equal,
) {
	let values = [initial],
		index = 0,
		lastGroup = "",
		lastTime = 0;
	return {
		get value() {
			return values[index];
		},
		get canUndo() {
			return index > 0;
		},
		get canRedo() {
			return index < values.length - 1;
		},
		change(value: T, group = "") {
			if (same(value, values[index])) return false;
			const now = performance.now();
			if (
				group &&
				group === lastGroup &&
				index > 0 &&
				index === values.length - 1 &&
				now - lastTime < 600
			)
				values[index] = value;
			else {
				values = values.slice(0, index + 1);
				values.push(value);
				index++;
			}
			lastGroup = group;
			lastTime = now;
			return true;
		},
		undo() {
			if (index === 0) return false;
			index--;
			lastGroup = "";
			return true;
		},
		redo() {
			if (index === values.length - 1) return false;
			index++;
			lastGroup = "";
			return true;
		},
	};
}
