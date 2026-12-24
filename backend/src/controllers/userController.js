const User = require("../models/User");
const jwt = require("jsonwebtoken");




const getProfile = async(req,res) =>{
    try{
        const user = await User.findById(req.user.id);

        if(!user){
            return res.status(404).json({
                success:false,
                message:"User Not Found!"
            })
        }
        return res.status(200).json({
            success:true,
            user
        })

    }catch(error){
        res.status(500).json({
            success:false,
            message:error.message
        })
    };
}


module.exports = {
    getProfile
};