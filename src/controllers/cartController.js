const Cart = require("../models/Cart");
const Product = require("../models/Product");



const addToCart = async (req, res) => {
    try {
        const { productId, packSize, quantity } = req.body;
        const userId = req.user.id;

        const qty = Number(quantity ?? 1);
        const size = Number(packSize);

        // 0. Validate quantity
        if (!qty || qty <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid quantity"
            });
        }

        // 1. Check product exists
        const product = await Product.findById(productId);
        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

        // 2. Check pack size exists
        const variantExists = product.variants.some(
            variant => Number(variant.packSize) === size
        );
        

        if (!variantExists) {
            return res.status(400).json({
                success: false,
                message: "Invalid pack size"
            });
        }
        const selectedVariant = product.variants.find(
            variant => Number(variant.packSize) === Number(packSize)
        );

        if(qty > selectedVariant.stock){
            return res.status(400).json({
                success: false,
                message: `Only ${selectedVariant.stock} items available in stock`
            });
        }

        // 3. Find user's cart
        let cart = await Cart.findOne({ user: userId });
        // 4. If cart doesn't exist, create one
        if (!cart) {
            cart = await Cart.create({
                user: userId,
                items: [
                    {
                        product: productId,
                        packSize: size,
                        quantity: qty
                    }
                ]
            });

            return res.status(201).json({
                success: true,
                message: "Product added to cart",
                cart
            });
        }

        // 5. Check if same product + packSize exists
        const cartIndex = cart.items.findIndex(
            item =>
                item.product.toString() === productId &&
                Number(item.packSize) === size
        );

        // 6. Update or push
        if (cartIndex > -1) {
            cart.items[cartIndex].quantity += qty;
        } else {
            cart.items.push({
                product: productId,
                packSize: size,
                quantity: qty
            });
        }

        await cart.save();

        return res.status(200).json({
            success: true,
            message: "Product added to cart",
            cart
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const getCart = async(req,res) => {
    try{
        const userId= req.user.id;
        const cart= await Cart.findOne({user:userId}).populate("items.product");

        //Case :If user has not created the cart
        if(!cart){
            console.log(cart);
            return res.status(404).json({
                success:false,
                message:"Cart was never Created",
            });
        }

        if(cart.items.length === 0){
            return res.status(404).json({
                success:false,
                message:"Cart is Empty",
            })
        }

        // Case : Cart is found then populate

        
        return res.status(200).json({
            success:true,
            message:"Cart Fectched Successfully",
            cart
        });
    }catch(error){
        res.status(500).json({
            success:false,
            message:"Server Error",
            error:error.message
        })
    }

};

const increaseQuantity = async(req,res) =>{
    try{

        const { itemId }= req.body;
        const userId= req.user.id;

        const cart = await Cart.findOne({user:userId});

        if(!cart){
            return res.status(404).json({
                success:false,
                message:"Cart Not found"
            });
        }

        const itemIndex = cart.items.findIndex(
            item => item.id.toString() === String(itemId) 
        );

        if (itemIndex === -1) {
            return res.status(404).json({
                success: false,
                message: "Item not in cart"
            });
        }
        if(cart.items[itemIndex].quantity+1 > 60){
            return res.status(400).json({
            success: false,
            message: `Only 60 items available in stock`
            });
        }
        cart.items[itemIndex].quantity+=1;

        await cart.save();

        return res.status(200).json({
            success: true,
            message: "Quantity increased Successfully",
            cart
        });

    }catch(error){
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }

    
};

const decreaseQuantity = async (req, res) => {
    try {
        const { itemId } = req.body;
        const userId = req.user.id;

        const cart = await Cart.findOne({ user: userId });

        if (!cart) {
            return res.status(404).json({
                success: false,
                message: "Cart not found"
            });
        }

        const itemIndex = cart.items.findIndex(
            item => item._id.toString() === String(itemId) 
        );
        if (itemIndex === -1) {
            return res.status(404).json({
                success: false,
                message: "Item not in cart"
            });
        }

        const cartItem = cart.items[itemIndex];
        const product = await Product.findById(cartItem.product);
        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

        const selectedVariant = product.variants.find(
            variant => variant.packSize === cartItem.packSize
        );

        if (!selectedVariant) {
            return res.status(400).json({
                success: false,
                message: "Selected variant is no longer available"
            });
        }

        if (cartItem.quantity + 1 > selectedVariant.stock) {
            return res.status(400).json({
                success: false,
                message: `Only ${selectedVariant.stock} items available in stock`
            });
        }

        

        cart.items[itemIndex].quantity -= 1;

        // if quantity becomes 0 → remove item
        if (cart.items[itemIndex].quantity <= 0) {
            cart.items.splice(itemIndex, 1);
        }

        await cart.save();

        return res.status(200).json({
            success: true,
            message: "Quantity decreased",
            cart
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const removeItem = async (req, res) => {
    try {
        const { itemId } = req.body;
        const userId = req.user.id;

        const cart = await Cart.findOne({ user: userId });

        if (!cart) {
            return res.status(404).json({
                success: false,
                message: "Cart not found"
            });
        }

        const itemIndex = cart.items.findIndex(
            item => item.id.toString() === String(itemId) 
        );

        if (itemIndex === -1) {
            return res.status(404).json({
                success: false,
                message: "Item not found in cart"
            });
        }

        cart.items.splice(itemIndex, 1);

        await cart.save();

        return res.status(200).json({
            success: true,
            message: "Item removed from cart",
            cart
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const cartTotal = async(req,res) => {
    
    try{

        const userId = req.user.id;

        const cart = await Cart.findOne({
            user:userId}
        ).populate("items.product");

        // Case: Cart doesn't exist or is empty
        if (!cart || cart.items.length === 0) {
            return res.status(200).json({
                success: true,
                message: "Cart is empty",
                subtotal: 0,
                totalItems: 0,
                cart: cart || null
            });
        }

        let subtotal = 0;
        let totalItems = 0;
        const unavailableItems=[];
        for(const item of cart.items){

            const selectedVariant = item.product.variants.find(
                variant => Number(variant.packSize) === Number(item.packSize)
            );

            if(!selectedVariant){ // Taking care if item is no longer available
                unavailableItems.push({
                    itemId:item._id,
                    productName: item.product.name,
                    packSize: item.packSize,
                    message: "This variant is no longer available."

                });
                continue;
            }
            
            subtotal += selectedVariant.price * item.quantity;
            totalItems += item.quantity;
            
        }

        return res.status(200).json({
            success:true,
            message: "Cart total calculated successfully!",
            subtotal,
            totalItems,
            unavailableItems,
            cart
        });

    }catch(error){
        res.status(500).json({
            success:false,
            message:error.message
        })
    }



};




module.exports = { addToCart ,getCart , increaseQuantity, decreaseQuantity , removeItem, cartTotal};