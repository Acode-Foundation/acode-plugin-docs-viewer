import { registerCommandCatalog } from "../src/host/commandCatalog";
import { actionLabels, internalActions } from "../src/host/actions";
import type { Acode } from "../src/host/types";

afterEach(() => vi.useRealTimers());
it("yields between every host registration, keeps the full catalog, and cancels initialization on unload", async () => {
	vi.useFakeTimers();
	const api = {
		addCommand: vi.fn(),
		removeCommand: vi.fn(),
	} as unknown as Acode;
	const execute = vi.fn(async () => {}),
		error = vi.fn();
	const first = registerCommandCatalog(api, execute, error);
	expect(api.addCommand).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(0);
	expect(api.addCommand).toHaveBeenCalledTimes(1);
	await vi.advanceTimersByTimeAsync(16);
	expect(api.addCommand).toHaveBeenCalledTimes(2);
	const stale = vi.mocked(api.addCommand!).mock.calls[0][0];
	first.dispose();
	await first.ready;
	await vi.runAllTimersAsync();
	expect(api.addCommand).toHaveBeenCalledTimes(2);
	expect(api.removeCommand).toHaveBeenCalledTimes(2);
	stale.exec();
	expect(execute).not.toHaveBeenCalled();
	vi.mocked(api.addCommand!).mockClear();
	const second = registerCommandCatalog(api, execute, error);
	await vi.runAllTimersAsync();
	await second.ready;
	expect(
		vi.mocked(api.addCommand!).mock.calls.map(([command]) => command.name),
	).toEqual(
		Object.keys(actionLabels)
			.filter((id) => !internalActions.has(id))
			.map((id) => "docs-" + id),
	);
	expect(error).not.toHaveBeenCalled();
	second.dispose();
});
