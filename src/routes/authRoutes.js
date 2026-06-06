const express = require("express");
const router = express.Router();
const User = require("../models/User");
const { sendOTP,verifyOTP  } = require("../controllers/authController"); 
const { getProfile } = require("../controllers/userController"); 

const auth = require("../middlewares/authMiddleware");


router.post("/send-otp",sendOTP);
router.post("/verify-otp",verifyOTP);
router.get("/profile",auth,getProfile );


module.exports = router;