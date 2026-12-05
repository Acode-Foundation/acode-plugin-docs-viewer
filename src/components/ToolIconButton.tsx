import {
	type ComponentProps,
	isValidElement,
	type MouseEventHandler,
	type ReactElement,
	type RefObject,
} from "react";
import Icon from "./Icon";

export interface ToolIconButtonProps {
	className?: string;
	controls?: string;
	disabled?: boolean;
	expanded?: boolean;
	hasPopup?: "dialog" | "menu";
	icon: ComponentProps<typeof Icon>["name"] | ReactElement;
	iconSize?: number;
	label: string;
	pressed?: boolean | "mixed";
	ref?: RefObject<HTMLButtonElement | null>;
	showLabel?: boolean;
	showChevron?: boolean;
	tabIndex?: number;
	title?: string;
	value?: string;
	tone?: "accent" | "danger" | "default";
	onClick: MouseEventHandler<HTMLButtonElement>;
}

export default function ToolIconButton({
	className,
	controls,
	disabled,
	expanded,
	hasPopup,
	icon,
	iconSize = 19,
	label,
	pressed,
	ref,
	showLabel = false,
	showChevron = true,
	tabIndex,
	title = label,
	value,
	tone = "default",
	onClick,
}: ToolIconButtonProps) {
	const classes = [
		"tool-icon-button",
		`tool-icon-button--${tone}`,
		showLabel ? "tool-icon-button--labelled" : undefined,
		value !== undefined ? "tool-icon-button--value" : undefined,
		className,
	]
		.filter(Boolean)
		.join(" ");
	return (
		<button
			ref={ref}
			type="button"
			tabIndex={tabIndex}
			className={classes}
			aria-controls={controls}
			aria-expanded={expanded}
			aria-haspopup={hasPopup}
			aria-label={label}
			data-label={label}
			aria-pressed={pressed}
			disabled={disabled}
			title={title}
			onClick={onClick}
		>
			{value !== undefined ? (
				<>
					<span aria-hidden="true">{value}</span>
					{showChevron ? <Icon name="chevron-down" size={14} /> : null}
				</>
			) : isValidElement(icon) ? (
				icon
			) : (
				<Icon name={icon} size={iconSize} />
			)}
			{showLabel ? <span>{label}</span> : null}
		</button>
	);
}
