import {
	assertSize,
	safeName,
	readDocument,
	copyName,
	isFileAccessError,
} from "../src/host/io";
import type { Acode } from "../src/host/types";
it("rejects oversized files before binary reads", async () => {
	const readFile = vi.fn();
	const acode = {
		require: () => () => ({
			stat: async () => ({ size: 101 * 1024 * 1024 }),
			readFile,
		}),
	} as unknown as Acode;
	await expect(
		readDocument(acode, { name: "big.pdf", uri: "file:///big.pdf" }),
	).rejects.toThrow(/100 MB/);
	expect(readFile).not.toHaveBeenCalled();
});
it("reports file write access without blocking reads and distinguishes permission failures from storage failures", async () => {
	const stat = { size: 3, canWrite: false };
	const onStat = vi.fn();
	const acode = {
		require: () => () => ({
			stat: async () => stat,
			readFile: async () => new Uint8Array([1, 2, 3]).buffer,
		}),
	} as unknown as Acode;
	expect(
		(
			await readDocument(
				acode,
				{ name: "report.pdf", uri: "content://shared/report" },
				onStat,
			)
		).name,
	).toBe("report.pdf");
	expect(onStat).toHaveBeenCalledExactlyOnceWith(stat);
	for (const error of [
		{ code: "EACCES" },
		{ code: "EPERM" },
		{ code: "EROFS" },
		{ code: 6 },
		{ name: "SecurityError" },
		Error("Permission denied"),
	])
		expect(isFileAccessError(error)).toBe(true);
	for (const error of [Error("Disk full"), { code: "ENOSPC" }, null])
		expect(isFileAccessError(error)).toBe(false);
	expect(copyName("report.final.docx")).toBe("report.final (copy).docx");
});
it("rejects unsafe output names and empty input", () => {
	expect(() => safeName("../other.pdf")).toThrow();
	expect(() => safeName("a\\b.pdf")).toThrow();
	expect(safeName("my report.pdf")).toBe("my report.pdf");
	expect(() => assertSize(0)).toThrow(/empty/);
});
