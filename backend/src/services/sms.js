const twilio = require("twilio");
const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM } = require("../config");

// Phones are stored as 10-digit Indian numbers.
async function sendSms(phone, body) {
    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM) {
        throw new Error("Twilio is not configured");
    }
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    await client.messages.create({ to: `+91${phone}`, from: TWILIO_FROM, body });
}

module.exports = { sendSms };
