const User = require("../models/User");
const otpStore = require("../utils/otpStore");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const sms = require("../services/sms");
const {
  JWT_SECRET,
  OTP_TTL_SECONDS,
  OTP_MAX_TRIES,
  OTP_SEND_WINDOW_SECONDS,
  OTP_MAX_SENDS_PER_PHONE,
  OTP_MAX_SENDS_PER_IP,
  isProd,
} = require("../config");
const { clientIp } = require("../utils/http");

const isPhone = (v) => typeof v === "string" && /^\d{10}$/.test(v);

const sendOTP = async (req, res) => {
  try {
    const { phone } = req.body || {};
    if (!isPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: "Phone number must be exactly 10 digits",
      });
    }

    const window = OTP_SEND_WINDOW_SECONDS;
    if (
      (await otpStore.incr(`otp:sends:ip:${clientIp(req)}`, window)) > OTP_MAX_SENDS_PER_IP ||
      (await otpStore.incr(`otp:sends:${phone}`, window)) > OTP_MAX_SENDS_PER_PHONE
    ) {
      return res.status(429).json({
        success: false,
        message: "Too many OTP requests, please try again later",
      });
    }

    const mode = sms.mode();
    if (!mode && isProd) throw new Error("SMS is not configured");
    if (mode === "verify") {
      await sms.startVerify(phone);
      await otpStore.del(`otp:tries:${phone}`);
      return res.status(200).json({ success: true, message: "OTP sent successfully" });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();

    await otpStore.set(`otp:${phone}`, otp, OTP_TTL_SECONDS);
    await otpStore.del(`otp:tries:${phone}`);

    if (mode === "sms") {
      await sms.sendSms(phone, `${otp} is your Leane login code. It expires in 5 minutes.`);
    } else {
      console.log("Generated OTP:", otp);
    }

    return res.status(200).json({
      success: true,
      message: "OTP sent successfully",
      // Development without SMS: surface the OTP so the UI can show it.
      ...(mode ? {} : { devOtp: otp }),
    });
  } catch (error) {
    console.error("Sending OTP failed:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not send OTP, please try again",
    });
  }
};

const verifyOTP = async (req, res) => {
  try {
    const { phone, otp } = req.body || {};
    if (!isPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: "Phone number must be exactly 10 digits",
      });
    }
    if (!/^\d{6}$/.test(String(otp ?? ""))) {
      return res.status(400).json({
        success: false,
        message: "Enter the 6-digit code",
      });
    }

    const viaVerify = sms.mode() === "verify";
    const storedOTP = viaVerify ? null : await otpStore.get(`otp:${phone}`);

    if (!viaVerify && !storedOTP) {
      return res.status(400).json({
        success: false,
        message: "OTP expired",
      });
    }

    // A 6-digit code is guessable without a limit on wrong tries.
    if ((await otpStore.incr(`otp:tries:${phone}`, OTP_TTL_SECONDS)) > OTP_MAX_TRIES) {
      await otpStore.del(`otp:${phone}`);
      return res.status(429).json({
        success: false,
        message: "Too many wrong attempts, please request a new OTP",
      });
    }

    const checked = viaVerify ? await sms.checkVerify(phone, String(otp)) : null;
    if (checked === "expired") {
      return res.status(400).json({
        success: false,
        message: "This code has expired, please request a new one",
      });
    }

    if (viaVerify ? checked !== "approved" : storedOTP !== String(otp)) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP",
      });
    }

    // Deleting is what uses the OTP up, so it works once even for parallel requests.
    // Twilio Verify does the same on its side.
    if (!viaVerify && !(await otpStore.del(`otp:${phone}`))) {
      return res.status(400).json({
        success: false,
        message: "OTP expired",
      });
    }

    const user = await User.findOneAndUpdate(
      { phone },
      { $set: { isVerified: true } },
      { returnDocument: "after", upsert: true },
    );

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: "7d" });

    return res.status(200).json({
      success: true,
      token,
      user,
    });
  } catch (error) {
    console.error("Checking OTP failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Could not check the code, please try again",
    });
  }
};

module.exports = {
  sendOTP,
  verifyOTP,
};
