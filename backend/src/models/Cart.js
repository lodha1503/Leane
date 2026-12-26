const mongoose = require("mongoose");
const { announce, changed } = require("../services/live");

const cartSchema = new mongoose.Schema({

    user : {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        unique: true
    },
    items: [
        {
            product: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Product",
                required: true
            },

            packSize: {
                type: Number,
                required: true
            },

            quantity: {
                type: Number,
                default:1,
                min: 1
            }
        }
    ]
},
{
    timestamps:true
}
);

announce(cartSchema, async ({ _id, user }) => {
    if (user) changed(`user:${user}`, "cart");
});

module.exports = mongoose.model("Cart",cartSchema); 