import fitPdfText, {
	PDF_TEXT_LINE_HEIGHT,
	scalePdfTextBox,
	wrapPdfText,
} from "../pdfTextLayout";

const measureText = (text: string) => Array.from(text).length * 10;

test.each([12, 18, 24])(
	"fits a short text controller at the %i point preset",
	(fontSize) => {
		const layout = fitPdfText({
			fontSize,
			pageHeight: 800,
			pageWidth: 600,
			position: { x: 0.2, y: 0.3 },
			text: "Hi",
			measureText,
		});

		expect(layout.lines).toEqual(["Hi"]);
		expect(layout.box.x).toBe(0.2);
		expect(layout.box.y).toBe(0.3);
		expect(layout.box.width).toBeCloseTo(21 / 600);
		expect(layout.box.height).toBeCloseTo(
			(fontSize * PDF_TEXT_LINE_HEIGHT) / 800,
		);
	},
);

test("wraps long text and keeps the fitted controller inside the page", () => {
	const layout = fitPdfText({
		fontSize: 20,
		maxWidth: 0.1,
		pageHeight: 200,
		pageWidth: 600,
		position: { x: 0.95, y: 0.95 },
		text: "one two three",
		measureText,
	});

	expect(layout.lines).toEqual(["one", "two", "three"]);
	expect(layout.box.x + layout.box.width).toBeLessThanOrEqual(0.99);
	expect(layout.box.y + layout.box.height).toBeLessThanOrEqual(0.99);
	expect(layout.box.height).toBeCloseTo(75 / 200);
});

test("breaks a long Unicode token without losing characters", () => {
	expect(wrapPdfText("PDF✨工具", 20, measureText)).toEqual([
		"PD",
		"F✨",
		"工具",
	]);
});

test("scales font size and controller with one bounded factor", () => {
	const scaled = scalePdfTextBox(
		{ x: 0.1, y: 0.2, width: 0.3, height: 0.1 },
		18,
		27,
	);

	expect(scaled.factor).toBe(1.5);
	expect(scaled.fontSize).toBe(27);
	expect(scaled.box.width).toBeCloseTo(0.45);
	expect(scaled.box.height).toBeCloseTo(0.15);
});

test("clamps proportional scaling to font and page boundaries", () => {
	const minimum = scalePdfTextBox(
		{ x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
		18,
		1,
	);
	const boundary = scalePdfTextBox(
		{ x: 0.7, y: 0.8, width: 0.2, height: 0.1 },
		18,
		144,
	);

	expect(minimum.fontSize).toBe(6);
	expect(boundary.factor).toBeCloseTo(1.5);
	expect(boundary.box.x + boundary.box.width).toBeCloseTo(1);
});
