import equal from "fast-deep-equal";

/** Immutable content snapshots, independent of selection and monotonic revisions. */
export function contentState<T>(
	initial: T,
	same: (a: T, b: T) => boolean = equal,
) {
	let saved = initial;
	let prepared: { revision: number; value: T } | undefined;
	let previous = initial;
	let dirty = false;
	return {
		get saved() {
			return saved;
		},
		restore(value: T) {
			saved = value;
			dirty = !same(previous, saved);
		},
		isDirty(value: T) {
			if (value !== previous) {
				previous = value;
				dirty = !same(value, saved);
			}
			return dirty;
		},
		prepare(revision: number, value: T) {
			prepared = { revision, value };
		},
		acknowledge(revision: number) {
			if (!prepared || prepared.revision !== revision)
				throw Error("The saved document snapshot is no longer available.");
			saved = prepared.value;
			prepared = undefined;
			dirty = !same(previous, saved);
		},
	};
}
