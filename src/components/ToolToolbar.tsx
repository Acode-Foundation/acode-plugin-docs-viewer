import {
	type HTMLAttributes,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	useRef,
} from "react";
import useToolbarOverflow from "./useToolbarOverflow";

interface ToolToolbarProps extends HTMLAttributes<HTMLDivElement> {
	children: ReactNode;
	endActions?: ReactNode;
	label: string;
	ref?: RefObject<HTMLDivElement | null>;
}

export default function ToolToolbar({
	children,
	className = "",
	endActions,
	label,
	onKeyDown,
	ref,
	...props
}: ToolToolbarProps) {
	const content = useRef<HTMLDivElement>(null);
	const tools = useRef<HTMLDivElement>(null);
	const overflow = useToolbarOverflow(content, tools);

	return (
		<div
			{...props}
			ref={ref}
			className={`tool-toolbar ${className}`.trim()}
			role="toolbar"
			aria-label={label}
			aria-orientation="horizontal"
			onKeyDown={(event) => {
				onKeyDown?.(event);
				if (!event.defaultPrevented) moveToolbarFocus(event);
			}}
		>
			<div className="tool-toolbar__inner">
				<div
					className="tool-toolbar__content"
					ref={content}
					data-overflow-start={overflow.start}
					data-overflow-end={overflow.end}
				>
					<div className="tool-toolbar__tools" ref={tools}>
						{children}
					</div>
				</div>
				{endActions ? (
					<div className="tool-toolbar__end">{endActions}</div>
				) : null}
			</div>
		</div>
	);
}

function moveToolbarFocus(event: KeyboardEvent<HTMLDivElement>) {
	if (event.altKey || event.ctrlKey || event.metaKey) return;
	if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
	const buttons = Array.from(
		event.currentTarget.querySelectorAll<HTMLButtonElement>(
			"button:not(:disabled)",
		),
	).filter(isVisibleTool);
	const index = buttons.indexOf(event.target as HTMLButtonElement);
	if (index < 0) return;
	event.preventDefault();
	event.stopPropagation();
	const next =
		event.key === "Home"
			? 0
			: event.key === "End"
				? buttons.length - 1
				: (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) %
					buttons.length;
	buttons[next]?.focus();
}

function isVisibleTool(button: HTMLButtonElement) {
	if (button.checkVisibility) return button.checkVisibility();
	let element: HTMLElement | null = button;
	while (element) {
		const style = getComputedStyle(element);
		if (style.display === "none" || style.visibility === "hidden") return false;
		element = element.parentElement;
	}
	return true;
}
