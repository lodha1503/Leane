const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
{
    phone: {
        type: String,
        required: true,
        unique: true
    },

    name: {
        type: String
    },

    role: {
        type: String,
        enum: ["user", "admin"],
        default: "user"
    },

    // Can log in and see old orders, but not place new ones.
    isBlocked: {
        type: Boolean,
        default: false
    },

    isVerified: {
        type: Boolean,
        default: false
    }
},
{
    timestamps: true
});

module.exports = mongoose.model("User", userSchema);