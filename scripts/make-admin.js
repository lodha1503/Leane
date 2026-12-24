// Usage: npm run make-admin -- 9876543210   (the user must have logged in once)
require("dotenv").config();
const mongoose = require("mongoose");
const { MONGO_URI } = require("../src/config");
const User = require("../src/models/User");

(async () => {
    const phone = process.argv[2];
    if (!/^\d{10}$/.test(phone || "")) throw new Error("Usage: npm run make-admin -- <10-digit phone>");
    await mongoose.connect(MONGO_URI);
    const user = await User.findOneAndUpdate({ phone }, { role: "admin" });
    console.log(user ? "Done, this user is now an admin." : "No user with that phone, log in once first.");
    await mongoose.disconnect();
})().catch((e) => {
    console.error(e.message);
    process.exit(1);
});
