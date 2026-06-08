const Product= require("../models/Product");


const getAllProducts = async(req,res) => {
    try{
        const product = await Product.find({
            isActive:true
        });
        return res.status(200).json({
            success: true,
            product
        });
        
    }catch(error){
        return res.status(500).json({
            success:false,
            message:error.message
        });
    }
};

const getProductById = async(req,res) => {
    try{
        const {id} = req.params;
        const product = await Product.findById(id);
        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

        return res.status(200).json({
            success: true,
            product
        });

    }catch(error){
        return res.status(500).json({
            success:false,
            message:error.message
        });
    }
};

module.exports = {
    getAllProducts,
    getProductById
};