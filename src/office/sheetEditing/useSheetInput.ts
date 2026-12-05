import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

export default function useSheetInput({
	value,
	address,
	sheetKey,
	disabled,
	commitValue,
}: {
	value: string;
	address: string;
	sheetKey: string;
	disabled: boolean;
	commitValue: (address: string, value: string) => void;
}) {
	const inputRef = useRef<HTMLInputElement>(null);
	const [draft, setDraft] = useState(value);
	const [error, setError] = useState("");
	const [editingCell, setEditingCell] = useState("");
	const cellKey = `${sheetKey}!${address}`;
	const visible = editingCell === cellKey;
	const editing = useRef(false);
	const current = useRef({ value, address, disabled, commitValue, draft });
	current.current = { value, address, disabled, commitValue, draft };
	// biome-ignore lint/correctness/useExhaustiveDependencies: Switching to another cell or sheet must clear the draft even when the values match.
	useEffect(() => {
		setDraft(value);
		setError("");
		editing.current = false;
	}, [address, sheetKey]);
	useEffect(() => {
		if (!editing.current) setDraft(value);
	}, [value]);
	useEffect(() => {
		if (visible) inputRef.current?.focus({ preventScroll: true });
	}, [visible]);
	return {
		dirty: visible && draft !== value,
		props: {
			address,
			visible,
			value: draft,
			disabled,
			error,
			inputRef,
			onFocus: () => {
				editing.current = true;
			},
			onChange: (next: string) => {
				editing.current = true;
				setDraft(next);
				setError("");
			},
			onCommit: done,
			onCancel: cancel,
		},
		start(target = address) {
			if (!disabled) {
				flushSync(() => setEditingCell(`${sheetKey}!${target}`));
				editing.current = true;
				inputRef.current?.focus({ preventScroll: true });
			}
		},
		commit,
		blur() {
			inputRef.current?.blur();
			editing.current = false;
			setEditingCell("");
		},
	};

	function commit() {
		const latest = current.current;
		if (!editing.current || latest.disabled) return true;
		try {
			if (latest.value !== latest.draft)
				flushSync(() => latest.commitValue(latest.address, latest.draft));
			editing.current = false;
			setDraft(current.current.value);
			setError("");
			return true;
		} catch (error) {
			console.error("Unable to edit cell", error);
			setError(
				error instanceof Error ? error.message : "Unable to update this cell.",
			);
			return false;
		}
	}
	function done() {
		if (commit()) {
			inputRef.current?.blur();
			setEditingCell("");
		}
	}
	function cancel() {
		setDraft(current.current.value);
		setError("");
		editing.current = false;
		inputRef.current?.blur();
		setEditingCell("");
	}
}
