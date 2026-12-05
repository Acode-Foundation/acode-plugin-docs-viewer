/** The pinned exporter prefers imported drawing XML over live image geometry.
 * Synchronize only edited geometry; retain the original media and extension data. */
type DrawingNode = {
	name: string;
	attributes?: Record<string, unknown>;
	elements?: DrawingNode[];
	type?: string;
	text?: string;
};
type ImageAttrs = Record<string, any>;
const emu = (pixels: number) => String(Math.round(pixels * 9525));
const position = (axis: "H" | "V", attrs: ImageAttrs): DrawingNode => {
	const horizontal = axis === "H",
		anchor = attrs.anchorData || {};
	const offset = attrs.marginOffset?.[horizontal ? "horizontal" : "top"];
	const align = anchor[horizontal ? "alignH" : "alignV"];
	return {
		name: `wp:position${axis}`,
		attributes: {
			relativeFrom:
				anchor[horizontal ? "hRelativeFrom" : "vRelativeFrom"] ||
				(horizontal ? "column" : "paragraph"),
		},
		elements: [
			{
				name: align && offset == null ? "wp:align" : "wp:posOffset",
				elements: [
					{
						type: "text",
						name: "",
						text: align && offset == null ? align : emu(offset || 0),
					},
				],
			},
		],
	};
};
export function syncImageDrawing(
	current: ImageAttrs,
	changes: ImageAttrs,
): ImageAttrs {
	const attrs = { ...current, ...changes },
		inline = attrs.wrap?.type === "Inline" || !attrs.isAnchor;
	const originals: Array<{ index: number; xml: DrawingNode }> =
		current.originalDrawingChildren || [];
	const nodes = new Map(originals.map((entry) => [entry.xml.name, entry.xml]));
	const wrapChanged = "wrap" in changes;
	if (inline || wrapChanged) {
		for (const name of nodes.keys())
			if (name.startsWith("wp:wrap")) nodes.delete(name);
	}
	if (inline) {
		for (const name of ["wp:simplePos", "wp:positionH", "wp:positionV"])
			nodes.delete(name);
	} else {
		if (changes.anchorData || changes.marginOffset || wrapChanged) {
			nodes.set("wp:simplePos", {
				name: "wp:simplePos",
				attributes: { x: "0", y: "0" },
			});
			for (const axis of ["H", "V"] as const)
				nodes.set(`wp:position${axis}`, position(axis, attrs));
		}
		if (wrapChanged) {
			const wrap = attrs.wrap.type;
			nodes.set(`wp:wrap${wrap}`, {
				name: `wp:wrap${wrap}`,
				...(wrap === "Square" ? { attributes: { wrapText: "bothSides" } } : {}),
			});
		}
	}
	if (changes.size) {
		const resize = (node: DrawingNode): DrawingNode => ({
			...node,
			...(node.elements
				? {
						elements: node.elements.map((child) =>
							node.name === "a:xfrm" && child.name === "a:ext"
								? {
										...child,
										attributes: {
											...child.attributes,
											cx: emu(attrs.size.width),
											cy: emu(attrs.size.height),
										},
									}
								: resize(child),
						),
					}
				: {}),
		});
		for (const [name, node] of nodes)
			if (name.endsWith(":graphic")) nodes.set(name, resize(node));
	}
	const originalAttributes = { ...current.originalAttributes };
	if (!inline)
		Object.assign(originalAttributes, {
			simplePos: "0",
			behindDoc: attrs.anchorData?.behindDoc ? "1" : "0",
			locked: originalAttributes.locked ?? "0",
			layoutInCell: originalAttributes.layoutInCell ?? "1",
			allowOverlap: originalAttributes.allowOverlap ?? "1",
		});
	else
		for (const name of [
			"simplePos",
			"behindDoc",
			"locked",
			"layoutInCell",
			"allowOverlap",
			"relativeHeight",
		])
			delete originalAttributes[name];
	// Use schema order for anchor geometry, preserving the order of remaining children.
	const leading = inline
		? []
		: ["wp:simplePos", "wp:positionH", "wp:positionV"];
	const wrapping = [...nodes.keys()].filter((name) =>
		name.startsWith("wp:wrap"),
	);
	const trailing = [
		...new Set([...(current.drawingChildOrder || []), ...nodes.keys()]),
	].filter(
		(name) =>
			!leading.includes(name) &&
			!name.startsWith("wp:wrap") &&
			![
				"wp:simplePos",
				"wp:positionH",
				"wp:positionV",
				"wp:extent",
				"wp:effectExtent",
			].includes(name),
	);
	const order = [
		...leading,
		"wp:extent",
		"wp:effectExtent",
		...wrapping,
		...trailing,
	];
	return {
		originalAttributes,
		drawingChildOrder: order,
		originalDrawingChildren: order.flatMap((name, index) =>
			nodes.has(name) ? [{ index, xml: nodes.get(name)! }] : [],
		),
	};
}
