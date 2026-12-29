import fs from "fs";
import path from "path";
import exifr from "exifr";
import { TOKENS, DEFAULT_CONFIG, SUPPORTED_FILES } from "./defaults.js";
import Conf from "conf";

/**
 * @typedef {Object<string, any>} Config
 * A flexible config object where keys and structure can change.
 */
/**
 * @typedef {Object} Result
 * @property {number} totalFiles - Total number of files encountered.
 * @property {number} processed - Number of files successfully processed.
 * @property {number} skippedNoDate - Number of files skipped due to missing date.
 * @property {number} skippedHidden - Number of hidden files (dotfiles) skipped.
 * @property {number} skippedUnsupported - Number of files skipped due to unsupported file format.
 * @property {number} skippedDuplicates - Number of files skipped due to duplicate handling.
 * @property {number} skippedUnchanged - Number of files that already had the right name or had already been copied.
 * @property {string[]} errors - Array of error messages.
 */

/**
 * @typedef {Object} ExifData
 * @property {Date} [DateTimeOriginal]
 * @property {Date} [CreateDate]
 * @property {Date} [ModifyDate]
 * @property {string} [OffsetTimeOriginal]
 */

/**
 * Process an array of paths (files or directories).
 * @param {string[]} paths - Array of file or folder paths.
 * @returns {Promise<Result>} The summary of the processing.
 */

export const config = new Conf({
    configName: "redate",
    defaults: DEFAULT_CONFIG,
    projectName: "ReDate",
});


/**
 * @typedef {Object} Batch
 * @property {Set<string>} sources - Files being processed. These are never overwritten.
 * @property {Set<string>} claimed - Destinations already used by another file in this batch.
 */

/** @returns {Batch} */
function createBatch() {
    return { sources: new Set(), claimed: new Set() };
}

// macOS and Windows treat names that differ only by case as the same file
const pathKey = (filePath) => path.resolve(filePath).toLowerCase();


export async function redate(paths) {
    const result = {
        totalFiles: 0,
        processed: 0,
        skippedNoDate: 0,
        skippedUnsupported: 0,
        skippedHidden: 0,
        skippedDuplicates: 0,
        skippedUnchanged: 0,
        errors: []
    };

    const batch = createBatch();

    const tasks = [...new Set(paths)].map(async (path) => {
        if (!fs.existsSync(path)) {
            result.errors.push(`Path does not exist: ${path}`);
            return;
        }

        try {
            const stats = fs.statSync(path);

            if (stats.isFile()) {
                await processFile(path, config.store, result, batch);
            } else if (stats.isDirectory()) {
                await processFiles(path, config.store, result, batch);
            }
        } catch (err) {
            result.errors.push(`Error processing ${path}: ${err.message}`);
        }
    });

    await Promise.all(tasks);

    return result;
}

/**
 * Process all files in a folder.
 * @param {string} folderPath - Path to the folder.
 * @param {Config} config - Configuration object.
 * @param {Result} result - Result object to update.
 * @param {Batch} [batch] - Shared state for files processed together.
 */
export async function processFiles(folderPath, config, result, batch = createBatch()) {
    const files = fs.readdirSync(folderPath);

    // Register every file before any of them is written
    files.forEach((file) => batch.sources.add(pathKey(path.join(folderPath, file))));

    const tasks = files.map(async (file) => {
        const filePath = path.join(folderPath, file);

        try {
            const stat = await fs.promises.stat(filePath);
            if (!stat.isFile()) return;
        } catch (err) {
            result.totalFiles += 1;

            // A link whose target is missing
            if (err.code === "ENOENT") {
                result.skippedUnsupported += 1;
            } else {
                result.errors.push(`Error reading file ${filePath}: ${err.message}`);
            }
            return;
        }

        await processFile(filePath, config, result, batch);
    });

    await Promise.all(tasks);
}

