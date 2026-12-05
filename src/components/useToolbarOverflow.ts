import { type RefObject, useLayoutEffect, useState } from "react";

export default function useToolbarOverflow(
	content: RefObject<HTMLDivElement | null>,
	tools: RefObject<HTMLDivElement | null>,
) {
	const [overflow, setOverflow] = useState({ start: false, end: false });

	useLayoutEffect(() => {
		const viewport = content.current;
		const row = tools.current;
		if (!viewport || !row) return;
		const update = () => {
			const start = viewport.scrollLeft > 1;
			const end =
				viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 1;
			setOverflow((current) =>
				current.start === start && current.end === end
					? current
					: { start, end },
			);
		};
		const observer =
			typeof ResizeObserver === "function"
				? new ResizeObserver(update)
				: undefined;
		observer?.observe(viewport);
		observer?.observe(row);
		viewport.addEventListener("scroll", update, { passive: true });
		update();
		return () => {
			observer?.disconnect();
			viewport.removeEventListener("scroll", update);
		};
	}, [content, tools]);

	return overflow;
}
