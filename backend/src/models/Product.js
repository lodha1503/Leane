const mongoose = require("mongoose");
const { announce, changed } = require("../services/live");

const productSchema = new mongoose.Schema(
    {
        name:{
            type:String,
            required:true,
            trim:true
        },
        description:{
            type:String,
            required:true
        },
        price:{
            type:Number,
            required:true,
            min:0
        },
        proteinPerBarGrams:{
            type:Number,
            required:true,
            min:0
        },
        
        stock: {
            type: Number,
            default: 0
        },
        variants: {
            type: [
                {
                    packSize: {
                        type: Number,
                        required: true,
                        min: 1
                    },

                    price: {
                        type: Number,
                        required: true,
                        min: 0
                    },

                    stock: {
                        type: Number,
                        default: 0,
                        min: 0
                    }
                }
            ],
            validate: {
                validator: (list) => new Set(list.map((v) => v.packSize)).size === list.length,
                message: "Each pack size can appear only once"
            }
        },

        // Stock held by orders that haven't shipped yet. Lives on the product so that
        // changing stock and recording who holds it is ONE atomic write
        // (see services/stock.js). Internal, never returned by default.
        reservations: {
            type: [
                {
                    _id: false,
                    key: { type: String, required: true }, // `${orderId}:${packSize}`
                    quantity: { type: Number, required: true }
                }
            ],
            select: false,
            default: undefined
        },

        images: {
            type: [String]
        },

        isActive: {
            type: Boolean,
            default: true
        }
        
    },
    {
        timestamps:true
    }
);

announce(productSchema, () => { changed("all", "products"); changed("admin", "admin"); });

module.exports = mongoose.model("Product", productSchema);