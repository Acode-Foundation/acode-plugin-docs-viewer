import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { BarChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import {
	GridComponent,
	LegendComponent,
	TitleComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { chartOptions, type ChartModel } from "./charts";
use([
	BarChart,
	LineChart,
	PieChart,
	ScatterChart,
	GridComponent,
	LegendComponent,
	TitleComponent,
	SVGRenderer,
]);
export default function SlideChart({
	model,
	width,
	height,
}: {
	model: ChartModel;
	width: number;
	height: number;
}) {
	const container = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!container.current || model.error) return;
		const chart = init(container.current, undefined, {
			renderer: "svg",
			width,
			height,
		});
		chart.setOption(chartOptions(model));
		return () => chart.dispose();
	}, [model, width, height]);
	return (
		<div
			ref={container}
			role="img"
			aria-label={model.title || "Slide chart"}
			style={{ width, height }}
		>
			{model.error && <span className="slide-unsupported">{model.error}</span>}
		</div>
	);
}
