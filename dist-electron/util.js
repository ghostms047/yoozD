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
exports.sanitizeFilename = sanitizeFilename;
exports.safeJoin = safeJoin;
exports.isPathInside = isPathInside;
exports.uniqueFilename = uniqueFilename;
const path = __importStar(require("node:path"));
function sanitizeFilename(name) {
    if (!name)
        return 'download';
    // strip path separators and traversal
    let base = name.replace(/[/\\]/g, '');
    base = base.replace(/\.\.+/g, '.');
    // remove control chars
    base = base.replace(/[\x00-\x1f\x7f]/g, '');
    base = base.trim();
    if (!base || base === '.' || base === '..')
        return 'download';
    // limit length
    if (base.length > 200)
        base = base.slice(0, 200);
    return base;
}
function safeJoin(base, filename) {
    const safe = sanitizeFilename(filename);
    const resolved = path.resolve(base, safe);
    const baseResolved = path.resolve(base);
    if (!resolved.startsWith(baseResolved + path.sep) && resolved !== baseResolved) {
        return path.join(baseResolved, 'download');
    }
    return resolved;
}
function isPathInside(child, parent) {
    const c = path.resolve(child);
    const p = path.resolve(parent);
    return c === p || c.startsWith(p + path.sep);
}
function uniqueFilename(dir, name, exists) {
    if (!exists(path.join(dir, name)))
        return name;
    const ext = path.extname(name);
    const stem = path.basename(name, ext);
    let i = 1;
    while (exists(path.join(dir, `${stem} (${i})${ext}`)))
        i++;
    return `${stem} (${i})${ext}`;
}
//# sourceMappingURL=util.js.map