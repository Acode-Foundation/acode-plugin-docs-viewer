import { useCallback, useRef, useState } from "react";
import equal from "fast-deep-equal";
export function useHistory<T>(initial: T, baseline: T = initial) {
	const [frames, setFrames] = useState<T[]>([initial]);
	const [index, setIndex] = useState(0);
	const saved = useRef(baseline);
	const value = frames[index];
	const current = useRef(value);
	current.current = value;
	const change = useCallback(
		(next: T) => {
			if (equal(current.current, next)) return;
			setFrames((current) => [...current.slice(0, index + 1).slice(-99), next]);
			setIndex(Math.min(index + 1, 99));
		},
		[index],
	);
	const reset = useCallback((next: T) => {
		setFrames([next]);
		setIndex(0);
		saved.current = next;
	}, []);
	const [saveVersion, setSaveVersion] = useState(0);
	void saveVersion;
	return {
		value,
		saved: saved.current,
		change,
		reset,
		dirty: !equal(value, saved.current),
		canUndo: index > 0,
		canRedo: index < frames.length - 1,
		undo: () => setIndex(Math.max(0, index - 1)),
		redo: () => setIndex(Math.min(frames.length - 1, index + 1)),
		markSaved: (snapshot: T) => {
			saved.current = snapshot;
			setSaveVersion((version) => version + 1);
			return !equal(current.current, snapshot);
		},
	};
}
