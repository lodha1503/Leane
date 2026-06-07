const mongoose = require("mongoose");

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
        variants: [
            {
                packSize: {
                    type: Number,
                    required: true
                },

                price: {
                    type: Number,
                    required: true
                },

                stock: {
                    type: Number,
                    default: 0
                }
            }
        ],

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

module.exports = mongoose.model("Products", productSchema);