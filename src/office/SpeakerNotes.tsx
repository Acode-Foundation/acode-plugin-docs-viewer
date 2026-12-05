import { useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import ToolIconButton from "../components/ToolIconButton";
import { installSlideTouch } from "../engines/runtime/slideTouch";
import { safeHtml } from "./sanitize";

/** The toolbar owns visibility; this panel never owns or replaces an active editor. */
export function SpeakerNotes({
	open,
	index,
	html,
	editable = false,
	editing = false,
	disabled = false,
	onClose,
	onActivate,
}: {
	open: boolean;
	index: number;
	html: string;
	editable?: boolean;
	editing?: boolean;
	disabled?: boolean;
	onClose(): void;
	onActivate?(element: HTMLElement, point: { x: number; y: number }): void;
}) {
	const title = useId(),
		content = useRef<HTMLDivElement>(null);
	const current = useRef({ index, editable, editing, disabled, onActivate });
	current.current = { index, editable, editing, disabled, onActivate };
	const clean = useMemo(
		() => (open && !editing ? safeHtml(html) : ""),
		[open, editing, html],
	);
	const empty = useMemo(() => {
		const template = document.createElement("template");
		template.innerHTML = clean;
		return (
			!template.content.textContent?.trim() &&
			!template.content.querySelector("img, table")
		);
	}, [clean]);
	useLayoutEffect(() => {
		if (content.current && !editing) content.current.innerHTML = clean;
	}, [open, index, clean, editing]);
	useEffect(() => {
		const element = content.current;
		if (!open || !element) return;
		return installSlideTouch(element.parentElement!, {
			generation: () =>
				`${current.current.index}:${current.current.editing}:${current.current.disabled}`,
			intent: (_target, point) => {
				if (
					!current.current.editable ||
					current.current.editing ||
					current.current.disabled
				)
					return;
				return () => current.current.onActivate?.(element, point);
			},
		});
	}, [open]);
	if (!open) return null;
	const placeholder = editable
		? "Tap to add speaker notes"
		: "No speaker notes";
	return (
		<section className="slide-notes" role="region" aria-labelledby={title}>
			<header
				className="slide-notes-header"
				onMouseDown={(event) => event.preventDefault()}
			>
				<h2 id={title}>Speaker notes · Slide {index + 1}</h2>
				<ToolIconButton
					icon="close"
					label="Close speaker notes"
					disabled={disabled}
					onClick={onClose}
				/>
			</header>
			<div className="slide-notes-body">
				{empty && !editing && (
					<span className="slide-notes-placeholder">{placeholder}</span>
				)}
				<div
					ref={content}
					className="slide-notes-content"
					data-editable={(editable && !disabled) || undefined}
					onClick={(event) => {
						if (editable && !editing && !disabled)
							onActivate?.(event.currentTarget, {
								x: event.clientX,
								y: event.clientY,
							});
					}}
				/>
			</div>
		</section>
	);
}
