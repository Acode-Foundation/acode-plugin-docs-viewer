import { lazy, memo, Suspense, type CSSProperties } from "react";
import type { Element, Fill, Slide } from "pptxtojson";
import { safeHtml } from "./sanitize";
import { slideTextUnits } from "./slideText";
import type { ChartModel } from "./charts";
export type SlideElementData = Element & { chartModel?: ChartModel };
// ECharts is large; load it only when a slide actually contains a chart.
const SlideChart = lazy(() => import("./SlideChart"));
export const SlideScene = memo(function SlideScene({
	slide,
	width,
	height,
	scale = 1,
}: {
	slide: Slide;
	width: number;
	height: number;
	scale?: number;
}) {
	return (
		<div
			className="slide-canvas"
			style={{
				width,
				height,
				transform: `scale(${scale})`,
				...fillStyle(slide.fill),
			}}
		>
			{[...slide.layoutElements, ...slide.elements]
				.sort((a, b) => a.order - b.order)
				.map((element, i) => (
					<SlideElement key={i} element={element} />
				))}
		</div>
	);
});
export function SlideElement({ element }: { element: SlideElementData }) {
	const style: CSSProperties = {
		position: "absolute",
		left: element.left,
		top: element.top,
		width: element.width,
		height: element.height,
		transform:
			"rotate" in element ? `rotate(${element.rotate || 0}deg)` : undefined,
		overflow: "hidden",
	};
	if (element.type === "group" || element.type === "diagram")
		return (
			<div style={style}>
				{element.elements.map((child, i) => (
					<SlideElement key={i} element={child} />
				))}
			</div>
		);
	if (element.type === "chart" && element.chartModel)
		return (
			<div style={style}>
				<Suspense
					fallback={
						<div style={{ width: element.width, height: element.height }} />
					}
				>
					<SlideChart
						model={element.chartModel}
						width={element.width}
						height={element.height}
					/>
				</Suspense>
			</div>
		);
	if (element.type === "image")
		return validImage(element.base64) ? (
			<img
				alt="Slide image"
				src={element.base64}
				style={{ ...style, objectFit: "fill" }}
			/>
		) : null;
	if (element.type === "shape" || element.type === "text")
		return (
			<div
				style={{
					...style,
					...fillStyle(element.fill),
					border: element.borderWidth
						? `${element.borderWidth}px ${element.borderType} ${safeColor(element.borderColor)}`
						: undefined,
					borderRadius:
						element.type === "shape" && element.shapType === "ellipse"
							? "50%"
							: element.type === "shape" && element.shapType === "roundRect"
								? Math.min(element.width, element.height) / 6
								: undefined,
					display: "flex",
					flexDirection: "column",
					justifyContent:
						element.vAlign === "mid"
							? "center"
							: element.vAlign === "bottom"
								? "flex-end"
								: "flex-start",
				}}
			>
				<div
					dangerouslySetInnerHTML={{
						__html: slideTextUnits(element.content, "pt", "px"),
					}}
				/>
			</div>
		);
	if (element.type === "table")
		return (
			<table
				style={{ ...style, borderCollapse: "collapse", tableLayout: "fixed" }}
			>
				<tbody>
					{element.data.map((row, i) => (
						<tr key={i}>
							{row.map((cell, j) => (
								<td
									key={j}
									rowSpan={cell.rowSpan || 1}
									colSpan={cell.colSpan || 1}
									style={{
										background: safeColor(cell.fillColor),
										color: safeColor(cell.fontColor),
										fontWeight: cell.fontBold ? "bold" : undefined,
										border: "1px solid #999",
									}}
									dangerouslySetInnerHTML={{ __html: safeHtml(cell.text) }}
								/>
							))}
						</tr>
					))}
				</tbody>
			</table>
		);
	if (element.type === "math" && validImage(element.picBase64))
		return (
			<img
				src={element.picBase64}
				alt={element.text || "Equation"}
				style={style}
			/>
		);
	return (
		<div
			style={{
				...style,
				border: "1px dashed #8a8a8a",
				color: "#666",
				background: "#fafafa",
				display: "grid",
				placeItems: "center",
				fontSize: 12,
			}}
		>
			{element.type === "math"
				? element.text || element.latex
				: `${element.type} · retained in file`}
		</div>
	);
}
function validImage(value: string) {
	return /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(value || "");
}
function safeColor(value?: string) {
	return value && /^(#[0-9a-f]{3,8}|rgba?\([\d\s,%.]+\))$/i.test(value)
		? value
		: undefined;
}
export function fillStyle(fill: Fill | undefined): CSSProperties {
	if (!fill) return {};
	if (fill.type === "color") return { backgroundColor: safeColor(fill.value) };
	if (fill.type === "image" && validImage(fill.value.base64))
		return {
			backgroundImage: `url("${fill.value.base64}")`,
			backgroundSize: "100% 100%",
		};
	if (fill.type === "gradient")
		return {
			backgroundImage: `linear-gradient(${Number(fill.value.rot) || 0}deg,${fill.value.colors.map((stop) => safeColor(stop.color) || "transparent").join(",")})`,
		};
	return {};
}
