// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useHistory } from "../src/office/useHistory";
it("clears dirty state on an equivalent manual edit and ignores no-op history entries", () => {
	const { result } = renderHook(() =>
		useHistory({ text: "Saved", bold: true }),
	);
	act(() => result.current.change({ text: "Saved", bold: true }));
	expect(result.current.canUndo).toBe(false);
	act(() => result.current.change({ text: "Changed", bold: true }));
	act(() => result.current.change({ text: "Saved", bold: true }));
	expect(result.current.dirty).toBe(false);
	act(() => result.current.undo());
	expect(result.current.dirty).toBe(true);
});
it("keeps a bounded history without losing the current frame or confusing saved revisions", () => {
	const { result } = renderHook(() => useHistory({ value: 0 }));
	for (let i = 1; i <= 140; i++) act(() => result.current.change({ value: i }));
	expect(result.current.value.value).toBe(140);
	act(() => result.current.markSaved(result.current.value));
	expect(result.current.dirty).toBe(false);
	act(() => result.current.undo());
	expect(result.current.value.value).toBe(139);
	expect(result.current.dirty).toBe(true);
	act(() => result.current.redo());
	expect(result.current.dirty).toBe(false);
});

it("reports the latest dirty state synchronously when acknowledging an older saved revision", () => {
	const { result } = renderHook(() => useHistory({ value: 0 }));
	act(() => result.current.change({ value: 1 }));
	const written = result.current.value;
	const acknowledge = result.current.markSaved;
	act(() => result.current.change({ value: 2 }));
	act(() => expect(acknowledge(written)).toBe(true));
	expect(result.current.dirty).toBe(true);
	act(() => result.current.undo());
	expect(result.current.dirty).toBe(false);
	act(() => expect(result.current.markSaved(result.current.value)).toBe(false));
});
