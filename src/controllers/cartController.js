const Cart = require("../models/Cart");
const Products = require("../models/Products");



const addToCart = async(req,res) => {
    try{
        const { productId , packSize, quantity } = req.body;
        const userId = req.user.id;

        // 1. Check product exists
        const product = await Products.findById(productId);
        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

        // 2. Check pack size exists for this product
        const variantExists = product.variants.some(
            variant => variant.packSize === packSize
        );
        if (!variantExists) {
            return res.status(400).json({
                success: false,
                message: "Invalid pack size"
            });
        }


        
        // 3. Find user's cart
        let cart = await Cart.findOne({
            user: userId
        });
        
        // 4. If cart doesn't exist, create one
        if(!cart){
            cart = await Cart.create({
                user: userId,
                items: [
                    {
                        product: productId,
                        packSize,
                        quantity
                    },
                
                ]
            });
            return res.status(201).json({
                success: true,
                message: "Product added to cart",
                cart
            });
        }
        
        // 5. Check if same product + same pack size already exists
        const cartIndex = cart.items.findIndex(
            item => 
                item.product.toString() === productId &&
                item.packSize === packSize
        );

        // 6. Increase quantity if found
        if(cartIndex>-1){
            cart.items[cartIndex].quantity+=quantity;
        }
        else{
            // Add new item
            cart.items.push({
                product: productId,
                packSize,
                quantity
            });
        }

        await cart.save();
        return res.status(200).json({
            success: true,
            message: "Product added to cart",
            cart
        });




    }catch(error){
        res.status(500).json({
            success: false,
            message: error.message
        });
    }

};

module.exports = { addToCart };