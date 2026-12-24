const User = require("../models/User");
const { HttpError } = require("../utils/http");

// Runs after auth. The role is read from the database, so revoking it works at once.
module.exports = async (req, res, next) => {
    const user = await User.findById(req.user.id);
    if (user?.role !== "admin") throw new HttpError(403, "Admins only");
    next();
};
