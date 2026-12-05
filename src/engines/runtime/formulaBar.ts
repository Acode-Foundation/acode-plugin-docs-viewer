/** An inline formula field with an explicit cell destination, independent of toolbar focus. */
export function formulaBar(options: {
	read(): { address: string; text: string; commit(text: string): void };
	canEdit(): boolean;
	dirty(value: boolean): void;
}) {
	const bar = document.createElement("div");
	bar.className = "docs-formula-bar";
	const address = document.createElement("span");
	address.setAttribute("aria-label", "Selected cell");
	const input = document.createElement("input");
	input.type = "text";
	input.setAttribute("aria-label", "Cell value or formula");
	input.autocomplete = "off";
	input.spellcheck = false;
	bar.append(address, input);
	document.getElementById("editor")!.before(bar);
	let target: ReturnType<typeof options.read> | undefined,
		edited = false,
		composing = false;
	const refresh = () => {
		if (target) return;
		const current = options.read();
		address.textContent = current.address;
		input.value = current.text;
		input.disabled = !options.canEdit();
	};
	const commit = () => {
		if (composing)
			throw Error("Finish composing the cell value before saving.");
		if (edited && target && options.canEdit()) target.commit(input.value);
		target = undefined;
		edited = false;
		options.dirty(false);
		refresh();
	};
	input.onfocus = () => {
		target = options.read();
	};
	input.oninput = () => {
		target ||= options.read();
		edited = input.value !== target.text;
		options.dirty(edited);
	};
	input.addEventListener("compositionstart", () => {
		composing = true;
	});
	input.addEventListener("compositionend", () => {
		composing = false;
	});
	input.onblur = () => {
		if (!composing) commit();
	};
	input.onkeydown = (event) => {
		if (composing) return;
		if (event.key === "Enter") {
			event.preventDefault();
			commit();
			input.blur();
		}
		if (event.key === "Escape") {
			event.preventDefault();
			edited = false;
			target = undefined;
			options.dirty(false);
			refresh();
			input.blur();
		}
	};
	refresh();
	return { refresh, commit, dispose: () => bar.remove() };
}
