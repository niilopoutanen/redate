export const DEFAULT_CONFIG = {
    cli: {
        format: "<yyyy>-<mm>-<dd> <hh>-<min>-<ss>",
        fileHandling: "copy", // rename, copy, copytofolder
        duplicateAction: "addindex", // addindex, overwrite, skip
        includeSubfolders: false
    },
    gui: {
        confirmProcessing: true,
        quitWhenDone: false,
        dropWindowSize: 200
    }

};

export const SUPPORTED_FILES = new Set([
    "jpg", "jpeg",
    "tif", "tiff",
    "png",
    "heic", "heif", "avif",
    "cr2", "nef", "arw", "dng", "orf", "rw2",
]);

export const TOKENS = {
    yyyy: { desc: "4-digit year", value: (date) => date.getFullYear() },
    yy: { desc: "2-digit year", value: (date) => String(date.getFullYear()).slice(-2) },
    mm: { desc: "Month with leading zero", value: (date) => String(date.getMonth() + 1).padStart(2, "0") },
    m: { desc: "Month without leading zero", value: (date) => date.getMonth() + 1 },
    mmm: { desc: "Short month name", value: (date) => date.toLocaleString("en-US", { month: "short" }) },
    mmmm: { desc: "Full month name", value: (date) => date.toLocaleString("en-US", { month: "long" }) },
    dd: { desc: "Day with leading zero", value: (date) => String(date.getDate()).padStart(2, "0") },
    d: { desc: "Day without leading zero", value: (date) => date.getDate() },
    ddd: { desc: "Day short name", value: (date) => date.toLocaleString("en-US", { weekday: "short" }) },
    dddd: { desc: "Day full name", value: (date) => date.toLocaleString("en-US", { weekday: "long" }) },
    hh: { desc: "Hour 00-23", value: (date) => String(date.getHours()).padStart(2, "0") },
    h: { desc: "Hour 0-23", value: (date) => date.getHours() },
    H: { desc: "Hour 1-12", value: (date) => ((date.getHours() + 11) % 12 + 1) },
    HH: { desc: "Hour 01-12", value: (date) => String((date.getHours() + 11) % 12 + 1).padStart(2, "0") },
    a: { desc: "AM/PM", value: (date) => date.getHours() < 12 ? "AM" : "PM" },
    A: { desc: "am/pm", value: (date) => date.getHours() < 12 ? "am" : "pm" },
    min: { desc: "Minutes with leading zero", value: (date) => String(date.getMinutes()).padStart(2, "0") },
    m_: { desc: "Minutes without leading zero", value: (date) => date.getMinutes() },
    ss: { desc: "Seconds with leading zero", value: (date) => String(date.getSeconds()).padStart(2, "0") },
    s: { desc: "Seconds without leading zero", value: (date) => date.getSeconds() },
    ms: { desc: "Milliseconds 000-999", value: (date) => String(date.getMilliseconds()).padStart(3, "0") },
    w: { desc: "Week of year (ISO)", value: isoWeek },
    D: { desc: "Day of year", value: dayOfYear }
};

const isWindows = globalThis.process?.platform === "win32"
    || Boolean(globalThis.navigator?.userAgent?.includes("Windows"));

/**
 * Check that a name format gives usable file names.
 * @param {string} format
 * @returns {string|null} What is wrong with the format, or null if it is valid.
 */
export function validateFormat(format) {
    if (typeof format !== "string" || !format.trim()) return "The format is empty";

    let unknownToken = null;
    const text = format.replace(/<([a-zA-Z_]+)>/g, (match, token) => {
        if (!Object.hasOwn(TOKENS, token)) unknownToken ??= match;
        return "0";
    });

    if (unknownToken) return `Unknown block ${unknownToken}`;
    if (text.startsWith(".")) return "The name can't start with a dot";

    const invalid = text.match(isWindows ? /[\\/:*?"<>|\x00-\x1f]/ : /[/\x00-\x1f]/);
    if (invalid) return `The name can't contain ${invalid[0]}`;

    return null;
}

const DAY_MS = 86400000;

// Counted in UTC, because local days are not always 24 hours long
function dayOfYear(date) {
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return (day - Date.UTC(date.getFullYear(), 0, 0)) / DAY_MS;
}

// Weeks start on Monday, and week 1 is the week with the year's first Thursday
function isoWeek(date) {
    const weekday = (date.getDay() + 6) % 7;
    const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - weekday + 3);
    return Math.floor((dayOfYear(thursday) - 1) / 7) + 1;
}
