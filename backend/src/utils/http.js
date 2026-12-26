const config = require("../config");
const mongoose = require("mongoose");

// An error whose message is safe to show to the client.
class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
        this.expose = true;
    }
}

// Only accept 24-char hex strings: rejects objects such as { "$ne": null } too.
const isId = (v) => typeof v === "string" && /^[a-f\d]{24}$/i.test(v) && mongoose.isValidObjectId(v);

// Express 5 forwards rejected promises here on its own.
const errorHandler = (err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.expose && err.status) {
        return res.status(err.status).json({ success: false, message: err.message });
    }
    if (err.name === "ValidationError") {
        return res.status(400).json({ success: false, message: err.message });
    }
    if (err.name === "CastError") {
        return res.status(400).json({ success: false, message: `Invalid ${err.path}` });
    }
    console.error(`${req.method} ${req.path} failed:`, err);
    return res.status(500).json({ success: false, message: "Something went wrong, please try again." });
};

// The visitor's address, for limits per person.
const clientIp = (req) => (config.CLIENT_IP_HEADER && req.get(config.CLIENT_IP_HEADER)) || req.ip;

module.exports = { clientIp, HttpError, isId, errorHandler };
