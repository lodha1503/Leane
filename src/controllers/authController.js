const User = require("../models/User");
const otpStore = require("../utils/otpStore");
const jwt = require("jsonwebtoken");
const { JWT_SECRET, OTP_TTL_SECONDS, isProd } = require("../config");


const sendOTP = async (req, res) => {
    try {
        const { phone } = req.body;
        if (!phone || !/^\d{10}$/.test(phone)) {
            return res.status(400).json({
                success: false,
                message: "Phone number must be exactly 10 digits"
            });
        }

        const otp = Math.floor(100000 + Math.random() * 900000).toString();

        await otpStore.set(`otp:${phone}`, otp, OTP_TTL_SECONDS);

        console.log("Generated OTP:", otp);

        return res.status(200).json({
            success: true,
            message: "OTP sent successfully",
            // Dev convenience: surface the OTP so the UI can auto-fill it.
            // Never sent in production.
            ...(isProd ? {} : { devOtp: otp })
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const verifyOTP = async (req, res) => {
    try {
        const { phone, otp } = req.body;

        const storedOTP = await otpStore.get(`otp:${phone}`);

        if (!storedOTP) {
            return res.status(400).json({
                success: false,
                message: "OTP expired"
            });
        }

        if (storedOTP !== otp) {
            return res.status(400).json({
                success: false,
                message: "Invalid OTP"
            });
        }

        let user = await User.findOne({ phone });

        if (!user) {
            user = await User.create({ phone, isVerified: true });
        }

        await otpStore.del(`otp:${phone}`);

        const token = jwt.sign(
            { id: user._id },
            JWT_SECRET,
            { expiresIn: "7d" }
        );

        return res.status(200).json({
            success: true,
            token,
            user
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


module.exports = {
    sendOTP,
    verifyOTP
};
