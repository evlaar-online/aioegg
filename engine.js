"use strict";

// Unity keeps the current dedicated server and the GitHub/staging Oxide zips.
// Ferrite is Steam branch new-engine. Its Oxide zip is a different tree:
// patched assemblies in bin/, and the framework in oxide/.oxide.
// Oxide.Rust.Bootstrap loads oxide/.oxide from the parent of its bin folder.
const OXIDE_LINUX = {
	unity: "https://github.com/OxideMod/Oxide.Rust/releases/latest/download/Oxide.Rust-linux.zip",
	staging: "https://downloads.oxidemod.com/artifacts/Oxide.Rust/staging/Oxide.Rust-linux.zip",
	ferrite: "https://downloads.oxidemod.com/artifacts/Oxide.Rust/ferrite/Oxide.Rust-linux.zip"
};

const FERRITE_BRANCH = "new-engine";
const FERRITE_FRAMEWORK = "oxide-ferrite";
const FERRITE_OXIDE_DIR = "oxide/.oxide";

const OXIDE_EXTENSIONS = [
	{
		env: "RUSTEDIT_EXT",
		url: "https://github.com/k1lly0u/Oxide.Ext.RustEdit/raw/master/Oxide.Ext.RustEdit.dll",
		file: "Oxide.Ext.RustEdit.dll"
	},
	{
		env: "DISCORD_EXT",
		url: "https://umod.org/extensions/discord/download",
		file: "Oxide.Ext.Discord.dll"
	},
	{
		env: "CHAOS_EXT",
		url: "https://oxide.chaoscode.io/Oxide.Ext.Chaos.dll",
		file: "Oxide.Ext.Chaos.dll"
	}
];

function lc(value) {
	return String(value == null ? "" : value).trim().toLowerCase();
}

function normalizeEngine(value) {
	const engine = lc(value || "unity");
	if (engine === "ferrite" || engine === "new-engine" || engine === "newengine") return "ferrite";
	return "unity";
}

// Same branch names the container uses for Unity, with Ferrite forced to new-engine.
// aux01 is matched before staging because the egg value aux01-staging contains both.
function resolveServerBranch(env) {
	const sourceEnv = env || {};
	if (normalizeEngine(sourceEnv.ENGINE || "unity") === "ferrite") return FERRITE_BRANCH;

	const version = lc(sourceEnv.VERSION);
	const framework = lc(sourceEnv.FRAMEWORK);
	const source = version || framework;
	if (source.includes("aux01") || source.includes("aux1")) return "aux01-staging";
	if (source.includes("aux02") || source.includes("aux2")) return "aux02";
	if (source.includes("aux03") || source.includes("aux3")) return "aux03";
	if (source.includes("staging")) return "staging";
	return "public";
}

function oxideLinuxUrl(env) {
	const sourceEnv = env || {};
	const framework = lc(sourceEnv.FRAMEWORK);
	if (!framework.startsWith("oxide")) return "";
	if (normalizeEngine(sourceEnv.ENGINE) === "ferrite" || framework === FERRITE_FRAMEWORK) {
		return OXIDE_LINUX.ferrite;
	}
	if (resolveServerBranch(sourceEnv) === "staging") return OXIDE_LINUX.staging;
	return OXIDE_LINUX.unity;
}

function oxideExtensionDirectory(framework) {
	const name = lc(framework);
	if (name === FERRITE_FRAMEWORK) return FERRITE_OXIDE_DIR;
	if (name.startsWith("oxide")) return "RustDedicated_Data/Managed";
	return "";
}

// Oxide always uses the oxide folder. Carbon always uses the carbon folder.
function moddingRootFor(framework) {
	const name = lc(framework);
	if (name.startsWith("oxide")) return "oxide";
	if (name.startsWith("carbon")) return "carbon";
	return "";
}

function oxideUpdatePlan(env) {
	const sourceEnv = env || {};
	if (String(sourceEnv.FRAMEWORK_UPDATE || "") !== "1") return { action: "upstream" };
	if (lc(sourceEnv.FRAMEWORK) !== FERRITE_FRAMEWORK) return { action: "upstream" };
	return {
		action: "download",
		url: OXIDE_LINUX.ferrite,
		label: "Ferrite"
	};
}

function ferriteExtensionPlan(env) {
	const sourceEnv = env || {};
	if (lc(sourceEnv.FRAMEWORK) !== FERRITE_FRAMEWORK) return null;
	const files = OXIDE_EXTENSIONS.filter((item) => String(sourceEnv[item.env] || "") === "1");
	return { directory: FERRITE_OXIDE_DIR, files };
}

