export interface CellStyle {
	color?: string | null;
	fill?: string | null;
	fontFamily?: string;
	fontSize?: number;
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	strikethrough?: boolean;
	horizontal?: "left" | "center" | "right";
	vertical?: "top" | "middle" | "bottom";
	wrapText?: boolean;
}
export interface StampedStyle {
	style: CellStyle;
	orders: Partial<Record<keyof CellStyle, number>>;
}
export interface SheetFormatting {
	order: number;
	cells: Record<string, StampedStyle>;
	rows: Record<string, StampedStyle>;
	columns: Record<string, StampedStyle>;
}
export interface WorkbookFormatting {
	[sheet: string]: SheetFormatting;
}
export interface SheetSelection {
	kind: "cell" | "row" | "column";
	row: number;
	column: number;
}
