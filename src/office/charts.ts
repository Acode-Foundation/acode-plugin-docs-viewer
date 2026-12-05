import type JSZip from "jszip";
import type { EChartsCoreOption } from "echarts/core";
import { SSF } from "xlsx";
import {
	children,
	descendants,
	first,
	relationships,
	slideParts,
	value,
	xmlPart,
	NS,
} from "./ooxml";

export interface ChartSeries {
	name: string;
	type: "bar" | "line" | "pie" | "scatter";
	area?: boolean;
	stack?: string;
	horizontal?: boolean;
	hole?: number;
	color?: string;
	colors?: (string | undefined)[];
	categories: string[];
	values: (number | null | [number, number])[];
	labels: {
		value: boolean;
		category: boolean;
		percent: boolean;
		position?: string;
		format?: string;
	};
}
export interface ChartModel {
	series: ChartSeries[];
	title?: string;
	legend?: "top" | "bottom" | "left" | "right";
	axis: {
		min?: number;
		max?: number;
		format?: string;
		title?: string;
		reverse?: boolean;
	};
	xAxis: ChartModel["axis"];
	error?: string;
}
const chartKinds = new Set([
	"barChart",
	"lineChart",
	"areaChart",
	"pieChart",
	"doughnutChart",
	"scatterChart",
]);
const colors = [
	"#4472c4",
	"#ed7d31",
	"#a5a5a5",
	"#ffc000",
	"#5b9bd5",
	"#70ad47",
];
const numeric = (input?: string | null) =>
	input != null && Number.isFinite(+input) ? +input : undefined;
