"use strict";

const path = require("path");

// Unity keeps the current dedicated server and the GitHub/staging Oxide zips.
// Ferrite is Steam branch new-engine. Its Oxide zip is a different tree:
// patched assemblies in bin/, and the framework in oxide/.oxide.
// Oxide.Rust.Bootstrap loads oxide/.oxide from the parent of its bin folder.
const OXIDE_LINUX = {
	unity: "https://github.com/OxideMod/Oxide.Rust/releases/latest/download/Oxide.Rust-linux.zip",
	staging: "https://downloads.oxidemod.com/artifacts/Oxide.Rust/staging/Oxide.Rust-linux.zip",
	ferrite: "https://downloads.oxidemod.com/artifacts/Oxide.Rust/ferrite/Oxide.Rust-linux.zip"
};

// Carbon publishes Ferrite on the moving edge_3.0_build tag. Debug is the full
// build and Minimal is the smaller one. Unity Carbon stays in update_carbon.js.
// Ferrite loads HarmonyMods/Carbon.Ferrite.dll itself, with no Doorstop preload.
const CARBON_FERRITE = {
	debug: "https://github.com/CarbonCommunity/Carbon/releases/download/edge_3.0_build/Carbon.Linux.Debug.Ferrite.tar.gz",
	minimal: "https://github.com/CarbonCommunity/Carbon/releases/download/edge_3.0_build/Carbon.Linux.Minimal.Ferrite.tar.gz"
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

function extensionEnabled(value) {
	const flag = lc(value);
	return flag === "1" || flag === "true" || flag === "yes" || flag === "on";
}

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

function carbonUpdatePlan(env) {
	const sourceEnv = env || {};
	if (String(sourceEnv.FRAMEWORK_UPDATE || "") !== "1") return { action: "upstream" };
	if (normalizeEngine(sourceEnv.ENGINE) !== "ferrite") return { action: "upstream" };
	const framework = lc(sourceEnv.FRAMEWORK);
	if (!framework.startsWith("carbon")) return { action: "upstream" };
	const minimal = framework.includes("minimal");
	return {
		action: "download",
		url: minimal ? CARBON_FERRITE.minimal : CARBON_FERRITE.debug,
		label: minimal ? "Carbon Minimal" : "Carbon"
	};
}

const EXTENSION_DIRECTORIES = [
	"carbon/extensions",
	"RustDedicated_Data/Managed",
	"oxide/.oxide"
];

// The extension switches only control the download. A DLL left from an earlier
// start is still loaded, so an off switch removes that file from each folder
// Carbon or Oxide searches.
function removeDisabledExtensions(env, deps) {
	const sourceEnv = env || {};
	const fsImpl = deps && deps.fs;
	const root = (deps && deps.root) || "/home/container";
	const removed = [];
	if (!fsImpl || typeof fsImpl.unlinkSync !== "function") return removed;

	const dirs = EXTENSION_DIRECTORIES.slice();
	const modding = moddingRootFor(sourceEnv.FRAMEWORK);
	if (modding) {
		const extra = modding + "/extensions";
		if (dirs.indexOf(extra) === -1) dirs.push(extra);
	}

	for (let i = 0; i < OXIDE_EXTENSIONS.length; i++) {
		const item = OXIDE_EXTENSIONS[i];
		if (extensionEnabled(sourceEnv[item.env])) continue;
		for (let d = 0; d < dirs.length; d++) {
			const target = path.join(root, dirs[d], item.file);
			try {
				fsImpl.unlinkSync(target);
				removed.push(target);
			} catch (err) {}
		}
	}
	return removed;
}

function ferriteExtensionPlan(env) {
	const sourceEnv = env || {};
	if (lc(sourceEnv.FRAMEWORK) !== FERRITE_FRAMEWORK) return null;
	const files = OXIDE_EXTENSIONS.filter((item) => extensionEnabled(sourceEnv[item.env]));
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
				const platform = upstream.normalizePlatform(process.env.FRAMEWORK);
				if (platform === "oxide") {
					process.env.FRAMEWORK = FERRITE_FRAMEWORK;
				} else if (platform === "carbon") {
					process.env.FRAMEWORK = minimal ? "carbon-minimal" : "carbon";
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
			if (platform !== "oxide" && platform !== "vanilla" && platform !== "carbon") {
				return {
					ok: false,
					message: "Modding Framework '" + (process.env.FRAMEWORK || "") + "' is not supported on Ferrite. Choose Oxide, Carbon, or Vanilla."
				};
			}
			return { ok: true };
		}
	};
}

