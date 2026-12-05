import type { RefObject } from "react";
import Icon from "../../components/Icon";

export default function SheetInputBar({
	address,
	visible,
	value,
	disabled,
	error,
	inputRef,
	onChange,
	onCommit,
	onCancel,
	onFocus,
}: {
	address: string;
	visible: boolean;
	value: string;
	disabled: boolean;
	error: string;
	inputRef: RefObject<HTMLInputElement | null>;
	onChange: (value: string) => void;
	onCommit: () => void;
	onCancel: () => void;
	onFocus: () => void;
}) {
	if (!visible || disabled) return null;
	return (
		<div className="sheet-input-dock">
			{error ? (
				<p role="alert" className="sheet-input-dock__error">
					{error}
				</p>
			) : null}
			<div className="sheet-input-bar">
				<span className="sheet-input-bar__address">{address}</span>
				<input
					ref={inputRef}
					type="text"
					aria-label={`Value or formula · ${address}`}
					aria-invalid={Boolean(error)}
					disabled={disabled}
					value={value}
					placeholder={disabled ? "Select a cell to edit" : "Value or formula"}
					autoCapitalize="off"
					autoComplete="off"
					autoCorrect="off"
					spellCheck={false}
					enterKeyHint="done"
					onFocus={onFocus}
					onChange={(event) => onChange(event.target.value)}
					onKeyDown={(event) => {
						if (event.nativeEvent.isComposing) return;
						if (event.key === "Enter" || event.key === "Escape") {
							event.preventDefault();
							event.stopPropagation();
							if (event.key === "Escape") onCancel();
							else onCommit();
						}
					}}
				/>
				<button
					type="button"
					aria-label="Done"
					title="Done"
					disabled={disabled}
					onMouseDown={(event) => event.preventDefault()}
					onClick={onCommit}
				>
					<Icon name="check" size={20} />
				</button>
			</div>
		</div>
	);
}