function cached(node: Element | undefined) {
	const cache =
		first(node, "numCache") ||
		first(node, "strCache") ||
		first(node, "numLit") ||
		first(node, "strLit");
	const points = descendants(
		cache || node || new DOMParser().parseFromString("<empty/>", "text/xml"),
		"pt",
	);
	const count = Math.max(
		0,
		...points.map((pt) => +(pt.getAttribute("idx") || 0) + 1),
	);
	if (count > 10000) throw Error("This chart contains too many data points.");
	const result = Array<string>(count).fill("");
	for (const pt of points)
		result[+(pt.getAttribute("idx") || 0)] = first(pt, "v")?.textContent || "";
	return result;
}
function color(node: Element | undefined, theme: Record<string, string>) {
	const solid = first(node, "solidFill");
	const rgb = value(first(solid, "srgbClr")) || value(first(solid, "sysClr"));
	if (/^[\da-f]{6}$/i.test(rgb)) return "#" + rgb;
	return theme[value(first(solid, "schemeClr"))];
}
function axis(node: Element | undefined): ChartModel["axis"] {
	return {
		min: numeric(first(node, "min")?.getAttribute("val")),
		max: numeric(first(node, "max")?.getAttribute("val")),
		format: first(node, "numFmt")?.getAttribute("formatCode") || undefined,
		title: descendants(
			first(node, "title") ||
				new DOMParser().parseFromString("<empty/>", "text/xml"),
			"t",
		)
			.map((t) => t.textContent)
			.join(""),
		reverse: value(first(node, "orientation")) === "maxMin",
	};
}
export function readChart(
	xml: Document,
	theme: Record<string, string> = {},
): ChartModel {
	const plot = first(xml, "plotArea");
	const groups = children(plot).filter((node) => /Chart$/.test(node.localName));
	const axes = children(plot).filter((node) => /Ax$/.test(node.localName));
	const axisIds = children(groups[0], "axId").map((node) => value(node));
	const orderedAxes = axisIds.map((id) =>
		axes.find((node) => value(children(node, "axId")[0]) === id),
	);
	const scatter = groups[0]?.localName === "scatterChart";
	const model: ChartModel = {
		series: [],
		axis: axis(scatter ? orderedAxes[1] : first(plot, "valAx")),
		xAxis: axis(scatter ? orderedAxes[0] : first(plot, "catAx")),
	};
	if (axes.length > 2)
		model.error = "Charts with secondary axes are not supported yet.";
	const chart = first(xml, "chart");
	model.title = descendants(
		children(chart, "title")[0] || xml.createElement("empty"),
		"t",
	)
		.map((t) => t.textContent)
		.join("");
	if (first(chart, "legend"))
		model.legend =
			({ t: "top", b: "bottom", l: "left", r: "right", tr: "right" } as const)[
				value(first(chart, "legendPos")) as "t"
			] || "bottom";
	for (const group of groups) {
		if (!chartKinds.has(group.localName)) {
			model.error = "This chart type is not supported yet.";
			continue;
		}
		if (first(group, "externalData")) {
			model.error = "Linked chart data is unavailable offline.";
			continue;
		}
		const kind = group.localName;
		const grouping = value(first(group, "grouping"));
		if (grouping === "percentStacked") {
			model.error = "Percentage-stacked charts are not supported yet.";
			continue;
		}
		for (const ser of children(group, "ser")) {
			const cat = cached(first(ser, "cat"));
			const values = cached(
				first(ser, kind === "scatterChart" ? "yVal" : "val"),
			).map((v) => (v === "" ? null : (numeric(v) ?? null)));
			const xs = cached(first(ser, "xVal")).map((v) => numeric(v));
			if (!values.length) {
				model.error = "This chart has no cached data to display offline.";
				continue;
			}
			const labels = children(ser, "dLbls")[0] || children(group, "dLbls")[0];
			model.series.push({
				name:
					cached(first(ser, "tx"))[0] ||
					first(first(ser, "tx"), "v")?.textContent ||
					`Series ${model.series.length + 1}`,
				type:
					kind === "barChart"
						? "bar"
						: kind === "pieChart" || kind === "doughnutChart"
							? "pie"
							: kind === "scatterChart"
								? "scatter"
								: "line",
				area: kind === "areaChart",
				stack: grouping === "stacked" ? kind : undefined,
				horizontal: value(first(group, "barDir")) === "bar",
				hole:
					kind === "doughnutChart"
						? Number(value(first(group, "holeSize"), "50"))
						: 0,
				categories: cat.length
					? cat
					: values.map((_, index) => String(index + 1)),
				values:
					kind === "scatterChart"
						? values.map((y, index) =>
								y == null || xs[index] == null ? null : [xs[index]!, y],
							)
						: values,
				color: color(children(ser, "spPr")[0], theme),
				colors: values.map((_, index) =>
					color(
						children(ser, "dPt").find(
							(pt) => +value(first(pt, "idx")) === index,
						),
						theme,
					),
				),
				labels: {
					value: value(first(labels, "showVal")) === "1",
					category: value(first(labels, "showCatName")) === "1",
					percent: value(first(labels, "showPercent")) === "1",
					position: value(first(labels, "dLblPos")),
					format:
						first(labels, "numFmt")?.getAttribute("formatCode") ||
						first(first(ser, "val"), "formatCode")?.textContent ||
						undefined,
				},
			});
		}
	}
	return model;
}
function numberText(value: unknown, format?: string) {
	if (typeof value !== "number") return String(value ?? "");
	try {
		return format ? SSF.format(format, value) : String(value);
	} catch {
		return String(value);
	}
}
/** The same SVG chart options are used for the slide canvas, thumbnails and player. */
export function chartOptions(model: ChartModel): EChartsCoreOption {
	const horizontal = model.series[0]?.horizontal;
	const pie = model.series.every((ser) => ser.type === "pie");
	const scatter = model.series.every((ser) => ser.type === "scatter");
	const valueAxis = (axis: ChartModel["axis"]) => ({
		type: "value",
		min: axis.min,
		max: axis.max,
		name: axis.title,
		inverse: axis.reverse,
		axisLabel: { formatter: (v: number) => numberText(v, axis.format) },
	});
	const categoryAxis = {
		type: "category",
		data: model.series[0]?.categories,
		name: model.xAxis.title,
		inverse: model.xAxis.reverse,
	};
	return {
		animation: false,
		color: colors,
		textStyle: { fontFamily: "Arial, sans-serif", fontSize: 12 },
		title: model.title
			? { text: model.title, left: "center", textStyle: { fontSize: 16 } }
			: undefined,
		legend: model.legend
			? {
					[model.legend]: 0,
					orient: ["left", "right"].includes(model.legend)
						? "vertical"
						: "horizontal",
				}
			: undefined,
		grid: {
			left: model.legend === "left" ? 95 : 12,
			right: model.legend === "right" ? 95 : 14,
			top: model.title || model.legend === "top" ? 38 : 16,
			bottom: model.legend === "bottom" ? 38 : 12,
			containLabel: true,
		},
		xAxis: pie
			? undefined
			: horizontal
				? valueAxis(model.axis)
				: scatter
					? valueAxis(model.xAxis)
					: categoryAxis,
		yAxis: pie ? undefined : horizontal ? categoryAxis : valueAxis(model.axis),
		series: model.series.map((ser) => ({
			type: ser.type,
			name: ser.name,
			stack: ser.stack,
			areaStyle: ser.area ? {} : undefined,
			radius: ser.type === "pie" ? [`${ser.hole || 0}%`, "70%"] : undefined,
			itemStyle: { color: ser.color },
			silent: true,
			data: ser.values.map((val, index) => ({
				name: ser.categories[index],
				value: val,
				itemStyle: ser.colors?.[index]
					? { color: ser.colors[index] }
					: undefined,
			})),
			label: {
				show: ser.labels.value || ser.labels.category || ser.labels.percent,
				position:
					ser.labels.position === "ctr"
						? "inside"
						: ser.labels.position === "inEnd"
							? "insideTop"
							: ser.type === "pie"
								? "outside"
								: "top",
				formatter: (p: { value: unknown; name: string; percent?: number }) =>
					[
						ser.labels.category && p.name,
						ser.labels.value &&
							numberText(
								Array.isArray(p.value) ? p.value[1] : p.value,
								ser.labels.format,
							),
						ser.labels.percent && p.percent != null && `${p.percent}%`,
					]
						.filter((v) => v !== false && v != null)
						.join("\n"),
			},
		})),
	};
}
export async function readSlideCharts(zip: JSZip): Promise<ChartModel[][]> {
	const themes = new Map<string, Record<string, string>>();
	async function slideTheme(part: string) {
		// A deck can reference several masters, each with its own theme.
		for (const kind of ["slideLayout", "slideMaster", "theme"]) {
			const rel = [...(await relationships(zip, part)).values()].find(
				(rel) => !rel.external && rel.type.endsWith("/" + kind),
			);
			if (!rel) return {};
			part = rel.path;
		}
		if (!themes.has(part)) {
			const xml = await xmlPart(zip, part);
			themes.set(
				part,
				Object.fromEntries(
					children(first(xml, "clrScheme")).map((node) => [
						node.localName,
						"#" +
							(value(first(node, "srgbClr")) ||
								first(node, "sysClr")?.getAttribute("lastClr") ||
								"000000"),
					]),
				),
			);
		}
		return themes.get(part)!;
	}
	const result: ChartModel[][] = [];
	for (const part of await slideParts(zip)) {
		const theme = await slideTheme(part);
		const xml = await xmlPart(zip, part);
		const rels = await relationships(zip, part);
		const charts: ChartModel[] = [];
		for (const ref of descendants(xml!, "chart")) {
			const rel = rels.get(ref.getAttributeNS(NS.r, "id") || "");
			const source =
				rel && !rel.external ? await xmlPart(zip, rel.path) : undefined;
			charts.push(
				source
					? readChart(source, theme)
					: {
							series: [],
							axis: {},
							xAxis: {},
							error: "Chart data is unavailable offline.",
						},
			);
		}
		result.push(charts);
	}
	return result;
}