/**
 * Process a single file.
 * @param {string} filePath - Path to the file.
 * @param {Config} config - Configuration object.
 * @param {Result} result - Result object to update.
 * @param {Batch} [batch] - Shared state for files processed together.
 */
export async function processFile(filePath, config, result, batch = createBatch()) {
    batch.sources.add(pathKey(filePath));
    result.totalFiles += 1;

    try {
        if (path.basename(filePath).startsWith(".")) {
            result.skippedHidden += 1;
            return;
        }

        const ext = path.extname(filePath).slice(1).toLowerCase();
        if (!SUPPORTED_FILES.has(ext)) {
            result.skippedUnsupported += 1;
            return;
        }

        const date = await getDateFromFile(filePath);
        if (!date) {
            result.skippedNoDate += 1;
            return;
        }

        const originalName = path.basename(filePath);
        const newFileName = formatFileName(date, originalName, config);

        await runExclusive(() => applyFileHandling(filePath, newFileName, config, result, batch));
    } catch (err) {
        result.errors.push(`Error processing file ${filePath}: ${err.message}`);
    }
}

let writeQueue = Promise.resolve();

/**
 * Run write operations one at a time, so that two files can't pick the same free name.
 * @param {() => Promise<void>} task
 * @returns {Promise<void>}
 */
function runExclusive(task) {
    const run = writeQueue.then(task);
    writeQueue = run.catch(() => { });
    return run;
}

/**
 * Apply the configured file handling operation and count the outcome.
 * @param {string} srcPath - Source file path.
 * @param {string} newFileName - New file name.
 * @param {Config} config - Configuration object.
 * @param {Result} result - Result object to update.
 * @param {Batch} batch - Shared state for files processed together.
 */
async function applyFileHandling(srcPath, newFileName, config, result, batch) {
    const { fileHandling, duplicateAction } = config.cli;

    if (!["rename", "copy", "copytofolder"].includes(fileHandling)) {
        throw new Error(`Unknown fileHandling: ${fileHandling}`);
    }

    const srcDir = path.dirname(srcPath);
    const targetDir = fileHandling === "copytofolder" ? path.join(srcDir, "redate") : srcDir;

    if (targetDir === srcDir && hasTargetName(srcPath, newFileName)) {
        result.skippedUnchanged += 1;
        return;
    }

    const isCopy = fileHandling !== "rename";
    const target = await resolveTarget(srcPath, path.join(targetDir, newFileName), duplicateAction, isCopy, batch);

    if (target.status === "copied") {
        result.skippedUnchanged += 1;
        return;
    }
    if (target.status === "duplicate") {
        result.skippedDuplicates += 1;
        return;
    }

    if (isCopy) {
        await fs.promises.mkdir(targetDir, { recursive: true });
        const mode = target.overwrite ? 0 : fs.constants.COPYFILE_EXCL;
        await fs.promises.copyFile(srcPath, target.dest, mode);
    } else {
        await fs.promises.rename(srcPath, target.dest);
    }

    batch.claimed.add(pathKey(target.dest));
    result.processed += 1;
}

/**
 * Check if a file already has its target name, with or without an index such as " (1)".
 * @param {string} srcPath
 * @param {string} newFileName
 * @returns {boolean}
 */
function hasTargetName(srcPath, newFileName) {
    const ext = path.extname(newFileName);
    const target = path.basename(newFileName, ext);
    const current = path.basename(srcPath, path.extname(srcPath));

    if (current === target) return true;
    return current.startsWith(target) && /^ \(\d+\)$/.test(current.slice(target.length));
}

/**
 * Find out where a file should be written, following the configured duplicate action.
 * @param {string} srcPath
 * @param {string} dest - Preferred destination.
 * @param {string} action - addindex, overwrite or skip.
 * @param {boolean} isCopy
 * @param {Batch} batch
 * @returns {Promise<{status: "write", dest: string, overwrite: boolean} | {status: "copied" | "duplicate"}>}
 */
