import type * as XLSX from "xlsx";

export interface SheetDefinition {
	id: string;
	name: string;
}

const emptySheet: XLSX.WorkSheet = { "!ref": "A1" };

export default function sheetDefinitions(
	book?: XLSX.WorkBook,
	sheets?: SheetDefinition[],
) {
	return sheets ?? book?.SheetNames.map((name) => ({ id: name, name })) ?? [];
}

export function worksheet(
	book: XLSX.WorkBook | undefined,
	id: string,
	sheets?: SheetDefinition[],
) {
	return (
		book?.Sheets[id] ??
		(sheets?.some((sheet) => sheet.id === id) ? emptySheet : undefined)
	);
}

export function sheetWorksheets(
	book?: XLSX.WorkBook,
	sheets?: SheetDefinition[],
) {
	if (!book || !sheets) return book?.Sheets;
	return Object.fromEntries(
		sheets.map((sheet) => [sheet.id, book.Sheets[sheet.id] ?? emptySheet]),
	);
}

export function addSheet(sheets: SheetDefinition[]) {
	if (sheets.length >= 256)
		throw Error("This workbook already has 256 sheets.");
	let index = 1;
	while (
		sheets.some((sheet) =>
			[sheet.name.toLowerCase(), sheet.id.toLowerCase()].includes(
				`sheet${index}`,
			),
		)
	)
		index++;
	let id = `FileWand Sheet ${index}`;
	while (sheets.some((sheet) => sheet.id === id)) id += " copy";
	return [...sheets, { id, name: `Sheet${index}` }];
}

export function renameSheet(
	sheets: SheetDefinition[],
	id: string,
	value: string,
) {
	const name = value.trim();
	if (
		!name ||
		name.length > 31 ||
		/[\\/?*[\]:]/.test(name) ||
		Array.from(name).some((letter) => letter.charCodeAt(0) < 32) ||
		/^'|'$/.test(name)
	)
		throw Error(
			"Use 1–31 characters without slashes, brackets, colon, question mark, or asterisk.",
		);
	if (
		sheets.some(
			(sheet) =>
				sheet.id !== id && sheet.name.toLowerCase() === name.toLowerCase(),
		)
	)
		throw Error("A sheet with this name already exists.");
	return sheets.map((sheet) => (sheet.id === id ? { ...sheet, name } : sheet));
}

export function sheetFormula(
	value: string,
	sheets: SheetDefinition[],
	stored = false,
) {
	return value.startsWith("=")
		? rewriteSheetReferences(
				value,
				stored
					? sheets.map((sheet) => ({ id: sheet.name, name: sheet.id }))
					: sheets,
			)
		: value;
}

export function moveSheet(
	sheets: SheetDefinition[],
	id: string,
	position: number,
) {
	const index = sheets.findIndex((sheet) => sheet.id === id);
	if (index < 0) return sheets;
	const next = [...sheets];
	const [sheet] = next.splice(index, 1);
	next.splice(Math.max(0, Math.min(next.length, position)), 0, sheet);
	return next;
}

export function rewriteSheetReferences(
	formula: string,
	sheets: SheetDefinition[],
) {
	const names = new Map(
		sheets.map((sheet) => [sheet.id.toLowerCase(), sheet.name]),
	);
	return formula.replace(
		/"(?:[^"]|"")*"|'(?:[^']|'')+'!?|(?:\[[^\]]+\])?[\p{L}_\\][\p{L}\p{N}_.\\]*(?::[\p{L}_\\][\p{L}\p{N}_.\\]*)?!/gu,
		(token) => {
			if (!token.endsWith("!") || token.startsWith('"')) return token;
			const raw = token.slice(0, -1);
			const name = raw.startsWith("'")
				? raw.slice(1, -1).replace(/''/g, "'")
				: raw;
			if (name.includes("[")) return token;
			const parts = name.split(":");
			const renamed = parts.map(
				(part) => names.get(part.toLowerCase()) ?? part,
			);
			if (parts.every((part, index) => part === renamed[index])) return token;
			return `'${renamed.join(":").replace(/'/g, "''")}'!`;
		},
	);
}
