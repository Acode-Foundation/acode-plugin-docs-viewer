import type { WorkspaceHost } from "../../host/types";
import {
	type ExtraFormattingAction,
	extraFormattingTools,
	fontFamilies,
} from "./formattingTools";

export default function wordFormattingActions(
	host: WorkspaceHost,
	execute: (id: ExtraFormattingAction, value?: unknown) => Promise<unknown>,
	dialog: (
		id: ExtraFormattingAction,
		getValue: (
			selection: unknown,
			isCurrent: () => boolean,
		) => Promise<unknown>,
	) => Promise<void>,
) {
	return Object.fromEntries(
		(Object.keys(extraFormattingTools) as ExtraFormattingAction[]).map((id) => [
			id,
			() => {
				if (id === "font-family")
					return dialog(id, (selection) =>
						host.dialogs.select(
							"Font family",
							fontFamilies.map((value) => ({ value, text: value })),
							(selection as { fontFamily?: string })?.fontFamily,
						),
					);
				if (id === "text-highlight")
					return dialog(id, (selection) =>
						host.dialogs.color(
							(selection as { highlight?: string })?.highlight || "#fde047",
						),
					);
				return execute(id);
			},
		]),
	);
}
