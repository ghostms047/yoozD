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
exports.ALL_PERMISSIONS = void 0;
exports.validateManifest = validateManifest;
exports.runExtension = runExtension;
exports.hasPermission = hasPermission;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const vm = __importStar(require("node:vm"));
exports.ALL_PERMISSIONS = ['tabs', 'pages', 'downloads', 'history', 'bookmarks', 'storage', 'notifications', 'network', 'filesystem'];
function validateManifest(m) {
    const errors = [];
    if (!m || typeof m !== 'object') {
        errors.push('manifest must be object');
        return { ok: false, errors };
    }
    if (typeof m.name !== 'string' || !m.name)
        errors.push('name required');
    if (typeof m.version !== 'string' || !m.version)
        errors.push('version required');
    if (!Array.isArray(m.permissions))
        errors.push('permissions must be array');
    else {
        for (const p of m.permissions) {
            if (!exports.ALL_PERMISSIONS.includes(p))
                errors.push(`unknown permission: ${p}`);
        }
    }
    return { ok: errors.length === 0, errors };
}
function runExtension(ext, apiFactory, codeOverride) {
    const manifest = ext.manifest;
    const v = validateManifest(manifest);
    if (!v.ok)
        return { ok: false, error: v.errors.join('; ') };
    const ctx = {
        extensionId: ext.id,
        permissions: new Set(manifest.permissions || []),
    };
    const api = apiFactory(ctx);
    const sandbox = {
        console: { log: (...a) => console.log('[ext', ext.id, ']', ...a), error: (...a) => console.error('[ext', ext.id, ']', ...a) },
        setTimeout, clearTimeout, setInterval, clearInterval,
        yoozD: api,
        module: { exports: {} },
        exports: {},
        require: (name) => { throw new Error('require not allowed in extensions'); },
    };
    let code = codeOverride;
    if (!code) {
        const main = manifest.main || 'extension.js';
        const filePath = path.join(ext.path, main);
        if (!fs.existsSync(filePath))
            return { ok: false, error: `entry file not found: ${main}` };
        code = fs.readFileSync(filePath, 'utf8');
    }
    try {
        const script = new vm.Script(code, { filename: `${ext.id}/${manifest.main || 'extension.js'}` });
        const context = vm.createContext(sandbox);
        script.runInContext(context, { timeout: 5000 });
        return { ok: true };
    }
    catch (e) {
        return { ok: false, error: e?.message || String(e) };
    }
}
function hasPermission(ctx, perm) {
    return ctx.permissions.has(perm);
}
//# sourceMappingURL=extension-runtime.js.map