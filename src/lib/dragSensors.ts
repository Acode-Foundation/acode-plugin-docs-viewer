import {
	KeyboardSensor,
	PointerActivationConstraints,
	PointerSensor,
} from "@dnd-kit/dom";

const dragSensors = [
	PointerSensor.configure({
		activationConstraints: (event) =>
			event.pointerType === "touch"
				? [
						new PointerActivationConstraints.Delay({
							value: 250,
							tolerance: 8,
						}),
					]
				: [new PointerActivationConstraints.Distance({ value: 6 })],
	}),
	KeyboardSensor,
];

export default dragSensors;
