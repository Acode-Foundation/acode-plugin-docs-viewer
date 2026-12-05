import {
	toPdfBox,
	toRotatedBox,
	toRotatedPoint,
	toUnrotatedBox,
	toUnrotatedPoint,
} from "../pdfCoordinates";

test.each([0, 90, 180, 270] as const)(
	"round-trips normalized points and boxes at %i degrees",
	(rotation) => {
		const point = { x: 0.2, y: 0.35 };
		const roundTripPoint = toUnrotatedPoint(
			toRotatedPoint(point, rotation),
			rotation,
		);
		expect(roundTripPoint.x).toBeCloseTo(point.x);
		expect(roundTripPoint.y).toBeCloseTo(point.y);
		const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.15 };
		const roundTrip = toUnrotatedBox(toRotatedBox(box, rotation), rotation);
		expect(roundTrip.x).toBeCloseTo(box.x);
		expect(roundTrip.y).toBeCloseTo(box.y);
		expect(roundTrip.width).toBeCloseTo(box.width);
		expect(roundTrip.height).toBeCloseTo(box.height);
	},
);

test("converts top-left normalized boxes to PDF bottom-left coordinates", () => {
	expect(
		toPdfBox({ x: 0.1, y: 0.2, width: 0.3, height: 0.25 }, 600, 800),
	).toEqual({
		x: 60,
		y: 440,
		width: 180,
		height: 200,
	});
});