// Wings only forwards a console line after a newline, and the panel prints each
// line with xterm writeln. A carriage-return spinner never reaches the screen.
// The next progress line moves the cursor up and erases the previous one, so
// the percent stays on a single row. Startup output is left alone.
const DOWNLOAD_SPIN = ["_", "\\", "|", "/"];
const DOWNLOAD_REDRAW = "\u001b[1A\u001b[2K";

function wholeDownloadPercent(raw) {
	const whole = Math.floor(Number(raw));
	if (!Number.isFinite(whole)) return 0;
	return Math.max(0, Math.min(100, whole));
}

function classifyDownloadLine(line) {
	const text = String(line == null ? "" : line).replace(/\r/g, "").trim();
	if (!text) return null;
	if (/^Validating\s+\//.test(text)) return null;
	const filePercent = text.match(/^(\d+(?:\.\d+)?)%\s+\//);
	if (filePercent) return { kind: "progress", label: "Download", percent: wholeDownloadPercent(filePercent[1]) };
	const steamPercent = text.match(/^Update state\b.*\bprogress:\s*(\d+(?:\.\d+)?)(?:\s|\(|$)/i);
	if (steamPercent) return { kind: "progress", label: "Steam", percent: wholeDownloadPercent(steamPercent[1]) };
	return { kind: "line", text };
}

function createDownloadConsole(write) {
	let active = false;
	let label = "";
	let percent = -1;
	let frame = 0;

	function paint(replace) {
		const spin = DOWNLOAD_SPIN[frame];
		frame = (frame + 1) % DOWNLOAD_SPIN.length;
		const text = spin + " " + label + " " + percent + "%";
		write(replace ? DOWNLOAD_REDRAW + text : text);
	}

	return {
		push(raw) {
			const item = classifyDownloadLine(raw);
			if (!item) return;
			if (item.kind === "line") {
				active = false;
				write(item.text);
				return;
			}
			const replace = active && label === item.label;
			const changed = !replace || percent !== item.percent;
			label = item.label;
			percent = item.percent;
			if (!active || changed) {
				paint(replace);
				active = true;
			}
		},
		tick() {
			if (active) paint(true);
		},
		end() {
			active = false;
		}
	};
}

// The image expands STARTUP with `eval echo "$STARTUP"`. A leading
// `( chmod ... );` is parsed as shell syntax, the pipeline still exits 0,
// and wrapper.js is left with an empty command. The wrapper marks
// RustDedicated executable after DepotDownloader, so drop that guard here.
function startupForExpansion(startup) {
	return String(startup == null ? "" : startup).replace(
		/^\( chmod 755 RustDedicated bin\/linux-x64\/RustDedicated 2>\/dev\/null \|\| true \); /,
		""
	);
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

async function installCarbonArchive(url, deps) {
	await deps.fetchToFile(url, "/home/container/carbon.tar.gz");
	await deps.spawnStreaming("tar", ["-xzf", "carbon.tar.gz"], { cwd: "/home/container" });
	try { deps.fs.unlinkSync("/home/container/carbon.tar.gz"); } catch (err) {}
	if (typeof deps.checkModdingRoot === "function") deps.checkModdingRoot();
}

module.exports = {
	OXIDE_LINUX,
	CARBON_FERRITE,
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
	carbonUpdatePlan,
	ferriteExtensionPlan,
	removeDisabledExtensions,
	createFrameworkFacade,
	installOxideZip,
	installCarbonArchive,
	classifyDownloadLine,
	createDownloadConsole,
	DOWNLOAD_REDRAW,
	startupForExpansion,
	createLineSplitter
};
