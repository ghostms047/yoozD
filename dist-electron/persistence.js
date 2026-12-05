"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.readJson = readJson;
exports.writeJson = writeJson;
exports.downloadsPath = downloadsPath;
exports.settingsPath = settingsPath;
exports.extensionsDir = extensionsDir;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
function baseDir() {
    const d = path.join(electron_1.app.getPath('userData'), 'yoozD');
    if (!fs.existsSync(d))
        fs.mkdirSync(d, { recursive: true });
    return d;
}
function filePath(name) { return path.join(baseDir(), name); }
function readJson(name, fallback) {
    try {
        const p = filePath(name);
        if (!fs.existsSync(p))
            return fallback;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    catch {
        return fallback;
    }
}
function writeJson(name, data) {
    try {
        fs.writeFileSync(filePath(name), JSON.stringify(data, null, 2), 'utf8');
    }
    catch (e) {
        console.error('writeJson failed', e);
    }
}
function downloadsPath() { return filePath('downloads.json'); }
function settingsPath() { return filePath('settings.json'); }
function extensionsDir() {
    const d = path.join(baseDir(), 'extensions');
    if (!fs.existsSync(d))
        fs.mkdirSync(d, { recursive: true });
    return d;
}
//# sourceMappingURL=persistence.js.map