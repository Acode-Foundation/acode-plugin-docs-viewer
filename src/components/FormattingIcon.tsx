import Icon, { type IconName } from "./Icon";

const actionIcons: Partial<Record<string, IconName>> = {
	underline: "underline",
	strikethrough: "strikethrough",
	"font-family": "font-family",
	"text-highlight": "highlight",
	"align-left": "align-left",
	"align-center": "align-center",
	"align-right": "align-right",
	"align-justify": "align-justify",
};

export default function FormattingIcon({
	name,
	size,
	action,
}: {
	name: IconName;
	size: number;
	action?: string;
}) {
	return <Icon name={(action && actionIcons[action]) || name} size={size} />;
}
