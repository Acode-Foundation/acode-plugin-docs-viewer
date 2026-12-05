import { useEffect, useRef } from "react";
import { useHost } from "host/WorkspaceContext";
import { useActions } from "host/actions";
import { toolbar } from "host/toolbar";
import type { OfficeTextModel, RunEdit } from "./textModel";
export default function TextEditor({
	model,
	edits,
	onEdit,
	disabled,
	selected,
	onSelect,
}: {
	model: OfficeTextModel;
	edits: Record<string, RunEdit>;
	onEdit(id: string, edit: RunEdit): void;
	disabled: boolean;
	selected: string;
	onSelect(id: string): void;
}) {
	const host = useHost();
	const index = Math.max(
		0,
		model.runs.findIndex((run) => run.id === selected),
	);
	const page = Math.floor(index / 50);
	const visible = model.runs.slice(page * 50, (page + 1) * 50);
	const run = model.runs[index];
	const value = run && (edits[run.id] || run);
	const live = useRef({ value, selected, disabled });
	live.current = { value, selected, disabled };
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const valid = () =>
		alive.current &&
		host.isActive() &&
		!live.current.disabled &&
		live.current.selected === selected &&
		live.current.value === value;
	useEffect(() => {
		host.root
			.querySelector<HTMLElement>(`[data-run="${CSS.escape(selected)}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [selected, host]);
	async function selectRun() {
		const id = await host.dialogs.select(
			"Document text",
			model.runs.map((run) => ({
				value: run.id,
				text: run.section,
				subText: (edits[run.id]?.text ?? run.text).slice(0, 120),
			})),
			selected,
		);
		if (id) onSelect(id);
	}
	useActions(
		{
			"go-to": selectRun,
			previous: () => onSelect(model.runs[Math.max(0, index - 50)]?.id || ""),
			next: () =>
				onSelect(
					model.runs[Math.min(model.runs.length - 1, index + 50)]?.id || "",
				),
			"replace-text": async () => {
				if (!value || disabled) return;
				const text = await host.dialogs.prompt(
					"Edit text",
					value.text,
					"textarea",
				);
				if (text !== null && valid()) onEdit(run.id, { ...value, text });
			},
			format: async () => {
				if (!value || disabled) return;
				const fields = await host.dialogs.fields(
					"Text formatting",
					[
						{ id: "bold", name: "Bold", type: "checkbox", value: value.bold },
						{
							id: "italic",
							name: "Italic",
							type: "checkbox",
							value: value.italic,
						},
						{
							id: "size",
							name: "Font size",
							type: "number",
							value: value.fontSize,
						},
					],
					{ changedOnly: true },
				);
				if (!fields || !valid()) return;
				const size = String(fields.size || "");
				if (
					size &&
					(!Number.isFinite(Number(size)) ||
						Number(size) < 1 ||
						Number(size) > 400)
				)
					throw Error("Choose a font size between 1 and 400 pt.");
				onEdit(run.id, {
					...value,
					bold: "bold" in fields ? !!fields.bold : value.bold,
					italic: "italic" in fields ? !!fields.italic : value.italic,
					fontSize: "size" in fields ? size : value.fontSize,
				});
			},
			"text-color": async () => {
				if (value && !disabled) {
					const color = await host.dialogs.color(value.color);
					if (color && valid()) onEdit(run.id, { ...value, color });
				}
			},
			...(model.kind === "word"
				? {
						comment: async () => {
							if (!value || disabled || run.part !== "word/document.xml")
								return;
							const comment = await host.dialogs.prompt(
								`${value.comment ? "Edit" : "Add"} comment · ${run.section} text ${run.index + 1}`,
								value.comment || "",
								"textarea",
							);
							if (comment !== null && valid())
								onEdit(run.id, { ...value, comment });
						},
					}
				: {}),
		},
		toolbar({
			format: { disabled: disabled || !value },
			"text-color": { disabled: disabled || !value },
			...(model.kind === "word"
				? {
						comment: {
							label: value?.comment ? "Edit comment" : "Add comment",
							disabled: disabled || !value || run.part !== "word/document.xml",
						},
					}
				: {}),
			"go-to": { label: "Text segment", disabled: !model.runs.length },
			previous: { disabled: page === 0 },
			next: { disabled: (page + 1) * 50 >= model.runs.length },
		}),
	);
	return (
		<div className="text-editor">
			<div className="text-blocks">
				{visible.map((run) => {
					const value = edits[run.id] || run;
					return (
						<section key={run.id} className="text-block" data-run={run.id}>
							<small>{run.section}</small>
							<textarea
								aria-label={`${run.section} text ${run.index + 1}`}
								readOnly={disabled}
								rows={Math.min(
									8,
									Math.max(2, Math.ceil(value.text.length / 70)),
								)}
								value={value.text}
								onFocus={() => onSelect(run.id)}
								onChange={(event) =>
									onEdit(run.id, { ...value, text: event.target.value })
								}
							/>
						</section>
					);
				})}
			</div>
		</div>
	);
}