async function resolveTarget(srcPath, dest, action, isCopy, batch) {
    if (!["addindex", "overwrite", "skip"].includes(action)) {
        throw new Error(`Unknown duplicateAction: ${action}`);
    }

    const ext = path.extname(dest);
    const base = dest.slice(0, dest.length - ext.length);

    const existing = [];
    let free = dest;

    while (fs.existsSync(free)) {
        existing.push(free);
        free = `${base} (${existing.length})${ext}`;
    }

    if (existing.length === 0) return { status: "write", dest, overwrite: false };

    // An identical file from an earlier run means this one has already been copied
    if (isCopy) {
        for (const file of existing) {
            const key = pathKey(file);
            if (!batch.claimed.has(key) && await isSameContent(srcPath, file)) {
                batch.claimed.add(key);
                return { status: "copied" };
            }
        }
    }

    if (action === "skip") return { status: "duplicate" };

    // Only replace files that are not part of this batch
    const destKey = pathKey(dest);
    if (action === "overwrite" && !batch.claimed.has(destKey) && !batch.sources.has(destKey)) {
        return { status: "write", dest, overwrite: true };
    }

    return { status: "write", dest: free, overwrite: false };
}

/**
 * Compare two files byte by byte.
 * @param {string} a
 * @param {string} b
 * @returns {Promise<boolean>}
 */
async function isSameContent(a, b) {
    const [statA, statB] = await Promise.all([fs.promises.stat(a), fs.promises.stat(b)]);
    if (!statB.isFile() || statA.size !== statB.size) return false;

    const handles = [];
    try {
        for (const file of [a, b]) handles.push(await fs.promises.open(file, "r"));

        const size = 1024 * 1024;
        const buffers = [Buffer.alloc(size), Buffer.alloc(size)];

        for (let position = 0; position < statA.size; position += size) {
            const [readA, readB] = await Promise.all(
                handles.map((handle, i) => handle.read(buffers[i], 0, size, position))
            );
            if (readA.bytesRead !== readB.bytesRead) return false;
            if (!buffers[0].subarray(0, readA.bytesRead).equals(buffers[1].subarray(0, readB.bytesRead))) return false;
        }
        return true;
    } finally {
        await Promise.all(handles.map((handle) => handle.close()));
    }
}

/**
 * Format a filename according to the config format and tokens.
 * @param {Date} date - Date to use for formatting.
 * @param {string} originalName - Original file name.
 * @param {Config} config - Configuration object.
 * @returns {string} The formatted file name.
 */

export function formatFileName(date, originalName, config) {
    let formatted = config.cli.format;

    const sortedTokens = Object.keys(TOKENS).sort((a, b) => b.length - a.length);

    formatted = formatted.replace(/<([a-zA-Z_]+)>/g, (_, token) => {
        if (sortedTokens.includes(token)) {
            return TOKENS[token].value(date);
        }
        return `<${token}>`;
    });

    const ext = path.extname(originalName);
    return `${formatted}${ext}`;
}

/**
 * Extract a Date object from a file using EXIF data.
 * @param {string} filePath - Path to the file.
 * @returns {Promise<Date|null>} Date of the file, or null if not found.
 */
export async function getDateFromFile(filePath) {
    const exif = await exifr.parse(filePath, { reviveValues: true });


    const date =
        exif?.DateTimeOriginal ||
        exif?.CreateDate ||
        exif?.ModifyDate;

    if (!date) {
        return null;
    };
    return date;

    // const offset = exif.OffsetTimeOriginal;

    // if (!offset) return date;

    // const sign = offset[0] === '-' ? -1 : 1;
    // const [h, m] = offset.slice(1).split(':').map(Number);
    // const offsetMs = sign * (h * 60 + m) * 60_000;

    // return new Date(date.getTime() + offsetMs);
}

export default redate;