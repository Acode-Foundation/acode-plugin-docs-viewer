// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { WorkspaceHost } from "../../src/host/types";
import { parseXml } from "../../src/office/archive";
import readStyle from "../../src/office/sheetEditing/styleXml";
import useSheetFormatting from "../../src/office/sheetEditing/useSheetFormatting";
import createStyleWriter from "../../src/office/sheetEditing/writeStyle";

const hostElement = document.createElement("div");
const color = vi.fn().mockResolvedValue(null);
const host = {
	root: hostElement.attachShadow({ mode: "open" }),
	isActive: () => true,
	dialogs: { color },
} as unknown as WorkspaceHost;

beforeEach(() => {
	color.mockClear();
});

test.each(["FF000000", "FFFFFFFF"])(
	"default RGB %s follows the theme through font edits while explicit colors survive",
	(rgb) => {
		const xml = parseXml(
			`<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><color rgb="${rgb}"/></font><font><color rgb="FF000000"/></font><font><color rgb="FF123456"/></font></fonts><fills><fill/></fills><cellXfs count="3"><xf fontId="0"/><xf fontId="1"/><xf fontId="2"/></cellXfs></styleSheet>`,
		);
		expect(readStyle(xml, 0).color).toBeUndefined();
		expect(readStyle(xml, 1).color).toBe("#000000");
		expect(readStyle(xml, 2).color).toBe("#123456");
		const write = createStyleWriter(xml);
		expect(readStyle(xml, write(0, { bold: true })).color).toBeUndefined();
		expect(readStyle(xml, write(0, { color: "#000000" })).color).toBe(
			"#000000",
		);
		expect(readStyle(xml, write(2, { italic: true })).color).toBe("#123456");
	},
);

test.each(["#e0e0f0", "#15151f"])(
	"default text and the color picker use theme text %s",
	async (themeColor) => {
		hostElement.style.setProperty("--primary-text", themeColor);
		// jsdom does not expose custom properties through getComputedStyle.
		const computed = window.getComputedStyle;
		vi.spyOn(window, "getComputedStyle").mockImplementation(
			(element, pseudo) => {
				const style = computed(element, pseudo);
				if (element !== hostElement) return style;
				return Object.assign(Object.create(style), {
					getPropertyValue: (name: string) =>
						name === "--primary-text"
							? themeColor
							: style.getPropertyValue(name),
				});
			},
		);
		const { result } = renderHook(() =>
			useSheetFormatting({
				host,
				sheetName: "Sheet1",
				row: 0,
				column: 0,
				disabled: false,
				formatting: {},
				beforeAction: () => true,
				onChange: vi.fn(),
			}),
		);
		expect(result.current.css(0, 0).color).toBe("var(--primary-text)");
		await result.current.actions["text-color"]();
		expect(color).toHaveBeenCalledWith(themeColor);
	},
);

test("default text contrasts with a cell fill and explicit text colors take priority", () => {
	const formatting = {
		Sheet1: {
			order: 1,
			rows: {},
			columns: {},
			cells: {
				"0:0": { style: { fill: "#fde047" }, orders: { fill: 1 } },
				"0:1": { style: { fill: "#000000" }, orders: { fill: 1 } },
				"0:2": {
					style: { fill: "#fde047", color: "#123456" },
					orders: { fill: 1, color: 1 },
				},
			},
		},
	};
	const { result } = renderHook(() =>
		useSheetFormatting({
			host,
			sheetName: "Sheet1",
			row: 0,
			column: 0,
			disabled: false,
			formatting,
			beforeAction: () => true,
			onChange: vi.fn(),
		}),
	);
	expect(result.current.css(0, 0).color).toBe("#1f2937");
	expect(result.current.css(0, 1).color).toBe("#ffffff");
	expect(result.current.css(0, 2).color).toBe("#123456");
});
