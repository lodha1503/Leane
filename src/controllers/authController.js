const User = require("../models/User");
const redisClient = require("../../config/redis");
const jwt = require("jsonwebtoken");


sendOTP = async(req,res)=>{
  try{
    const {phone} = req.body;
    if (!phone || !/^\d{10}$/.test(phone)) {
    return res.status(400).json({
        success: false,
        message: "Phone number must be exactly 10 digits"
    });
}

    const otp = Math.floor(
      100000 + Math.random()*900000
    ).toString();

    await redisClient.set(
      `otp:${phone}`,
      otp,
      { EX: 300 }
    );
  
    console.log("Generated OTP:", otp);

  res.status(200).json({
      success: true,
      message: "OTP sent successfully"
  });
  }catch (error) {

        res.status(500).json({
            success: false,
            message: error.message
        });

    }
  



}

const verifyOTP = async (req, res) =>{
    try {

        const { phone, otp } = req.body;

        const storedOTP = await redisClient.get(
            `otp:${phone}`
        );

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

        let user = await User.findOne({
            phone
        });
        if(user){
            console.log("User Exists. Login Logic to be implemented")
        }
        if (!user) {
            user = await User.create({
                phone,
                isVerified: true
            });
        }

        await redisClient.del(
            `otp:${phone}`
        );

        const token = jwt.sign(
            {
                id: user._id
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "7d"
            }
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
    verifyOTP,

    
};