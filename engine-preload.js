#!/usr/bin/env node
"use strict";

// The base image owns startup. This preload keeps that code and only redirects
// the branch and Oxide download when Game Engine is Ferrite.
const Module = require("module");
const fs = require("fs");
const path = require("path");
const engine = require("/engine.js");

const frameworkPath = "/js/helpers/framework.js";
const oxidePath = "/js/sections/update_oxide.js";
const extensionPath = "/js/sections/extension_download.js";

const originalRequire = Module.prototype.require;
const upstreamFramework = originalRequire.call(module, frameworkPath);
const upstreamOxide = originalRequire.call(module, oxidePath);
const upstreamExtensions = originalRequire.call(module, extensionPath);
const frameworkFacade = engine.createFrameworkFacade(upstreamFramework);

const oxideFacade = {
	async updateOxide() {
		const plan = engine.oxideUpdatePlan(process.env);
		if (plan.action !== "download") return upstreamOxide.updateOxide();

		const { Info } = originalRequire.call(module, "/js/helpers/messages");
		const { Check_Modding_Root_Folder } = originalRequire.call(module, "/js/helpers/modding_root_update");
		const { fetchToFile } = originalRequire.call(module, "/js/utils/http");
		const { spawnStreaming } = originalRequire.call(module, "/js/utils/proc");
		Info("Updating Oxide for Ferrite (new-engine)...");
		await engine.installOxideZip(plan.url, {
			fetchToFile,
			spawnStreaming,
			fs,
			checkModdingRoot: Check_Modding_Root_Folder
		});
		Info("Done updating Oxide for Ferrite. Assemblies load from oxide/.oxide.");
	}
};

const extensionFacade = {
	async extensionDownload() {
		const plan = engine.ferriteExtensionPlan(process.env);
		if (!plan || plan.files.length === 0) return upstreamExtensions.extensionDownload();

		const { Info, Debug, Success } = originalRequire.call(module, "/js/helpers/messages");
		const { fetchToFile } = originalRequire.call(module, "/js/utils/http");
		const destination = path.join("/home/container", plan.directory);
		Info("Downloading Oxide extensions for Ferrite into " + plan.directory + "...");
		fs.mkdirSync(destination, { recursive: true });
		for (let i = 0; i < plan.files.length; i++) {
			const item = plan.files[i];
			Debug("Downloading " + item.file);
			await fetchToFile(item.url, path.join(destination, item.file));
		}
		Success("Ferrite Oxide extensions installed.");
	}
};

Module.prototype.require = function(id) {
	if (typeof id === "string") {
		try {
			const resolved = Module._resolveFilename(id, this, false);
			if (resolved === frameworkPath) return frameworkFacade;
			if (resolved === oxidePath) return oxideFacade;
			if (resolved === extensionPath) return extensionFacade;
		} catch (err) {}
	}
	return originalRequire.apply(this, arguments);
};

require("/entrypoint.js");
