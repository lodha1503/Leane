// Text starting with one of these would run as a formula when the file is opened in Excel.
const cell = (value) => {
    let text = value === undefined || value === null ? "" : String(value);
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const toCsv = (header, rows) => "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");

module.exports = { toCsv };
