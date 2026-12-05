const preferences = {
	haptic: () => {
		if (typeof navigator.vibrate === "function") navigator.vibrate(8);
	},
};
export function usePreferences() {
	return preferences;
}
