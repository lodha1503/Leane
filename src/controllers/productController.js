const Products= require("../models/Products");


const getAllProducts = async(req,res) => {
    try{
        const products = await Products.find({
            isActive:true
        });
        return res.status(200).json({
            success: true,
            products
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
        const product = await Products.findById(id);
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