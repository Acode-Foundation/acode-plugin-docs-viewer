import type { ColorResetOptions, WorkspaceHost } from "../../host/types";

export default function pickOfficeColor(
	host: WorkspaceHost,
	value: string,
	options: ColorResetOptions,
) {
	return (
		host.dialogs.colorWithReset?.(value, options) ?? host.dialogs.color(value)
	);
}
