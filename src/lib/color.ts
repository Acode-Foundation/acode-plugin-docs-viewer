import type { HexColor, HsvColor, RgbColor } from "types/color";

const COLOR_NAMES: Record<string, string> = {
	"#1f2937": "Black",
	"#2563eb": "Blue",
	"#dc2626": "Red",
	"#fde047": "Yellow",
	"#86efac": "Green",
	"#f9a8d4": "Pink",
};

export function normalizeHexColor(value: string): HexColor | undefined {
	const match = value.trim().match(/^#?([\da-f]{3}|[\da-f]{6})$/i);
	if (!match) return undefined;
	const digits = match[1].toLowerCase();
	const expanded =
		digits.length === 3
			? digits
					.split("")
					.map((digit) => `${digit}${digit}`)
					.join("")
			: digits;
	return `#${expanded}`;
}

export function hexToRgb(value: string): RgbColor {
	const color = normalizeHexColor(value);
	if (!color) throw new Error(`Invalid HEX color: ${value}`);
	return {
		red: Number.parseInt(color.slice(1, 3), 16),
		green: Number.parseInt(color.slice(3, 5), 16),
		blue: Number.parseInt(color.slice(5, 7), 16),
	};
}

export function hexToHsv(value: string): HsvColor {
	const { red, green, blue } = hexToRgb(value);
	const channels = [red / 255, green / 255, blue / 255];
	const maximum = Math.max(...channels);
	const minimum = Math.min(...channels);
	const difference = maximum - minimum;
	let hue = 0;
	if (difference && maximum === channels[0])
		hue = 60 * (((channels[1] - channels[2]) / difference) % 6);
	else if (difference && maximum === channels[1])
		hue = 60 * ((channels[2] - channels[0]) / difference + 2);
	else if (difference)
		hue = 60 * ((channels[0] - channels[1]) / difference + 4);
	return {
		hue: hue < 0 ? hue + 360 : hue,
		saturation: maximum ? difference / maximum : 0,
		value: maximum,
	};
}

export function hsvToHex({ hue, saturation, value }: HsvColor): HexColor {
	const chroma = value * saturation;
	const section = (((hue % 360) + 360) % 360) / 60;
	const secondary = chroma * (1 - Math.abs((section % 2) - 1));
	const [red, green, blue] = getHsvChannels(section, chroma, secondary);
	const match = value - chroma;
	return rgbToHex({
		red: Math.round((red + match) * 255),
		green: Math.round((green + match) * 255),
		blue: Math.round((blue + match) * 255),
	});
}

export function getColorName(value: string) {
	const color = normalizeHexColor(value);
	return color ? (COLOR_NAMES[color] ?? "Custom") : "Invalid";
}

export function getContrastingColor(value: string): "#1f2937" | "#ffffff" {
	const { red, green, blue } = hexToRgb(value);
	const luminance =
		0.2126 * linearize(red) +
		0.7152 * linearize(green) +
		0.0722 * linearize(blue);
	return luminance > 0.48 ? "#1f2937" : "#ffffff";
}

function rgbToHex({ red, green, blue }: RgbColor): HexColor {
	const digits = [red, green, blue]
		.map((channel) =>
			clamp(Math.round(channel), 0, 255).toString(16).padStart(2, "0"),
		)
		.join("");
	return `#${digits}`;
}

function getHsvChannels(section: number, chroma: number, secondary: number) {
	if (section < 1) return [chroma, secondary, 0] as const;
	if (section < 2) return [secondary, chroma, 0] as const;
	if (section < 3) return [0, chroma, secondary] as const;
	if (section < 4) return [0, secondary, chroma] as const;
	if (section < 5) return [secondary, 0, chroma] as const;
	return [chroma, 0, secondary] as const;
}

function linearize(channel: number) {
	const value = channel / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function clamp(value: number, minimum: number, maximum: number) {
	return Math.min(Math.max(value, minimum), maximum);
}
