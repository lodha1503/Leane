const twilio = require("twilio");
const config = require("../config");

/*
 * Login codes by SMS, in one of two ways:
 *   verify  Twilio Verify makes, sends and checks the code (recommended: needs no sender)
 *   sms     we make the code and send it from our own Twilio number (TWILIO_FROM)
 * null: not set up. In development the code is then shown on screen.
 */
const mode = () => {
    if (!config.TWILIO_ACCOUNT_SID || !config.TWILIO_AUTH_TOKEN) return null;
    return config.TWILIO_VERIFY_SID ? "verify" : config.TWILIO_FROM ? "sms" : null;
};

const client = () => twilio(config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN, { timeout: 10_000 });
const service = () => client().verify.v2.services(config.TWILIO_VERIFY_SID);
const e164 = (phone) => `+91${phone}`; // phones are stored as 10-digit Indian numbers

const sendSms = (phone, body) => client().messages.create({ to: e164(phone), from: config.TWILIO_FROM, body });

const startVerify = (phone) => service().verifications.create({ to: e164(phone), channel: "sms" });

// "approved" (which uses the code up), "wrong" or "expired"
async function checkVerify(phone, code) {
    try {
        const { status } = await service().verificationChecks.create({ to: e164(phone), code });
        return status === "approved" ? "approved" : "wrong";
    } catch (err) {
        // Twilio forgets a code once it is used, expired or guessed at too often.
        if (err.status === 404 || err.code === 60202) return "expired";
        throw err;
    }
}

module.exports = { mode, sendSms, startVerify, checkVerify };
