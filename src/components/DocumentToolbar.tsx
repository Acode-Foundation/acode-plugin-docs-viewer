import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ToolbarEntry } from "../host/types";
import { useHost } from "../host/WorkspaceContext";
import FormattingIcon from "./FormattingIcon";
import officeToolHelp, { officeToolLabel } from "./officeToolHelp";
import ToolHint, { useToolHint } from "./ToolHint";
import ToolIconButton from "./ToolIconButton";
import ToolToolbar from "./ToolToolbar";

// Search, paging and zoom live in the command palette; slide management lives in the thumbnails.
const navigationActions = new Set([
	"find",
	"previous",
	"next",
	"zoom-in",
	"zoom-out",
	"fit-width",
	"add-slide",
	"duplicate-slide",
	"move-slide",
	"select-slide",
]);

const objectActions = new Set([
	"duplicate-object",
	"delete-object",
	"object-order",
	"object-geometry",
	"object-layout",
	"fill-color",
]);

export default function DocumentToolbar() {
	const host = useHost();
	const slides = /\.(pptx|ppsx|potx)$/i.test(host.input.name);
	const { hint, showHint } = useToolHint();
	const snapshot = useSyncExternalStore(host.subscribeActions, host.getToolbar);
	const items = snapshot.filter(
		(item) =>
			!navigationActions.has(item.id) &&
			(item.id !== "go-to" || item.icon === "cell") &&
			(!objectActions.has(item.id) ||
				(!item.disabled && item.label !== "Delete slide")) &&
			(!slides || item.group !== "format" || !item.disabled),
	);
	if (slides) {
		const groupOrder = { document: 0, insert: 1, format: 2 };
		items.sort(
			(first, second) =>
				groupOrder[first.group ?? "document"] -
				groupOrder[second.group ?? "document"],
		);
	}
	const [focused, setFocused] = useState("");
	const element = useRef<HTMLDivElement>(null);
	const focusedButton = useRef<HTMLElement | null>(null);
	const tabStop =
		items.find((item) => item.id === focused && !item.disabled)?.id ??
		items.find((item) => !item.disabled)?.id;

	useLayoutEffect(() => {
		if (!tabStop) return;
		if (
			focusedButton.current &&
			!focusedButton.current.isConnected &&
			!host.root.activeElement &&
			host.isActive()
		)
			element.current
				?.querySelector<HTMLButtonElement>('button[tabindex="0"]')
				?.focus();
	}, [tabStop, host]);

	if (!items.length) return null;
	const primary = items.filter((item) => !item.placement);
	const trailing = items.filter((item) => item.placement === "trailing");

	return (
		<div className="document-toolbar">
			<ToolToolbar
				ref={element}
				label="Document tools"
				endActions={trailing.length ? trailing.map(renderTool) : undefined}
				onMouseDown={(event) => {
					// Formatting actions must keep the document selection and mobile keyboard.
					if (event.button === 0) event.preventDefault();
				}}
				onFocusCapture={(event) => {
					const button = event.target as HTMLElement;
					focusedButton.current = button;
					setFocused(
						button.closest<HTMLElement>("[data-action]")?.dataset.action ?? "",
					);
					button.scrollIntoView({ block: "nearest", inline: "nearest" });
				}}
				onBlurCapture={() => {
					focusedButton.current = null;
				}}
			>
				{primary.map(renderTool)}
			</ToolToolbar>
			<ToolHint message={hint} />
		</div>
	);

	function renderTool(
		item: ToolbarEntry,
		index: number,
		group: ToolbarEntry[],
	) {
		return (
			<span
				key={item.id}
				data-action={item.id}
				data-group-start={
					!item.placement && index > 0 && item.group !== group[index - 1].group
						? "true"
						: undefined
				}
			>
				<ToolIconButton
					icon={<FormattingIcon name={item.icon} action={item.id} size={18} />}
					label={officeToolLabel(item)}
					title={officeToolHelp(item)}
					value={item.value}
					hasPopup={item.value !== undefined ? "dialog" : undefined}
					pressed={item.pressed}
					expanded={item.expanded}
					tone={item.tone}
					disabled={item.disabled}
					tabIndex={item.id === tabStop ? 0 : -1}
					onClick={() => {
						showHint(officeToolHelp(item));
						void host.executeAction(item.id);
					}}
				/>
			</span>
		);
	}
}