function createFrameworkFacade(upstream) {
	return {
		...upstream,
		getServerBranch() {
			if (normalizeEngine(process.env.ENGINE) === "ferrite") return FERRITE_BRANCH;
			return upstream.getServerBranch();
		},
		applyFrameworkEnv() {
			const original = lc(process.env.FRAMEWORK);
			const minimal = original.startsWith("carbon") && original.includes("minimal");
			process.env.ENGINE = normalizeEngine(process.env.ENGINE);
			if (original.startsWith("oxide")) process.env.FRAMEWORK = "oxide";
			else if (original === "vanilla") process.env.FRAMEWORK = "vanilla";
			else if (original.startsWith("carbon")) process.env.FRAMEWORK = "carbon";

			upstream.applyFrameworkEnv();

			if (process.env.ENGINE === "ferrite") {
				process.env.RUST_BRANCH = FERRITE_BRANCH;
				if (upstream.normalizePlatform(process.env.FRAMEWORK) === "oxide") {
					process.env.FRAMEWORK = FERRITE_FRAMEWORK;
				}
			} else if (minimal) {
				const fw = String(process.env.FRAMEWORK || "");
				if (fw.startsWith("carbon") && !fw.includes("minimal")) {
					process.env.FRAMEWORK = fw === "carbon" ? "carbon-minimal" : fw + "-minimal";
				}
			}

			const root = moddingRootFor(process.env.FRAMEWORK);
			if (root) process.env.MODDING_ROOT = root;
		},
		validateFrameworkVersion() {
			if (normalizeEngine(process.env.ENGINE) !== "ferrite") {
				return upstream.validateFrameworkVersion();
			}
			const platform = upstream.normalizePlatform(process.env.FRAMEWORK);
			if (platform === "carbon") {
				return {
					ok: false,
					message: "Ferrite (Steam branch new-engine) has no Carbon build. Set Modding Framework to Oxide or Vanilla, or set Game Engine back to Unity."
				};
			}
			if (platform !== "oxide" && platform !== "vanilla") {
				return {
					ok: false,
					message: "Modding Framework '" + (process.env.FRAMEWORK || "") + "' is not supported on Ferrite. Choose Oxide or Vanilla."
				};
			}
			return { ok: true };
		}
	};
}

// DepotDownloader prints one "Validating" line and one percent line per file.
// SteamCMD already collapses that to a progress reading. Keep one line per
// whole percent and pass errors and summaries through.
function createDownloadLogFilter() {
	let lastKey = "";
	return function filterDownloadLine(line) {
		const text = String(line == null ? "" : line).replace(/\r/g, "").trim();
		if (!text) return null;
		if (/^Validating\s+\//.test(text)) return null;
		const filePercent = text.match(/^(\d+(?:\.\d+)?)%\s+\//);
		if (filePercent) return emitPercent("Download progress", filePercent[1]);
		const steamPercent = text.match(/^Update state\b.*\bprogress:\s*(\d+(?:\.\d+)?)(?:\s|\(|$)/i);
		if (steamPercent) return emitPercent("Steam download", steamPercent[1]);
		return text;
	};

	function emitPercent(label, raw) {
		const whole = Math.max(0, Math.min(100, Math.floor(Number(raw))));
		const key = label + ":" + whole;
		if (key === lastKey) return null;
		lastKey = key;
		return label + ": " + whole + "%";
	}
}

function createLineSplitter(onLine) {
	let rest = "";
	function drain() {
		let nl = rest.indexOf("\n");
		while (nl !== -1) {
			onLine(rest.slice(0, nl));
			rest = rest.slice(nl + 1);
			nl = rest.indexOf("\n");
		}
	}
	return {
		push(chunk) {
			rest += String(chunk == null ? "" : chunk).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
			drain();
		},
		end() {
			if (rest) onLine(rest);
			rest = "";
		}
	};
}

async function installOxideZip(url, deps) {
	await deps.fetchToFile(url, "/home/container/umod.zip");
	await deps.spawnStreaming("unzip", ["-o", "-q", "umod.zip"], { cwd: "/home/container" });
	try { deps.fs.unlinkSync("/home/container/umod.zip"); } catch (err) {}
	if (typeof deps.checkModdingRoot === "function") deps.checkModdingRoot();
}

module.exports = {
	OXIDE_LINUX,
	FERRITE_BRANCH,
	FERRITE_FRAMEWORK,
	FERRITE_OXIDE_DIR,
	OXIDE_EXTENSIONS,
	normalizeEngine,
	moddingRootFor,
	resolveServerBranch,
	oxideLinuxUrl,
	oxideExtensionDirectory,
	oxideUpdatePlan,
	ferriteExtensionPlan,
	createFrameworkFacade,
	installOxideZip,
	createDownloadLogFilter,
	createLineSplitter
};
