"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const engine = require("./engine");

async function main() {

function bash(script, env) {
	const result = spawnSync("bash", ["-lc", script], {
		env: { ...process.env, ...env },
		encoding: "utf8"
	});
	return result;
}

function assertChoiceRule(rules, choices) {
	assert.match(rules, /^required\|in:/);
	assert.doesNotMatch(rules, /regex:/);
	const listed = rules.slice("required|in:".length).split(",");
	assert.deepStrictEqual(listed, choices);
}

function extractMarked(script, name) {
	const start = script.indexOf(name + "() {");
	const endMarker = "# end " + name;
	const end = script.indexOf(endMarker, start);
	assert.ok(start !== -1 && end !== -1, "missing " + name);
	return script.slice(start, end);
}

const eggs = fs.readdirSync(".").filter((name) => name.startsWith("egg-") && name.endsWith(".json"));
assert.ok(eggs.length > 0);

const cases = [
	[{ ENGINE: "ferrite", VERSION: "public", FRAMEWORK: "oxide" }, "new-engine"],
	[{ ENGINE: "Ferrite", VERSION: "staging", FRAMEWORK: "carbon" }, "new-engine"],
	[{ ENGINE: "new-engine", VERSION: "public", FRAMEWORK: "vanilla" }, "new-engine"],
	[{ ENGINE: "unity", VERSION: "public", FRAMEWORK: "carbon" }, "public"],
	[{ ENGINE: "unity", VERSION: "release", FRAMEWORK: "oxide" }, "public"],
	[{ ENGINE: "unity", VERSION: "staging", FRAMEWORK: "oxide" }, "staging"],
	[{ ENGINE: "unity", VERSION: "aux01-staging", FRAMEWORK: "carbon" }, "aux01-staging"],
	[{ ENGINE: "unity", VERSION: "aux02", FRAMEWORK: "carbon" }, "aux02"],
	[{ ENGINE: "", VERSION: "", FRAMEWORK: "oxide-staging" }, "staging"],
	[{}, "public"]
];

for (const [env, branch] of cases) {
	assert.strictEqual(engine.resolveServerBranch(env), branch, JSON.stringify(env));
}

assert.strictEqual(engine.oxideLinuxUrl({ ENGINE: "unity", VERSION: "public", FRAMEWORK: "oxide" }), engine.OXIDE_LINUX.unity);
assert.strictEqual(engine.oxideLinuxUrl({ ENGINE: "unity", VERSION: "staging", FRAMEWORK: "Oxide" }), engine.OXIDE_LINUX.staging);
assert.strictEqual(engine.oxideLinuxUrl({ ENGINE: "ferrite", VERSION: "staging", FRAMEWORK: "oxide" }), engine.OXIDE_LINUX.ferrite);
assert.strictEqual(engine.oxideLinuxUrl({ ENGINE: "ferrite", FRAMEWORK: "vanilla" }), "");
assert.strictEqual(engine.oxideExtensionDirectory("oxide"), "RustDedicated_Data/Managed");
assert.strictEqual(engine.oxideExtensionDirectory("oxide-staging"), "RustDedicated_Data/Managed");
assert.strictEqual(engine.oxideExtensionDirectory(engine.FERRITE_FRAMEWORK), "oxide/.oxide");
assert.strictEqual(engine.oxideExtensionDirectory("carbon"), "");

assert.deepStrictEqual(engine.oxideUpdatePlan({ FRAMEWORK_UPDATE: "0", FRAMEWORK: "oxide-ferrite" }), { action: "upstream" });
assert.strictEqual(engine.oxideUpdatePlan({ FRAMEWORK_UPDATE: "1", FRAMEWORK: "oxide" }).action, "upstream");
const ferritePlan = engine.oxideUpdatePlan({ FRAMEWORK_UPDATE: "1", FRAMEWORK: "oxide-ferrite" });
assert.strictEqual(ferritePlan.url, engine.OXIDE_LINUX.ferrite);

assert.strictEqual(engine.ferriteExtensionPlan({ FRAMEWORK: "oxide", RUSTEDIT_EXT: "1" }), null);
const extPlan = engine.ferriteExtensionPlan({
	FRAMEWORK: "oxide-ferrite",
	RUSTEDIT_EXT: "1",
	DISCORD_EXT: "0",
	CHAOS_EXT: "1"
});
assert.strictEqual(extPlan.directory, "oxide/.oxide");
assert.deepStrictEqual(extPlan.files.map((item) => item.file), ["Oxide.Ext.RustEdit.dll", "Oxide.Ext.Chaos.dll"]);

const calls = [];
const fakeFs = {
	unlinkSync(file) { calls.push(["unlink", file]); }
};
await engine.installOxideZip("https://example.test/oxide.zip", {
	fetchToFile(url, file) { calls.push(["fetch", url, file]); },
	spawnStreaming(cmd, args) { calls.push(["spawn", cmd, args.join(" ")]); },
	fs: fakeFs,
	checkModdingRoot() { calls.push(["root"]); }
});
assert.deepStrictEqual(calls, [
	["fetch", "https://example.test/oxide.zip", "/home/container/umod.zip"],
	["spawn", "unzip", "-o -q umod.zip"],
	["unlink", "/home/container/umod.zip"],
	["root"]
]);

function fakeUpstream() {
	return {
		normalizePlatform(value) {
			const name = String(value || "").trim().toLowerCase();
			if (name.startsWith("carbon")) return "carbon";
			if (name.startsWith("oxide")) return "oxide";
			if (name === "vanilla" || name === "") return "vanilla";
			return name;
		},
		getServerBranch() { return "public"; },
		applyFrameworkEnv() {
			const framework = String(process.env.FRAMEWORK || "").toLowerCase();
			const version = String(process.env.VERSION || "").toLowerCase();
			if (version) {
				if (framework.startsWith("oxide")) {
					process.env.FRAMEWORK = version === "staging" ? "oxide-staging" : "oxide";
				} else if (framework.startsWith("carbon")) {
					process.env.FRAMEWORK = version === "staging" ? "carbon-staging" : "carbon";
				}
				else process.env.FRAMEWORK = "vanilla";
			}
			process.env.RUST_BRANCH = "public";
		},
		validateFrameworkVersion() {
			return { ok: false, message: "upstream rejected" };
		}
	};
}

const saved = {
	ENGINE: process.env.ENGINE,
	FRAMEWORK: process.env.FRAMEWORK,
	VERSION: process.env.VERSION,
	RUST_BRANCH: process.env.RUST_BRANCH,
	MODDING_ROOT: process.env.MODDING_ROOT
};
function restoreEnv() {
	for (const key of Object.keys(saved)) {
		if (saved[key] === undefined) delete process.env[key];
		else process.env[key] = saved[key];
	}
}

const facade = engine.createFrameworkFacade(fakeUpstream());
process.env.ENGINE = "ferrite";
process.env.FRAMEWORK = "Oxide";
process.env.VERSION = "staging";
facade.applyFrameworkEnv();
assert.strictEqual(process.env.ENGINE, "ferrite");
assert.strictEqual(process.env.FRAMEWORK, "oxide-ferrite");
assert.strictEqual(process.env.MODDING_ROOT, "oxide");
assert.strictEqual(process.env.RUST_BRANCH, "new-engine");
assert.strictEqual(facade.getServerBranch(), "new-engine");
assert.strictEqual(facade.validateFrameworkVersion().ok, true);

process.env.FRAMEWORK = "Carbon-Minimal";
process.env.VERSION = "public";
facade.applyFrameworkEnv();
assert.strictEqual(process.env.FRAMEWORK, "carbon");
assert.strictEqual(process.env.MODDING_ROOT, "carbon");
const rejected = facade.validateFrameworkVersion();
assert.strictEqual(rejected.ok, false);
assert.match(rejected.message, /no Carbon build/);

process.env.ENGINE = "Unity";
process.env.FRAMEWORK = "OXIDE";
process.env.VERSION = "public";
facade.applyFrameworkEnv();
assert.strictEqual(process.env.ENGINE, "unity");
assert.strictEqual(process.env.FRAMEWORK, "oxide");
assert.strictEqual(process.env.MODDING_ROOT, "oxide");
assert.strictEqual(facade.getServerBranch(), "public");

process.env.FRAMEWORK = "Carbon-Minimal";
process.env.VERSION = "Staging";
facade.applyFrameworkEnv();
assert.strictEqual(process.env.FRAMEWORK, "carbon-staging-minimal");
assert.strictEqual(process.env.MODDING_ROOT, "carbon");
assert.deepStrictEqual(facade.validateFrameworkVersion(), { ok: false, message: "upstream rejected" });
restoreEnv();

function expandStartup(startup, env) {
	const command = startup.replace(/^\( chmod 755 RustDedicated bin\/linux-x64\/RustDedicated 2>\/dev\/null \|\| true \); /, "");
	const result = bash('eval echo "$STARTUP" | sed -e \'s/{{/${/g\' -e \'s/}}/}/g\'', {
		...env,
		STARTUP: command
	});
	assert.strictEqual(result.status, 0, result.stderr);
	return result.stdout.trim();
}

for (const eggName of eggs) {
	const egg = JSON.parse(fs.readFileSync(eggName, "utf8"));
	const script = egg.scripts.installation.script;
	const resolver = extractMarked(script, "resolve_server_branch");
	const guard = extractMarked(script, "reject_unsupported_engine");
	for (const [env, branch] of cases) {
		const result = bash(resolver + "\nprintf '%s' \"$(resolve_server_branch)\"", env);
		assert.strictEqual(result.status, 0, result.stderr);
		assert.strictEqual(result.stdout, branch, eggName + " " + JSON.stringify(env));
	}

	const carbon = bash(guard + "\nBRANCH=new-engine; FRAMEWORK=Carbon-Minimal; reject_unsupported_engine", {});
	assert.notStrictEqual(carbon.status, 0);
	assert.match(carbon.stdout, /no Carbon build/);
	const oxideOk = bash(guard + "\nBRANCH=new-engine; FRAMEWORK=oxide; reject_unsupported_engine", {});
	assert.strictEqual(oxideOk.status, 0, oxideOk.stderr);

	assert.match(script, /quiet_download/);
	assert.match(script, /2>&1 \| quiet_download/);
	assert.match(script, /BETA_FLAGS="-beta \$\{BRANCH\}"/);
	assert.match(script, /-branch "\$\{BRANCH\}"/);
	assert.match(script, /\$\{BETA_FLAGS\}/);

	const engineVar = egg.variables.find((variable) => variable.env_variable === "ENGINE");
	assert.ok(engineVar, eggName);
	assert.strictEqual(engineVar.default_value, "unity");
	assertChoiceRule(engineVar.rules, ["unity", "ferrite"]);
	assert.match(engineVar.description, /new-engine/);
	assert.match(engineVar.description, /Oxide/);
	const frameworkVar = egg.variables.find((variable) => variable.env_variable === "FRAMEWORK");
	assertChoiceRule(frameworkVar.rules, ["vanilla", "oxide", "carbon", "carbon-minimal"]);
	assert.ok(frameworkVar.rules.split("|").pop().split(",").includes(frameworkVar.default_value));
	assert.match(frameworkVar.description, /oxide folder/);
	assert.strictEqual(egg.variables.find((variable) => variable.env_variable === "MODDING_ROOT"), undefined);
	const version = egg.variables.find((variable) => variable.env_variable === "VERSION");
	assertChoiceRule(version.rules, ["public", "release", "staging", "aux01-staging", "aux02"]);
	assert.match(version.description, /Ignored when Game Engine is Ferrite/);

	const startup = egg.startup;
	assert.match(startup, /^\( chmod 755 RustDedicated bin\/linux-x64\/RustDedicated/);
	assert.doesNotMatch(startup, /MODDING_ROOT/);
	assert.match(startup, /tr '\[:upper:\]' '\[:lower:\]'/);
	const ferriteStartup = expandStartup(startup, { FRAMEWORK: "OXIDE" });
	assert.match(ferriteStartup, /\+oxide\.directory "oxide"/);
	assert.doesNotMatch(ferriteStartup, /-carbon\.rootdir/);
	const stagingStartup = expandStartup(startup, { FRAMEWORK: "oxide-staging" });
	assert.match(stagingStartup, /\+oxide\.directory "oxide"/);
	const vanillaStartup = expandStartup(startup, { FRAMEWORK: "Vanilla" });
	assert.doesNotMatch(vanillaStartup, /\+oxide\.directory| -carbon\.rootdir/);
	const carbonStartup = expandStartup(startup, { FRAMEWORK: "CARBON" });
	assert.match(carbonStartup, /-carbon\.rootdir "carbon"/);
	const minimalStartup = expandStartup(startup, { FRAMEWORK: "carbon-minimal" });
	assert.match(minimalStartup, /-carbon\.rootdir "carbon"/);
}

const downloadLog = engine.createDownloadLogFilter();
assert.strictEqual(downloadLog("Validating /home/container/a.fblk"), null);
assert.strictEqual(downloadLog(" 99.85% /home/container/a.fblk"), "Download progress: 99%");
assert.strictEqual(downloadLog(" 99.86% /home/container/b.fblk"), null);
assert.strictEqual(downloadLog("100.00% /home/container/c.fblk"), "Download progress: 100%");
assert.strictEqual(downloadLog("Total downloaded: 10 bytes"), "Total downloaded: 10 bytes");
assert.strictEqual(downloadLog("ERROR: disk full"), "ERROR: disk full");
assert.strictEqual(downloadLog("Update state (0x61) downloading, progress: 12.10 (1 / 2)"), "Steam download: 12%");
assert.strictEqual(downloadLog("Update state (0x61) downloading, progress: 12.80 (1 / 2)"), null);
assert.strictEqual(downloadLog("Update state (0x61) downloading, progress: 13.01 (1 / 2)"), "Steam download: 13%");
const shown = [];
const split = engine.createLineSplitter((line) => {
	const out = downloadLog(line);
	if (out) shown.push(out);
});
split.push("Validating /a\n 4.10% /a\r 4.80% /b\nDisconnected from Steam");
split.end();
assert.deepStrictEqual(shown.slice(-2), ["Download progress: 4%", "Disconnected from Steam"]);

const dockerfile = fs.readFileSync("./Dockerfile", "utf8");
assert.match(dockerfile, /COPY engine\.js \/engine\.js/);
assert.match(dockerfile, /CMD \["node", "\/engine-preload\.js"\]/);
const preload = fs.readFileSync("./engine-preload.js", "utf8");
assert.match(preload, /require\("\/entrypoint\.js"\)/);
assert.match(preload, /frameworkPath/);
assert.match(preload, /oxidePath/);
assert.match(preload, /extensionPath/);
assert.match(preload, /procPath/);
assert.match(preload, /createDownloadLogFilter/);
assert.match(preload, /isDownloadCommand/);
assert.match(preload, /installOxideZip/);
assert.strictEqual(spawnSync(process.execPath, ["--check", "engine.js"]).status, 0);
assert.strictEqual(spawnSync(process.execPath, ["--check", "engine-preload.js"]).status, 0);
assert.strictEqual(spawnSync(process.execPath, ["--check", path.resolve("wrapper.js")]).status, 0);

console.log("engine tests passed");
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
