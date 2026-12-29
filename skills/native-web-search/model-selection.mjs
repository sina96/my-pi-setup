const providers = new Map([
	["openai-codex", "openai-codex-responses"],
	["openai", "openai-responses"],
	["anthropic", "anthropic-messages"],
]);

function lunaVersion(id) {
	const match = /^gpt-(\d+(?:\.\d+)*)-luna(?:-(\d{4}-\d{2}-\d{2}))?$/i.exec(id);
	return match && { numbers: match[1].split(".").map(Number), date: match[2] };
}

function compareLuna(left, right) {
	const a = lunaVersion(left.id), b = lunaVersion(right.id);
	for (let i = 0; i < Math.max(a.numbers.length, b.numbers.length); i++) {
		const difference = (b.numbers[i] ?? 0) - (a.numbers[i] ?? 0);
		if (difference) return difference;
	}
	// Prefer the rolling alias within a version, then the newest dated snapshot.
	return (b.date ?? "9999").localeCompare(a.date ?? "9999");
}

export function supportsDynamicSearch(id) {
	const match = /^claude-(?:opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?:-|$))?/.exec(id);
	return !!match && (+match[1] > 4 || (+match[1] === 4 && +match[2] >= 6));
}

export function selectModel(models, current, { provider, model, mode = "auto" } = {}) {
	if (!["auto", "fast", "current", "deep"].includes(mode)) throw new Error("Unknown search mode: " + mode);
	if (provider && !providers.has(provider)) throw new Error(`Unsupported native web-search provider: ${provider}`);
	const eligible = models.filter((item) => providers.has(item.provider) && providers.get(item.provider) === item.api &&
		item.capabilities?.server_tools?.web_search?.supported !== false && !/-(?:decision|image|audio|realtime|embedding)(?:-|$)/.test(item.id) && (!provider || provider === item.provider));
	const active = eligible.find((item) => item.provider === current.provider && item.id === current.id);
	const pref = (a, b) => Number(b.provider === current.provider) - Number(a.provider === current.provider);
	if (model) {
		const exact = eligible.filter((item) => item.id === model).sort(pref)[0];
		if (exact) return exact;
		throw new Error(`No authenticated native web-search model matches ${provider ? `${provider}/` : ""}${model}`);
	}
	if (mode === "current") {
		if (!active) throw new Error("Current model not available for native search");
		return active;
	}
	const preferred = (pattern) => eligible.filter(m => pattern.test(m.id)).sort((a, b) =>
		pref(a, b) || b.id.localeCompare(a.id, "en", { numeric: true }))[0];
	if (mode === "deep") {
		const strong = preferred(/^(?:claude-opus-|gpt-[\d.]+-(?:astra|sol)(?:-|$))/);
		if (strong) return strong;
		if (active) return active;
		throw new Error("No suitable deep search model; specify --model");
	}
	const luna = eligible.filter((item) => lunaVersion(item.id)).sort((a, b) => compareLuna(a, b) || pref(a, b))[0];
	if (mode === "fast" && !luna) {
		const light = preferred(/^(?:claude-haiku-|gpt-[\d.]+-(?:mini|nano)(?:-|$))/);
		if (light) return light;
	}
	if (luna || active) return luna ?? active;
	if (provider) {
		if (eligible.length) return eligible[0];
		throw new Error(`No authenticated native web-search model for ${provider}`);
	}
	throw new Error("No authenticated Luna is available and the current model does not support this helper. Pass --provider and --model for a supported model, or use a web-search tool.");
}
