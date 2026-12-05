import { useCallback, useEffect, useRef, useState } from "react";

interface ToolHintProps {
	message?: string;
}

const DEFAULT_DURATION = 2600;

export default function ToolHint({ message }: ToolHintProps) {
	if (!message) return null;
	return (
		<div className="tool-hint" role="status" aria-live="polite">
			{message}
		</div>
	);
}

export function useToolHint() {
	const [hint, setHint] = useState<string>();
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	useEffect(
		() => () => {
			if (timer.current) clearTimeout(timer.current);
		},
		[],
	);

	const showHint = useCallback(
		(message: string, duration = DEFAULT_DURATION) => {
			if (timer.current) clearTimeout(timer.current);
			setHint(message);
			timer.current = setTimeout(() => {
				setHint(undefined);
				timer.current = undefined;
			}, duration);
		},
		[],
	);

	return { hint, showHint };
}
